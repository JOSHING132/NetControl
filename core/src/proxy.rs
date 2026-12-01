//! Small SOCKS5 CONNECT proxy for explicit TCP proxy clients. No UDP ASSOCIATE,
//! IPv6 domain extensions, transparent interception, or packet-level loss.
use crate::Profile;
use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream, ToSocketAddrs},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

/// A foreground-safe proxy handle that can be stopped by the desktop UI.
pub struct ProxyServer {
    running: Arc<AtomicBool>,
    accept_thread: Option<JoinHandle<()>>,
}
impl ProxyServer {
    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::Acquire)
    }
}
impl Drop for ProxyServer {
    fn drop(&mut self) {
        self.running.store(false, Ordering::Release);
        if let Some(thread) = self.accept_thread.take() {
            let _ = thread.join();
        }
    }
}

pub fn start(address: &str, profile: Profile) -> Result<ProxyServer, String> {
    profile.validate()?;
    let listener = TcpListener::bind(address).map_err(|e| format!("bind {address}: {e}"))?;
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let running = Arc::new(AtomicBool::new(true));
    let thread_running = running.clone();
    let profile = Arc::new(profile);
    let accept_thread = thread::spawn(move || {
        while thread_running.load(Ordering::Acquire) {
            match listener.accept() {
                Ok((client, _)) => {
                    let profile = profile.clone();
                    thread::spawn(move || {
                        if let Err(error) = handle(client, profile) {
                            eprintln!("proxy connection: {error}");
                        }
                    });
                }
                Err(error) if error.kind() == std::io::ErrorKind::WouldBlock => {
                    thread::sleep(Duration::from_millis(15));
                }
                Err(error) => {
                    eprintln!("proxy accept: {error}");
                    thread::sleep(Duration::from_millis(100));
                }
            }
        }
    });
    Ok(ProxyServer {
        running,
        accept_thread: Some(accept_thread),
    })
}
pub fn serve(address: &str, profile: Profile) -> Result<(), String> {
    profile.validate()?;
    let listener = TcpListener::bind(address).map_err(|e| format!("bind {address}: {e}"))?;
    eprintln!("SOCKS5 listening on {address}; profile: {}", profile.name);
    for incoming in listener.incoming() {
        match incoming {
            Ok(client) => {
                let p = profile.clone();
                thread::spawn(move || {
                    if let Err(e) = handle(client, Arc::new(p)) {
                        eprintln!("proxy connection: {e}");
                    }
                });
            }
            Err(e) => eprintln!("accept: {e}"),
        }
    }
    Ok(())
}
fn handle(mut client: TcpStream, p: Arc<Profile>) -> std::io::Result<()> {
    let mut head = [0; 2];
    client.read_exact(&mut head)?;
    if head[0] != 5 {
        return Ok(());
    };
    let mut methods = vec![0; head[1] as usize];
    client.read_exact(&mut methods)?;
    if !methods.contains(&0) {
        client.write_all(&[5, 255])?;
        return Ok(());
    }
    client.write_all(&[5, 0])?;
    let mut req = [0; 4];
    client.read_exact(&mut req)?;
    if req[0] != 5 || req[1] != 1 {
        client.write_all(&[5, 7, 0, 1, 0, 0, 0, 0, 0, 0])?;
        return Ok(());
    }
    let host = match req[3] {
        1 => {
            let mut b = [0; 4];
            client.read_exact(&mut b)?;
            std::net::Ipv4Addr::from(b).to_string()
        }
        3 => {
            let mut n = [0];
            client.read_exact(&mut n)?;
            let mut b = vec![0; n[0] as usize];
            client.read_exact(&mut b)?;
            String::from_utf8_lossy(&b).into_owned()
        }
        4 => {
            let mut b = [0; 16];
            client.read_exact(&mut b)?;
            std::net::Ipv6Addr::from(b).to_string()
        }
        _ => return Ok(()),
    };
    let mut pb = [0; 2];
    client.read_exact(&mut pb)?;
    let port = u16::from_be_bytes(pb);
    let upstream = (host.as_str(), port)
        .to_socket_addrs()?
        .find(|a| a.is_ipv4())
        .ok_or_else(|| {
            std::io::Error::new(std::io::ErrorKind::AddrNotAvailable, "no IPv4 destination")
        })?;
    let mut remote = match TcpStream::connect_timeout(&upstream, Duration::from_secs(10)) {
        Ok(s) => s,
        Err(_) => {
            client.write_all(&[5, 5, 0, 1, 0, 0, 0, 0, 0, 0])?;
            return Ok(());
        }
    };
    client.write_all(&[5, 0, 0, 1, 0, 0, 0, 0, 0, 0])?;
    let mut client_read = client.try_clone()?;
    let mut remote_write = remote.try_clone()?;
    let p_upload = p.clone();
    let upload =
        thread::spawn(move || copy_conditioned(&mut client_read, &mut remote_write, &p_upload));
    let download_result = copy_conditioned(&mut remote, &mut client, &p);
    let _ = upload.join();
    download_result
}
fn copy_conditioned(
    reader: &mut TcpStream,
    writer: &mut TcpStream,
    p: &Profile,
) -> std::io::Result<()> {
    let mut buf = [0u8; 8192];
    let mut sent = 0u64;
    let mut first_chunk = true;
    let mut rate_started = None;
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }

        let jitter_ms = if p.jitter_ms == 0 {
            0
        } else {
            pseudo_random() % (p.jitter_ms + 1)
        };
        let delay = chunk_delay(p, first_chunk, jitter_ms);
        if !delay.is_zero() {
            thread::sleep(delay);
        }
        if first_chunk {
            first_chunk = false;
            rate_started = Some(Instant::now());
        }

        if p.loss_percent > 0 && pseudo_random() % 100 < p.loss_percent as u64 {
            continue;
        }
        if p.max_bytes_per_second > 0 {
            sent += n as u64;
            let target = Duration::from_secs_f64(sent as f64 / p.max_bytes_per_second as f64);
            let elapsed = rate_started.expect("first chunk sets rate timer").elapsed();
            if let Some(wait) = target.checked_sub(elapsed) {
                thread::sleep(wait);
            }
        }
        writer.write_all(&buf[..n])?;
    }
    writer.flush()?;
    writer.shutdown(std::net::Shutdown::Write)
}

fn chunk_delay(profile: &Profile, is_first_chunk: bool, jitter_ms: u64) -> Duration {
    let base_latency = if is_first_chunk {
        profile.latency_ms
    } else {
        0
    };
    Duration::from_millis(base_latency + jitter_ms)
}

fn pseudo_random() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos() as u64
        ^ SEQUENCE
            .fetch_add(1, Ordering::Relaxed)
            .wrapping_mul(0x9E3779B97F4A7C15)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_latency_is_only_applied_to_the_first_stream_chunk() {
        let profile = Profile {
            latency_ms: 400,
            jitter_ms: 100,
            ..Profile::default()
        };

        assert_eq!(chunk_delay(&profile, true, 25), Duration::from_millis(425));
        assert_eq!(chunk_delay(&profile, false, 25), Duration::from_millis(25));
    }
}
