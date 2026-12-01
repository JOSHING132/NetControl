# Changelog

This project is in an early MVP stage. User-facing changes are recorded here.

## Unreleased

- Add per-instance connection and byte counters (`ProxyServer::stats`) and a
  `local_addr` accessor, plus lifecycle logs with duration and transferred bytes.
- Fix Windows handlers inheriting the listener's non-blocking flag, which made
  every accepted connection fail with `WouldBlock`.
- Add loopback-only SOCKS5 integration tests (echo relay, method/command
  rejection, refused destination) and a clippy-clean `default_path` for Windows.
- Add process, grouped application, and established TCP connection filters.
- Add English and Russian UI, persistent light/dark themes, and a burgundy visual theme.
- Document SOCKS5 versus native interception limits and OS-specific build steps.
