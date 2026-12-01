use netcontrol_core::{adapters, process, proxy, Profile, Settings};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
};
use tauri::State;

struct AppState {
    settings_path: PathBuf,
    settings: Mutex<Settings>,
    proxy: Mutex<Option<proxy::ProxyServer>>,
    config_error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AppSnapshot {
    settings: Settings,
    running: bool,
    platform: adapters::PlatformStatus,
}

fn lock<T>(mutex: &Mutex<T>) -> Result<MutexGuard<'_, T>, String> {
    mutex
        .lock()
        .map_err(|_| "Application state is unavailable".to_owned())
}

fn settings_path() -> PathBuf {
    Settings::default_path()
}

fn persist_settings(path: &Path, settings: &Settings) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    let encoded = toml::to_string_pretty(settings).map_err(|error| error.to_string())?;
    fs::write(path, encoded).map_err(|error| format!("Could not save configuration: {error}"))
}

#[tauri::command]
fn get_app_snapshot(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    if let Some(error) = &state.config_error {
        return Err(format!("Configuration file is invalid: {error}"));
    }
    let settings = lock(&state.settings)?.clone();
    let proxy = lock(&state.proxy)?;
    let running = proxy.as_ref().is_some_and(proxy::ProxyServer::is_running);
    drop(proxy);
    Ok(AppSnapshot {
        settings,
        running,
        platform: adapters::status(),
    })
}

#[tauri::command]
fn list_processes() -> Result<process::ProcessSnapshot, String> {
    process::list()
}

#[tauri::command]
fn start_proxy(profile_name: String, state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let settings = lock(&state.settings)?;
    let profile = settings
        .profiles
        .iter()
        .find(|profile| profile.name == profile_name)
        .cloned()
        .ok_or_else(|| format!("Unknown profile: {profile_name}"))?;
    let mut proxy_slot = lock(&state.proxy)?;
    if proxy_slot.is_some() {
        return Err("The proxy is already running".into());
    }
    *proxy_slot = Some(proxy::start(&settings.listen, profile)?);
    drop(settings);
    drop(proxy_slot);
    get_app_snapshot(state)
}

#[tauri::command]
fn stop_proxy(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    lock(&state.proxy)?.take();
    get_app_snapshot(state)
}

#[tauri::command]
fn create_profile(state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let mut settings = lock(&state.settings)?;
    if lock(&state.proxy)?.is_some() {
        return Err("Stop the proxy before creating a profile".into());
    }
    let mut number = settings.profiles.len() + 1;
    let name = loop {
        let candidate = format!("Custom {number}");
        if !settings
            .profiles
            .iter()
            .any(|profile| profile.name == candidate)
        {
            break candidate;
        }
        number += 1;
    };
    let profile = Profile {
        name: name.clone(),
        ..Profile::default()
    };
    settings.profiles.push(profile);
    settings.active_profile = name;
    persist_settings(&state.settings_path, &settings)?;
    drop(settings);
    get_app_snapshot(state)
}

#[tauri::command]
fn save_profile(profile: Profile, state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    profile.validate()?;
    let mut settings = lock(&state.settings)?;
    if lock(&state.proxy)?.is_some() {
        return Err("Stop the proxy before changing profile settings".into());
    }
    if let Some(existing) = settings
        .profiles
        .iter_mut()
        .find(|existing| existing.name == profile.name)
    {
        *existing = profile;
    } else {
        settings.profiles.push(profile);
    }
    persist_settings(&state.settings_path, &settings)?;
    drop(settings);
    get_app_snapshot(state)
}

#[tauri::command]
fn select_profile(profile_name: String, state: State<'_, AppState>) -> Result<AppSnapshot, String> {
    let mut settings = lock(&state.settings)?;
    if lock(&state.proxy)?.is_some() {
        return Err("Stop the proxy before switching profiles".into());
    }
    if !settings
        .profiles
        .iter()
        .any(|profile| profile.name == profile_name)
    {
        return Err(format!("Unknown profile: {profile_name}"));
    }
    settings.active_profile = profile_name;
    persist_settings(&state.settings_path, &settings)?;
    drop(settings);
    get_app_snapshot(state)
}

fn load_settings(path: &PathBuf) -> (Settings, Option<String>) {
    if path.exists() {
        match Settings::load(path) {
            Ok(settings) => (settings, None),
            Err(error) => (Settings::default(), Some(error)),
        }
    } else {
        (Settings::default(), None)
    }
}

fn main() {
    let path = settings_path();
    let (settings, config_error) = load_settings(&path);
    let state = AppState {
        settings_path: path,
        settings: Mutex::new(settings),
        proxy: Mutex::new(None),
        config_error,
    };

    tauri::Builder::default()
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            get_app_snapshot,
            list_processes,
            start_proxy,
            stop_proxy,
            create_profile,
            save_profile,
            select_profile
        ])
        .run(tauri::generate_context!())
        .expect("NetControl desktop app failed to start");
}
