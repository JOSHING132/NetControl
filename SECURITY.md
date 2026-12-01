# Security Policy

## Supported versions

Security reports are accepted for the latest source on the default branch. Older snapshots and pre-release binaries may not receive fixes.

## Reporting a vulnerability

Please do not publish an unpatched vulnerability in a public issue. Use GitHub private vulnerability reporting for this repository when available. If private reporting is unavailable, contact the maintainer through [Telegram](https://t.me/sharzhukov) and include only the details needed to reproduce the issue. The maintainer will coordinate a fix and disclosure date with the reporter.

## Security boundaries

- The SOCKS5 listener must remain bound to loopback; exposing it to a network allows unauthenticated use.
- The current proxy supports TCP CONNECT and requires applications to opt in explicitly. It does not install a system service, firewall rule, driver, or network extension.
- loss_percent discards chunks from the TCP byte stream and can corrupt application data. It is not packet loss.
- Process and established-TCP inspection are read-only snapshots and may be incomplete because of OS permissions.
- Do not include credentials, private keys, or personal data in bug reports or example configuration files.
