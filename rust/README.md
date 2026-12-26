# O Code Native Rust Core Engine (`rust/`)

The `rust/` workspace is O Code's 100% memory-safe, zero-external-dependency native core engine. It builds a single self-contained binary (`ocode-core` on Linux, `ocode-core.exe` on Windows) that powers performance-critical and security-critical O Code subsystems natively on both platforms while preserving 100% Open VSX extension host compatibility.

Every crate starts with `#![forbid(unsafe_code)]` and uses **only** Rust `std` plus internal workspace crates. There are no crates.io dependencies, no C toolchains, no OpenSSL linkage, and no network access during builds: `rust/.cargo/config.toml` forces Cargo offline mode.

## Architecture

```text
rust/
├── Cargo.toml                  # Cargo workspace (version 1.152.0)
├── .cargo/config.toml          # [net] offline = true
├── README.md
└── crates/
    ├── ocode-json/             # Strict RFC 8259 JSON parser/serializer + Unicode \uXXXX/surrogate pairs
    ├── ocode-zdr/              # Pure-Rust SHA-256, secret scrubber, PII/telemetry detectors, ZDR attestation
    ├── ocode-titlecase/        # English + Öz Türkçe Title Case engine (dotted İ / dotless I orthography)
    ├── ocode-brain/            # Parallel Markdown walker, wikilink graph, BM25 search, context packs
    ├── ocode-analysis/         # Debug, Technical Debt, Security SAST/OWASP/CWE/ZDR, Architecture analyzers
    ├── ocode-swarm/            # Orchestrator-Subagent-Swarm wave planner, file locks, ZDR message board
    ├── ocode-engines/          # Godot .tscn, Blender 3D/O Code logo/.obj/.stl/.bpy, Motion spring physics
    └── ocode-core/             # CLI binary + persistent NDJSON JSON-RPC 2.0 stdio daemon (--rpc)
```

| Crate | Responsibility |
| --- | --- |
| `ocode-json` | Deterministic insertion-order JSON values, depth limit (256), strict number/string/surrogate validation, compact and pretty serializers. |
| `ocode-zdr` | FIPS 180-4 SHA-256, streaming file hashing, secret/token scrubbing (AWS, GitHub, Google, Stripe, Slack, JWT, Bearer, PEM, generic assignments), PII detection (email, IPv4, MAC, phone, credit card with Luhn, Turkish TCKN checksum, home paths), telemetry/analytics detection, ZDR policy JSON + SHA-256 attestation, whole-directory ZDR audit. |
| `ocode-titlecase` | Mirrors O Code's Title Case specification without regex compilation: brand normalization, sentence/technical-string guards, canonical acronyms, mnemonics, contractions, possessives, placeholders, codicons, English + Turkish conjunctions/prepositions, authentic `tr-TR` casing. |
| `ocode-brain` | Parallel workspace walker built on `std::thread::scope`, YAML-style frontmatter + `[[wikilink]]` + `#tag` + heading parser (skips fenced/inline code), bidirectional backlinks with alias/subfolder resolution, BM25 search with title/tag boosts and Turkish diacritic folding, Markdown context packs. |
| `ocode-analysis` | Directory-scanning analyzers: Debug (JS/Rust/Python/Java/Go stack traces + bug patterns), Technical Debt (complexity, nesting, code duplication, debt score + A-F grade), Security (SAST rules mapped to OWASP Top 10/CWE, secrets/PII/telemetry via `ocode-zdr`, ZDR compliance), Architecture (TS/JS/Rust/Python/Go imports, SCC circular dependencies, layer violations, fan-in/out hubs, orphans). |
| `ocode-swarm` | Deterministic Orchestrator/Subagent/Swarm wave scheduler, glob-aware conflict-free file-ownership lock manager (`patterns_overlap`), bounded in-memory ZDR message board that scrubs secrets and PII before storing and never touches disk. |
| `ocode-engines` | Godot 4 `.tscn` generator + strict parser; Blender `Vec3`/`Mesh` primitives (cube, UV sphere, cylinder, torus, extruded ring), watertight 3D O Code logo mesh (`V=256, F=512, χ=0`), `.obj` / `.stl` / `.bpy` exporters; Motion keyframe/bezier easing and exact analytic damped-spring physics + settling time + CSS/JSON generation. |
| `ocode-core` | CLI subcommands and persistent NDJSON JSON-RPC 2.0 daemon with sub-millisecond latency and zero disk state. |

## Build and Test

Requirements: Rust stable toolchain (edition 2021). No other dependencies.

```bash
cargo test --manifest-path rust/Cargo.toml
cargo build --release --manifest-path rust/Cargo.toml
```

The release binary is produced at `rust/target/release/ocode-core` (Linux) or `rust/target/release/ocode-core.exe` (Windows). `rust/target/` is ignored by git. The workspace contains 93 Rust tests across all 8 crates, including end-to-end stdio JSON-RPC integration tests that spawn the real `ocode-core` binary.

Release profile: `opt-level = 3`, `lto = false`, `codegen-units = 16`, `strip = true`, `panic = "unwind"`. Cold offline release build finishes in under 10 seconds on Linux x86_64, producing a ~1.5 MB stripped binary; warm incremental builds finish in about 1 second.

### Verification smoke tests

```bash
rust/target/release/ocode-core version
echo '{"jsonrpc":"2.0","id":1,"method":"ping","params":{}}' | rust/target/release/ocode-core --rpc
```

## CLI Reference

All subcommands are pure stdio, write JSON to stdout (except `titlecase <text>` plain output, and `--json`), and never persist user data.

```bash
# Engine metadata (valid JSON)
ocode-core version

# Title Case (English + Öz Türkçe)
ocode-core titlecase "find and replace in files"
# -> Find and Replace in Files
ocode-core titlecase "dosya ve klasör için ayarlar"
# -> Dosya ve Klasör için Ayarlar
ocode-core titlecase --json "DOSYA VE KLASÖR İÇİN AYARLAR"

# Code analysis: debug | tech-debt | security | architecture
ocode-core analyze --mode security --path ./src
ocode-core analyze --mode debug --path ./logs --text "TypeError: boom
    at add (src/app.ts:1:1)"

# Second Brain index, BM25 search and context pack
ocode-core brain-index --path ./notes
ocode-core brain-search --path ./notes --query "#rust memory" --limit 5 --context-pack

# Orchestrator / Subagent / Swarm wave plan
ocode-core swarm-plan --mode swarm --goal "Build memory-safe Rust core with ZDR"

# Creative engines: godot | blender | motion
ocode-core engine godot --prompt "3D platformer with player, floor and enemy"
ocode-core engine blender --prompt "Generate the O Code logo emblem"
ocode-core engine motion --prompt "fade and slide in with spring bounce"

# Strict Zero Data Retention directory audit + SHA-256 attestation
ocode-core zdr-audit --path .
```

## Persistent JSON-RPC 2.0 Daemon (`--rpc`)

`ocode-core --rpc` reads one JSON-RPC 2.0 request per NDJSON line from stdin and writes one response per line to stdout, flushing after every response. Requests are correlated by `id` (number, string, or null), lines are trimmed of `\r\n` for Windows compatibility, notifications without `id` receive no response, and the daemon keeps zero disk state.

### Supported methods

| Method | Params | Result summary |
| --- | --- | --- |
| `ping` | `{}` | `{ pong: true, timestampMs, uptimeMs, zdr, zeroDiskState, memorySafe }` |
| `version` | `{}` | `{ name: "ocode-core", version: "1.152.0", rust: true, memorySafe: true, unsafeCodeForbidden: true, zdr, modules: [8 crates], build }` |
| `titlecase` | `{ text }` | `{ text, original, locale: "tr" \| "en", turkish, changed, sentence, technical }` |
| `analyze` | `{ mode, path, text? }` | Full `AnalysisReport` (`summary`, `findings[]`, `metrics`) |
| `brain.index` | `{ path }` | Graph summary (`noteCount`, `linkCount`, `tags[]`, `hubs[]`, `orphans[]`, `unresolvedLinks[]`, `notes[]`) |
| `brain.search` | `{ path, query, limit?, contextPack?, budgetChars? }` | `{ query, totalNotes, hits[], contextPack? }` |
| `swarm.plan` | `{ mode, goal }` | `{ mode, goal, summary, waves[][], tasks[], locks[], boardChannels[], zdr, planHash }` |
| `swarm.checkLocks` | `{ locks: [{ agentId, pattern \| paths }] }` | `{ safe, conflicts[], conflictCount, lockCount, agentCount, zdr }` |
| `engines.godot` | `{ prompt }` | `{ engine: "godot", format: "tscn", filename, sceneName, rootType, nodeCount, scene, scriptPath?, script? }` |
| `engines.blender` | `{ prompt }` | `{ engine: "blender", shape, stats: { vertices, faces, edges, eulerCharacteristic, watertight, signedVolume, bounds }, obj, stl, bpy }` |
| `engines.motion` | `{ prompt }` | `{ engine: "motion", name, durationMs, fps, easing, tracks[], spring, springSamples[], css }` |
| `zdr.audit` | `{ path, text? }` | `{ report, policy, attestation, subjectDigest, zdr, inline? }` |

### JSON-RPC error codes

| Code | Meaning |
| --- | --- |
| `-32700` | Parse error (malformed JSON or invalid UTF-8 line) |
| `-32600` | Invalid Request (`jsonrpc` not `"2.0"`, missing/invalid `method`, non-object request) |
| `-32601` | Method not found |
| `-32602` | Invalid params (missing required field, wrong type, invalid mode) |
| `-32000` | Server/application error (missing path, I/O failure) |

### Example session

```bash
printf '%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"ping","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"titlecase","params":{"text":"işlem ve ayarlar için iletişim"}}' \
  | ./rust/target/release/ocode-core --rpc
```

### Measured performance (Linux x86_64 release build)

| Benchmark | Result |
| --- | --- |
| Pipelined `ping` throughput (1000 requests) | ~0.020 ms/request (~49,500 req/s) |
| Interactive `ping` round-trip | 0.074 ms median, 0.181 ms p95 |
| `titlecase` RPC (Turkish title) | ~0.39 ms |
| `version` RPC | ~0.16 ms |
| `engines.godot` 3D platformer scene | ~0.22 ms |
| `engines.motion` spring animation spec | ~0.32 ms |
| `engines.blender` O Code logo (256 vertices, 512 triangles + OBJ + STL + bpy) | ~5.1 ms |

## Strict Zero Data Retention (ZDR)

O Code operates under the `strict-zero-data-retention` policy: no telemetry, no analytics, no crash reporting, no prompt/code retention, no disk state, Open VSX extension gallery, and automatic extension updates.

- Secrets and API tokens are detected deterministically and replaced with `[REDACTED:<kind>]`; raw secret values never appear in findings, reports, JSON-RPC responses, or the Swarm message board.
- PII is detected across source trees and masked/redacted in every output.
- Telemetry SDKs, endpoints, and tracking identifiers are flagged as High severity ZDR violations by `analyze --mode security`.
- `zdr-audit` / `zdr.audit` produce a deterministic SHA-256 subject digest of the audited tree and a SHA-256 attestation binding the ZDR policy to that digest and finding count.
- The Swarm `MessageBoard` is an in-memory bounded ring buffer: it scrubs secrets and PII before storing, never persists to disk or network, and supports instant `clear()`.

## Title Case and Turkish Orthography

The native `ocode-titlecase` engine is a zero-regex port of the O Code Title Case specification:

- English articles, conjunctions, and prepositions stay lowercase mid-title unless first, last, or following `:`, `—`, `–`, `/`, `(`, or `[`.
- Turkish conjunctions (`ve`, `veya`, `ile`, `ama`, `fakat`, `çünkü`, `hem`, ...) and postpositions (`için`, `gibi`, `kadar`, `göre`, `karşı`, `üzere`, `sonra`, `önce`, ...) stay lowercase mid-title.
- Authentic Turkish casing (`tr-TR`): uppercase `i` becomes dotted `İ`, uppercase `ı` becomes dotless `I`, lowercase `I` becomes `ı`, lowercase `İ` becomes `i` (for example `için` -> `İçin`, `izin ile ilgili ayarlar` -> `İzin ile İlgili Ayarlar`, `DOSYA VE KLASÖR İÇİN AYARLAR` -> `Dosya ve Klasör için Ayarlar`).
- Sentences, multi-line prose, versions, URLs, paths, globs, keyboard shortcuts, identifiers, placeholders, codicons, and code snippets are preserved without title-casing.
- O Code brand normalization converts Visual Studio Code / VS Code / VSCode / Code - OSS to "O Code" while protecting URLs, file paths, extension IDs, CSS variables, and identifiers.

## Native Creative Engines

- **Godot 4**: Prompt-driven `.tscn` generation for 3D scenes (player, enemy, floor, cube, sphere, O Code logo, camera, directional light), 2D platformer scenes, and Control/UI menus, plus generated GDScript and a strict `.tscn` parser that round-trips every generated scene.
- **Blender**: Procedural watertight geometry with outward-oriented normals, including the 3D extruded O Code logo mesh (annular letter "O" extruded along Z; 64 segments; 256 vertices, 512 triangles, Euler characteristic 0, positive signed volume), exported as Wavefront `.obj`, ASCII `.stl`, and a runnable Blender Python (`.bpy`) script with smooth shading, bevel modifier, and O Code brand materials.
- **Motion**: Keyframe tracks with linear, cubic ease, and CSS `cubic-bezier` easing; exact analytic damped harmonic oscillator spring physics (underdamped, critically damped, overdamped); settling-time calculation; spring sampling; and prompt-driven CSS `@keyframes` + JSON generation.

## TypeScript / Electron Integration

The workbench talks to `ocode-core` through a clean main-process IPC service:

- `src/vs/platform/ocode/common/ocodeRustCore.ts` — pure TypeScript interface `IOCodeRustCoreService`, decorator `'ocodeRustCoreService'`, IPC channel `'ocodeRustCore'`, and RPC/status types.
- `src/vs/platform/ocode/node/ocodeRustCoreService.ts` — main-process service that discovers and spawns the bundled binary in `--rpc` mode, correlates requests by id, guards timeouts, captures diagnostics, auto-restarts after unexpected exits, and disposes cleanly.
- `src/vs/workbench/contrib/ocode/electron-browser/ocodeRustCoreClient.ts` — registers the main-process remote service and the command `O Code: Inspect Rust Core Engine` (`ocode.rustCore.status`) showing live binary status, version, memory-safety guarantee, loaded crates, and real ping RTT.

Binary auto-discovery order: `OCODE_RUST_CORE_BINARY` env override → packaged `resources/app/bin/ocode-core(.exe)` → `<appRoot>/bin/ocode-core(.exe)` → repo `rust/target/release/ocode-core(.exe)` (plus debug fallback) across common app/cwd ancestor layouts. `OCODE_RUST_CORE_TIMEOUT_MS` overrides the default 15 s request timeout.

## Safety Guarantees

- `#![forbid(unsafe_code)]` at the top of every crate (libraries and binary).
- Zero external crates; `[dependencies]` contains only path dependencies between workspace crates.
- Strict JSON parser rejects trailing commas, leading zeros, lone surrogates, unescaped control characters, non-finite numbers, and nesting deeper than 256 levels.
- Directory walkers never follow symlinks, cap file sizes and counts, skip binary files, and ignore `.git`, `node_modules`, `target`, `out`, `.build`, and other generated directories.
- Bounded memory: Swarm board capacity is capped; JSON nesting is capped; file counts/sizes are capped; spring and cubic-bezier solvers are numerically guarded.
