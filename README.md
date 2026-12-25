# O Code

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE.txt)
[![Issues](https://img.shields.io/github/issues/egemenkrdsek-boop/O-Code.svg)](https://github.com/egemenkrdsek-boop/O-Code/issues)

O Code is a desktop-focused fork of VS Code Desktop built around **Zero Data Retention (ZDR)**, clean O Code branding, and full Open VSX extension support.

## Highlights

- **Zero Data Retention**: All product telemetry, crash reporting, experiments, and third-party telemetry endpoints are disabled by default and removed from the runtime. No usage data, error reports, or stack traces are collected or transmitted.
- **O Code Identity**: Branded from the ground up with the Black (`#000000`), White (`#FFFFFF`), and Red (`#FF0000`) O Code logo palette, O Code Dark / Light / High Contrast themes, and Title Case UI copy.
- **Extensions & Auto-Updates**: Connected to [Open VSX](https://open-vsx.org) for extension search, installation, and automatic updates (`extensions.autoUpdate` is enabled by default).
- **Desktop Builds**: Packaging templates for Windows (Inno Setup, Appx, Visual Elements), macOS (`.app` bundle), and Linux (`.deb`, `.rpm`, Snap, `.desktop`, AppStream, MIME).
- **Supabase Backend**: Optional account and sync infrastructure lives in [`backend/supabase`](https://github.com/egemenkrdsek-boop/O-Code/blob/main/backend/supabase/README.md).

## Privacy & Zero Data Retention

O Code enforces a strict Zero Data Retention policy:

- `telemetry.telemetryLevel` defaults to `off`.
- `telemetry.enableTelemetry` and `telemetry.enableCrashReporter` default to `false`.
- Telemetry appenders (1DS / Application Insights), error telemetry uploads, and agent-host telemetry senders are strict no-op stubs.
- See the [privacy & backend documentation](https://github.com/egemenkrdsek-boop/O-Code/blob/main/backend/supabase/README.md) for details.

## Building From Source

O Code uses Node.js 24 (see `.nvmrc`) and `pnpm`:

```bash
pnpm install --frozen-lockfile
pnpm run compile
pnpm run typecheck-client
```

See the [project instructions](.github/copilot-instructions.md) for development, debugging, and testing workflows.

## Feedback & Contributing

- [Report issues or request features](https://github.com/egemenkrdsek-boop/O-Code/issues)
- [View releases](https://github.com/egemenkrdsek-boop/O-Code/releases)
- Review [documentation](https://github.com/egemenkrdsek-boop/O-Code#readme)

## License

Licensed under the [MIT](LICENSE.txt) license.
