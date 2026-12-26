# O Code

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE.txt)
[![Issues](https://img.shields.io/github/issues/egemenkrdsek-boop/O-Code.svg)](https://github.com/egemenkrdsek-boop/O-Code/issues)

O Code is a desktop-focused fork of VS Code Desktop built around **Zero Data Retention (ZDR)**, clean O Code branding, a memory-safe **Rust Core Engine**, **Öz Türkçe** localization, and full Open VSX extension support.

## Highlights

- **Zero Data Retention**: All product telemetry, crash reporting, experiments, and third-party telemetry endpoints are disabled by default and removed from the runtime. No usage data, error reports, or stack traces are collected or transmitted.
- **Öz Türkçe (`tr`)**: Built-in offline Turkish display language pack with one-click switching (`O Code: Switch Display Language (Öz Türkçe / English)` and `O Code: Switch to Öz Türkçe`) — no Marketplace or network download required, with O Code Title Case and Turkish `İ`/`I` orthography.
- **Memory-Safe Rust Core (`ocode-core`)**: Native Rust engine (`#![forbid(unsafe_code)]`, zero external dependencies, zero disk state) bundled into Windows and Linux desktop packages and exposed to the workbench via JSON-RPC 2.0 over IPC.
- **Orchestrator-Subagent-Swarm Studio**: Coordinator plans and verification checklists, scoped specialist subagents, multi-wave parallel swarms with independent QA verification, and a CLI terminal harness.
- **Second Brain**: Local Markdown knowledge vault with workspace indexing, editor selection capture, local note management, and context packs.
- **Analysis Modes**: Debug, Technical Debt, Security, and Architecture & Performance analyzers with Problems panel diagnostics and one-click handoff to Swarm fix briefs.
- **Embedded Creative & Office Cores**: Godot 4, Blender 3D, Motion Video, and **LibreOffice Document Core** (Writer / Calc / Impress) tabs with interactive viewports, live Calc formulas, OpenDocument (`.fodt` / `.fods` / `.fodp`), PDF, DOCX, XLSX and PPTX export, OBJ/STL/Python exports, and optional portable local runtimes under `~/.o-code/engines/`.
- **O Code Identity**: Branded from the ground up with the Black (`#000000`), White (`#FFFFFF`), and Red (`#FF0000`) O Code logo palette, O Code Dark / Light / High Contrast themes, and Title Case UI copy.
- **Extensions & Auto-Updates**: Connected to [Open VSX](https://open-vsx.org) for extension search, installation, and automatic updates (`extensions.autoUpdate` is enabled by default).
- **Windows & Linux Installers**: Automated GitHub Actions installer builds for Windows x64 (Inno Setup `OCodeUserSetup` / `OCodeSetup`, AppX, portable ZIP) and Linux x64 (AppImage, portable tarball, `.deb`, `.rpm`), including Rust Core tests and binary smoke checks.
- **Supabase Backend**: Optional stateless Zero Data Retention backend lives in [`backend/supabase`](https://github.com/egemenkrdsek-boop/O-Code/blob/main/backend/supabase/README.md).

## Privacy & Zero Data Retention

O Code enforces a strict Zero Data Retention policy:

- `telemetry.telemetryLevel` defaults to `off`.
- `telemetry.enableTelemetry` and `telemetry.enableCrashReporter` default to `false`.
- Telemetry appenders (1DS / Application Insights), error telemetry uploads, and agent-host telemetry senders are strict no-op stubs.
- Prompts, chat history, code, and Second Brain notes stay on-device; stateless backend requests carry ephemeral ZDR headers only.
- See the [privacy & backend documentation](https://github.com/egemenkrdsek-boop/O-Code/blob/main/backend/supabase/README.md) for details.

## Building From Source

O Code uses Node.js 24 (see `.nvmrc`), `pnpm`, and Rust (`cargo`):

```bash
pnpm install --frozen-lockfile
cargo test --manifest-path rust/Cargo.toml
cargo build --release --manifest-path rust/Cargo.toml
pnpm run compile
pnpm run typecheck-client
```

See the [project instructions](.github/copilot-instructions.md) and [`rust/README.md`](rust/README.md) for development, debugging, testing, and Rust Core crate details.

## Feedback & Contributing

- [Report issues or request features](https://github.com/egemenkrdsek-boop/O-Code/issues)
- [View releases](https://github.com/egemenkrdsek-boop/O-Code/releases)
- Review [documentation](https://github.com/egemenkrdsek-boop/O-Code#readme)

## License

Licensed under the [MIT](LICENSE.txt) license.
