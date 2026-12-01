use netcontrol_core::{adapters, process, proxy, Settings};
use std::env;
fn usage() {
    eprintln!("NetControl MVP\n  netcontrol init\n  netcontrol status\n  netcontrol processes\n  netcontrol serve [profile-name]\n\nApps must explicitly use SOCKS5 at 127.0.0.1:1080. This does not intercept existing/system traffic.");
}
fn main() {
    if let Err(e) = run() {
        eprintln!("error: {e}");
        std::process::exit(1)
    }
}
fn run() -> Result<(), String> {
    let mut args = env::args().skip(1);
    match args.next().as_deref() {
        Some("init") => {
            let path = Settings::default_path();
            Settings::default().save(&path)?;
            println!("Created {}", path.display());
        }
        Some("status") => {
            println!(
                "{}",
                serde_json::to_string_pretty(&adapters::status()).map_err(|e| e.to_string())?
            );
            let path = Settings::default_path();
            println!("config: {}", path.display());
        }
        Some("processes") => {
            for p in process::list()?.processes {
                println!("{}\t{}", p.pid, p.name)
            }
        }
        Some("serve") => {
            let mut s = Settings::load(&Settings::default_path())?;
            if let Some(name) = args.next() {
                s.active_profile = name;
            }
            let p = s
                .profiles
                .into_iter()
                .find(|p| p.name == s.active_profile)
                .ok_or_else(|| format!("unknown profile {}", s.active_profile))?;
            proxy::serve(&s.listen, p)?;
        }
        _ => usage(),
    }
    Ok(())
}
