//! Read-only process discovery. Platform capture/redirect is intentionally out of scope.
use serde::Serialize;
use std::collections::HashSet;

#[derive(Debug, Clone, Serialize)]
pub struct ProcessInfo {
    pub pid: u32,
    pub name: String,
    pub executable_path: Option<String>,
    pub has_active_tcp_connection: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProcessSnapshot {
    pub processes: Vec<ProcessInfo>,
    pub tcp_inspection_available: bool,
    pub tcp_inspection_note: Option<String>,
}

pub fn list() -> Result<ProcessSnapshot, String> {
    let mut processes = list_processes()?;
    let (active_pids, note) = match active_tcp_pids() {
        Ok(pids) => (pids, None),
        Err(error) => (HashSet::new(), Some(error)),
    };
    for process in &mut processes {
        process.has_active_tcp_connection = active_pids.contains(&process.pid);
    }
    Ok(ProcessSnapshot {
        processes,
        tcp_inspection_available: note.is_none(),
        tcp_inspection_note: note,
    })
}

#[cfg(target_os = "macos")]
fn list_processes() -> Result<Vec<ProcessInfo>, String> {
    use std::process::Command;

    let output = Command::new("ps")
        .args(["-axo", "pid=,comm="])
        .output()
        .map_err(|error| format!("process listing failed: {error}"))?;
    if !output.status.success() {
        return Err("process listing command failed".into());
    }
    let text = String::from_utf8_lossy(&output.stdout);
    Ok(text
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            let pid = fields.next()?.parse().ok()?;
            let command = fields.collect::<Vec<_>>().join(" ");
            if command.is_empty() {
                return None;
            }
            let executable_path = command.starts_with('/').then(|| command.clone());
            let name = executable_path
                .as_deref()
                .and_then(|path| path.rsplit('/').next())
                .unwrap_or(&command)
                .to_owned();
            Some(ProcessInfo {
                pid,
                name,
                executable_path,
                has_active_tcp_connection: false,
            })
        })
        .collect())
}

#[cfg(target_os = "windows")]
fn list_processes() -> Result<Vec<ProcessInfo>, String> {
    use std::process::Command;

    let output = Command::new("tasklist")
        .args(["/FO", "CSV", "/NH"])
        .output()
        .map_err(|error| format!("process listing failed: {error}"))?;
    if !output.status.success() {
        return Err("process listing command failed".into());
    }
    let text = String::from_utf8_lossy(&output.stdout);
    Ok(text
        .lines()
        .filter_map(|line| {
            let fields: Vec<_> = line.trim_matches('"').split("\",\"").collect();
            Some(ProcessInfo {
                pid: fields.get(1)?.parse().ok()?,
                name: fields.first()?.to_string(),
                executable_path: None,
                has_active_tcp_connection: false,
            })
        })
        .collect())
}

#[cfg(target_os = "linux")]
fn list_processes() -> Result<Vec<ProcessInfo>, String> {
    let entries = std::fs::read_dir("/proc").map_err(|error| format!("read /proc: {error}"))?;
    let mut rows = Vec::new();
    for entry in entries.flatten() {
        let Some(pid) = entry
            .file_name()
            .to_str()
            .and_then(|name| name.parse().ok())
        else {
            continue;
        };
        let Ok(path) = std::fs::read_link(entry.path().join("exe")) else {
            continue;
        };
        let path = path.to_string_lossy().into_owned();
        let name = path
            .trim_end_matches(" (deleted)")
            .rsplit('/')
            .next()
            .unwrap_or(&path)
            .to_owned();
        if !name.is_empty() {
            rows.push(ProcessInfo {
                pid,
                name,
                executable_path: Some(path),
                has_active_tcp_connection: false,
            });
        }
    }
    rows.sort_by(|left, right| left.name.cmp(&right.name));
    Ok(rows)
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
fn list_processes() -> Result<Vec<ProcessInfo>, String> {
    Err("Process discovery is not implemented for this operating system".into())
}

#[cfg(target_os = "macos")]
fn active_tcp_pids() -> Result<HashSet<u32>, String> {
    use std::process::Command;

    let output = Command::new("lsof")
        .args(["-nP", "-iTCP", "-sTCP:ESTABLISHED", "-t"])
        .output()
        .map_err(|error| format!("TCP connection inspection requires lsof: {error}"))?;
    if !output.status.success() {
        return Err("lsof could not inspect TCP connections".into());
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| line.trim().parse().ok())
        .collect())
}

#[cfg(target_os = "windows")]
fn active_tcp_pids() -> Result<HashSet<u32>, String> {
    use std::process::Command;

    let output = Command::new("netstat")
        .args(["-ano", "-p", "tcp"])
        .output()
        .map_err(|error| format!("TCP connection inspection requires netstat: {error}"))?;
    if !output.status.success() {
        return Err("netstat could not inspect TCP connections".into());
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let fields: Vec<_> = line.split_whitespace().collect();
            if fields.get(3)?.eq_ignore_ascii_case("established") {
                fields.get(4)?.parse().ok()
            } else {
                None
            }
        })
        .collect())
}

#[cfg(target_os = "linux")]
fn active_tcp_pids() -> Result<HashSet<u32>, String> {
    use std::process::Command;

    let output = Command::new("ss")
        .args(["-Htnp", "state", "established"])
        .output()
        .map_err(|error| format!("TCP connection inspection requires ss: {error}"))?;
    if !output.status.success() {
        return Err("ss could not inspect TCP connections".into());
    }
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let pid = line.split("pid=").nth(1)?;
            pid.chars()
                .take_while(|character| character.is_ascii_digit())
                .collect::<String>()
                .parse()
                .ok()
        })
        .collect())
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
fn active_tcp_pids() -> Result<HashSet<u32>, String> {
    Err("TCP connection inspection is not implemented for this operating system".into())
}
