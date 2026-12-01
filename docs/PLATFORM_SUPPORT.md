# Platform support and feasibility

## macOS (current development host: Apple Silicon, macOS 27.2.1)

The current program can list processes, group likely app bundles, inspect established TCP connections with `lsof`, and run a loopback SOCKS5 TCP proxy. A target application must opt into the proxy. NetControl cannot identify and redirect the existing sockets of arbitrary applications. Process and connection inspection are read-only; they do not apply traffic rules.

Apple's Network Extension framework includes transparent proxy and content-filter providers for macOS. The supported deployment path uses an app or system extension and the corresponding `com.apple.developer.networking.networkextension` entitlement. For Developer ID distribution, the capability must be enabled for the app identifier and provisioned; the user must approve installation/activation. This repository contains no extension target, entitlement, provisioning profile, signing setup, or native Swift/Objective-C glue. Therefore transparent per-app shaping is not available in this build.

Sources: [Apple TN3134: Network Extension provider deployment](https://developer.apple.com/documentation/technotes/tn3134-network-extension-provider-deployment), [Network Extensions entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.developer.networking.networkextension), [NEAppProxyProvider](https://developer.apple.com/documentation/networkextension/neappproxyprovider).

## Windows

A robust transparent per-process path normally requires Windows Filtering Platform integration and a privileged callout driver/service. No such driver, installer, service, signing, or recovery path is included. Only the explicit proxy path is in scope for this core.

## Linux

Per-application policy can be built with cgroups and firewall/eBPF mechanisms, but requires privileged setup and careful cleanup after crashes. No such adapter or privilege helper is included.

## Capability matrix

| Feature | Status |
| --- | --- |
| SOCKS5 TCP CONNECT | Implemented |
| Added delay / jitter | Implemented as one startup delay per direction plus per-chunk jitter; stream-level approximation |
| Throughput cap | Implemented independently per direction |
| `loss_percent` | Implemented as stream-chunk discard; destructive and not packet loss |
| Process listing | Implemented using `ps` / `tasklist` / `/proc` |
| Application grouping | Implemented as a path/name heuristic |
| Established TCP connection filter | Implemented as a best-effort snapshot using `lsof` / `netstat` / `ss`; UDP and byte counters are not included |
| Transparent per-app selection | Not implemented |
| UDP, QUIC, WebRTC UDP | Not supported by this proxy |
| Existing process redirection | Not implemented |
| Profiles in TOML | Implemented |
| Traffic counters / charts | Not implemented |
| System service / privileged IPC | Not implemented |
| Emergency reset | Not needed by current loopback-only foreground proxy; no system rules are installed |
| Tauri command bridge | Implemented for profile edits, process discovery, connection snapshots, and proxy lifecycle |
