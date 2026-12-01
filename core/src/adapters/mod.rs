//! Platform capabilities. None of these adapters claims transparent system capture.
#[derive(Debug, Clone, serde::Serialize)]
pub struct PlatformStatus {
    pub platform: &'static str,
    pub mode: &'static str,
    pub detail: &'static str,
}
pub fn status() -> PlatformStatus {
    #[cfg(target_os = "macos")]
    {
        PlatformStatus {
            platform: "macOS",
            mode: "explicit-proxy",
            detail: "Для прозрачного управления приложениями нужна подписанная системная Network Extension и разрешения Apple; они не включены.",
        }
    }
    #[cfg(target_os = "windows")]
    {
        PlatformStatus {
            platform: "Windows",
            mode: "explicit-proxy",
            detail: "Для прозрачного управления приложениями нужны драйвер Windows Filtering Platform и системная служба; они не включены.",
        }
    }
    #[cfg(target_os = "linux")]
    {
        PlatformStatus {
            platform: "Linux",
            mode: "explicit-proxy",
            detail: "Для прозрачного управления приложениями нужна системная интеграция с cgroups и nftables/eBPF; она не включена.",
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        PlatformStatus {
            platform: "other",
            mode: "unsupported",
            detail: "Эта операционная система не поддерживается.",
        }
    }
}
