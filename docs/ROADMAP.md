# Roadmap

## MVP (current)

- [x] Rust core, TOML profile validation, foreground SOCKS5 TCP proxy.
- [x] Loopback-only bind guard and process listing.
- [x] macOS feasibility notes and truthful platform status.
- [x] React UI wired to Tauri commands for proxy lifecycle, profiles, and process listing.
- [x] Built the macOS `.app` bundle and verified the desktop window plus process-list command.

## Next

- [ ] Add protocol integration tests using loopback echo servers.
- [ ] Verify proxy start/stop from the desktop UI on an isolated port.
- [ ] Verify DMG packaging on a host that supports `hdiutil`.
- [ ] Add integration tests for desktop commands and proxy lifecycle.
- [ ] Add safe app launch support with explicit proxy arguments and per-app compatibility notes.
- [ ] Replace stream-chunk discard with a clear packet-loss unsupported state until packet-level providers exist.
- [ ] Add connection counters and lifecycle monitoring.

## Native per-application control

- [ ] macOS Network Extension system extension: entitlement request, signing, user approval, app identity matching, uninstall/recovery, and independent validation.
- [ ] Windows WFP adapter and signed driver/service.
- [ ] Linux cgroup/nftables or eBPF adapter with least privilege and deterministic cleanup.

Each adapter must have its own capability detection and integration tests. UI controls must remain unavailable when the host capability is absent.
