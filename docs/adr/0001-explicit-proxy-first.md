# ADR 0001: Start with an explicit local proxy

- Status: Accepted
- Date: 2026-12-01

## Context

Transparent traffic capture is privileged and has different OS-specific requirements. On macOS it requires Network Extension packaging, entitlements, signing, and system approval. Linux and Windows likewise need privileged native components. The current development environment does not include the platform approvals or native provider implementations.

## Decision

Ship a loopback-only SOCKS5 TCP proxy as the first runnable core. Clients must explicitly opt in. Platform status describes native capture as unavailable. Do not silently alter system proxy or firewall settings.

## Consequences

The core can demonstrate delay, jitter and rate limits for compatible TCP clients, but cannot condition arbitrary existing app traffic. UDP, QUIC, transparent process matching, service IPC and system metrics are deferred. Stream-chunk discard can corrupt protocols and is documented as destructive rather than described as packet loss.
