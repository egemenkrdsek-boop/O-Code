# O Code Cross-Platform Installer Builders

This directory contains the packaging scripts used by [`.github/workflows/build-installers.yml`](../../.github/workflows/build-installers.yml) to turn the `VSCode-<platform>-<arch>` directories produced by VS Code's gulp packaging tasks into user-facing installers for Windows, macOS, and Linux.

## Workflow

The `Build Installers` workflow runs on:

- `workflow_dispatch` with optional `create_release` (default `true`) and `release_tag` (default `v1.152.0`) inputs.
- Pushes to tags matching `v*`.

| Job | Runner | Gulp build | Artifacts |
| --- | --- | --- | --- |
| `build-windows` | `windows-latest` | `vscode-win32-x64-min`, `vscode-win32-x64-inno-updater`, `vscode-win32-x64-user-setup`, `vscode-win32-x64-system-setup` | `OCodeUserSetup-x64-<version>.exe`, `OCodeSetup-x64-<version>.exe`, `O-Code-win32-x64-<version>.zip` |
| `build-macos` | `macos-14` (arm64) and `macos-15-intel` (x64, experimental on `continue-on-error`) | `vscode-darwin-<arch>-min` | `O-Code-<version>-<arch>.dmg`, `O-Code-<version>-darwin-<arch>.zip` |
| `build-linux` | `ubuntu-24.04` | `vscode-linux-x64-min`, `vscode-linux-x64-prepare-deb`, `vscode-linux-x64-build-deb`, `vscode-linux-x64-prepare-rpm`, `vscode-linux-x64-build-rpm` | `O-Code-<version>-x64.AppImage`, `o-code-linux-x64-<version>.tar.gz`, `ocode_<version>-<revision>_amd64.deb`, `ocode-<version>-<revision>.el8.x86_64.rpm` |

The `publish-release` job downloads all `ocode-installers-*` artifacts, generates a unified `SHA256SUMS.txt`, and creates or updates the GitHub Release with every installer attached when `create_release` is `true` or the workflow was triggered by a tag push.

Each platform job writes a platform-local `SHA256SUMS.txt` and uploads it inside its artifact for diagnostics; the release job regenerates one unified `SHA256SUMS.txt` from the final release assets.

## Shared Prerequisites

All build jobs run `pnpm install --frozen-lockfile`, `node build/lib/builtInExtensions.ts` (to download the `product.json` built-in extensions ahead of packaging), and the matching `pnpm run gulp vscode-<platform>-<arch>-min` task. The `vscode-*-min` tasks compile the client, compile and package built-in extensions, bundle the workbench, package Electron, and generate the Node.js compile cache; they do not require a separate `core-ci` run.

The build jobs export `NODE_OPTIONS=--max-old-space-size=8192`, `ELECTRON_SKIP_BINARY_DOWNLOAD=1`, `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`, `GITHUB_TOKEN`, and a per-platform `VSCODE_ARCH`. `GITHUB_TOKEN` avoids rate limits when downloading Electron, built-in extensions, policy/sysroot assets, and Windows Explorer command DLLs.

The Linux job installs the native build dependencies (`build-essential`, `pkg-config`, `libx11-dev`, `libx11-xcb-dev`, `libxkbfile-dev`, `libsecret-1-dev`, `libkrb5-dev`, `rpm`, `fakeroot`, `dpkg-dev`), desktop/AppImage helpers (`desktop-file-utils`, `libfuse2t64`, `squashfs-tools`, `zsync`, `file`), and the runtime packages needed to launch the packaged Electron application during Node.js compile-cache generation and AppImage maintenance (`xvfb`, `libgtk-3-0`, `libgbm1`, `bubblewrap`, `socat`). It allows unprivileged user namespaces (`kernel.apparmor_restrict_unprivileged_userns=0`) and starts Xvfb on `DISPLAY=:10`, matching VS Code's Linux build agents.

## macOS: `build-macos-dmg.sh`

Run after `pnpm run gulp vscode-darwin-<arch>-min` (which writes `../VSCode-darwin-<arch>` next to the repository checkout):

```bash
scripts/build-installers/build-macos-dmg.sh ../VSCode-darwin-arm64 1.152.0 arm64 ./dist
scripts/build-installers/build-macos-dmg.sh ../VSCode-darwin-x64 1.152.0 x64 ./dist
```

Arguments:

1. Built `VSCode-darwin-<arch>` directory containing `O Code.app` (name derived from `product.json` `nameLong`).
2. Product version (matching `package.json`, without a leading `v`).
3. Target architecture: `arm64` or `x64`.
4. Output directory for the `.dmg` and `.zip`.

Behavior:

- Stages `O Code.app` with `ditto`, adds an `/Applications` symlink, embeds `.VolumeIcon.icns` from `resources/darwin/code.icns`, and embeds `build/darwin/dmg-background-stable.tiff` as `.background/dmg-background.tiff`.
- Creates a writable HFS+ UDRW image, applies the Finder icon-view window layout (app position, `/Applications` position, background picture, window bounds) through AppleScript, sets the custom volume icon bit, detaches, and converts to compressed UDZO (`O-Code-<version>-<arch>.dmg`).
- If Finder AppleScript is unavailable or fails on a headless runner, or the writable-image path fails, it logs a warning and falls back to a standard compressed UDZO DMG created with `hdiutil` (still containing the app, `/Applications` symlink, and volume icon).
- Creates `O-Code-<version>-darwin-<arch>.zip` with `ditto -c -k --sequesterRsrc --keepParent`, keeping `O Code.app` at the archive root.
- Verifies the DMG with `hdiutil verify` and the ZIP with `unzip -t`.

Environment overrides: `OCODE_DISABLE_DMG_LAYOUT=1` skips the Finder layout step, `OCODE_DMG_VOLUME_NAME` overrides the mounted volume name, and `OCODE_REPO_ROOT` overrides the repository root.

## Linux: `build-linux-appimage.sh`

Run after `pnpm run gulp vscode-linux-<arch>-min` (which writes `../VSCode-linux-<arch>` next to the repository checkout):

```bash
scripts/build-installers/build-linux-appimage.sh ../VSCode-linux-x64 1.152.0 x64 ./dist
```

Arguments:

1. Built `VSCode-linux-<arch>` directory containing the `ocode` executable and `resources/app`.
2. Product version (without a leading `v`).
3. Target architecture: `x64` or `arm64`.
4. Output directory for the `.AppImage` and `.tar.gz`.

Behavior:

- Creates `o-code-linux-<arch>-<version>.tar.gz` containing the packaged tree under a top-level `o-code-linux-<arch>-<version>/` directory (via GNU tar `--transform` when available).
- Builds a clean `AppDir` containing the packaged application plus `AppRun`, `o-code.desktop` (derived from `product.json` branding: `Name`, `Exec`, `Icon`, `StartupWMClass`, workspace MIME type and `ocode` URL handler), `o-code.png`, and `.DirIcon`.
- `AppRun` keeps Electron's user-namespace sandbox when available and only adds `--no-sandbox` when running as root, when `OCODE_DISABLE_SANDBOX=1`/`OCODE_APPIMAGE_SANDBOX=0` is set, or when unprivileged user namespaces are unavailable (common on Ubuntu 24.04 AppArmor defaults and required for FUSE-mounted AppImages where setuid `chrome-sandbox` cannot work).
- Uses an existing `appimagetool` when found on `PATH` or supplied via `APPIMAGETOOL`, otherwise downloads the architecture-matched continuous release into `$OCODE_TOOL_CACHE` (default `${TMPDIR:-/tmp}/o-code-build-tools`) and verifies its ELF magic. It runs with `APPIMAGE_EXTRACT_AND_RUN=1` and `--no-appstream`, sets `ARCH` to `x86_64` or `aarch64`, validates the desktop file when `desktop-file-validate` is installed, and produces `O-Code-<version>-<arch>.AppImage`.
- Verifies both outputs are non-empty and that the AppImage is an ELF executable.

Environment overrides: `APPIMAGETOOL`, `OCODE_TOOL_CACHE`, `OCODE_REPO_ROOT`.

For `.deb` and `.rpm` packages, run the same gulp tasks as CI after building the client:

```bash
pnpm run gulp vscode-linux-x64-prepare-deb
pnpm run gulp vscode-linux-x64-build-deb
pnpm run gulp vscode-linux-x64-prepare-rpm
pnpm run gulp vscode-linux-x64-build-rpm
```

The `.deb` is written to `.build/linux/deb/amd64/deb/` and the `.rpm` to `.build/linux/rpm/x86_64/`.

## Windows: `package-win32-portable.ps1`

Run after packaging the Windows client and creating both Inno Setup installers:

```powershell
pnpm run gulp vscode-win32-x64-min
pnpm run gulp vscode-win32-x64-inno-updater
pnpm run gulp vscode-win32-x64-user-setup
pnpm run gulp vscode-win32-x64-system-setup

pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/build-installers/package-win32-portable.ps1 `
  -SourceDir ..\VSCode-win32-x64 `
  -Version 1.152.0 `
  -Arch x64 `
  -OutputDir dist\installers\windows-x64
```

Parameters:

- `-SourceDir`: built `VSCode-win32-<arch>` directory (contains `O Code.exe`).
- `-Version`: product version (without a leading `v`).
- `-Arch`: `x64` or `arm64`.
- `-OutputDir`: directory that receives the portable ZIP and copied Inno Setup installers.
- `-RepoRoot`: repository root containing `.build\win32-<arch>\` (defaults to two levels above the script).
- `-SkipSetupInstallers`: portable ZIP only.

Behavior:

- Creates `O-Code-win32-<arch>-<version>.zip` using `7z.exe` with the application files at the archive root (matching VS Code's portable ZIP layout) and excluding `CodeSignSummary*.md`; falls back to `Compress-Archive` if 7-Zip is unavailable.
- Copies `.build\win32-<arch>\user-setup\OCodeSetup.exe` to `OCodeUserSetup-<arch>-<version>.exe` and `.build\win32-<arch>\system-setup\OCodeSetup.exe` to `OCodeSetup-<arch>-<version>.exe`, validating that each file is a non-trivial PE executable (`MZ` header). Missing Inno Setup outputs produce a warning (and CI fails later on the explicit artifact verification step).
- Inno Setup writes `OCodeSetup.exe` for both targets (see `build/win32/code.iss` `OutputBaseFilename=OCodeSetup`); the user/system distinction is encoded by copying them into separate output names.

For stable builds, `build/win32/code.iss` also embeds the Windows 11 Explorer context-menu AppX package and DLL. The workflow mirrors VS Code's official stable pipeline before packaging: it downloads `code_explorer_command_<arch>.dll` with `node build/win32/explorer-dll-fetcher.ts .build/win32/appx` before the client build, and packs `code_<arch>.appx` with `makeappx.exe` after `vscode-win32-x64-min` (using the Windows SDK tools added to `PATH` for `signtool.exe` and `makeappx.exe`).

## Stable Windows packaging prerequisite

`product.json` currently sets `"quality": "stable"`. With a stable quality, `build/gulpfile.vscode.ts` enables the AppX branch and requires a `win32ContextMenu` object with `x64`/`arm64` `clsid` values:

```json
"win32ContextMenu": {
  "x64": { "clsid": "YOUR-X64-UUID" },
  "arm64": { "clsid": "YOUR-ARM64-UUID" }
}
```

The `clsid` values must be UUIDs (`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`). The Windows AppX manifest schema requires bare UUIDs without surrounding `{}` braces for `desktop5:Verb/@Clsid` and `com:Class/@Id`, so `build/gulpfile.vscode.ts` and `build/gulpfile.vscode.win32.ts` strip optional braces and validate the UUID format with `util.normalizeClsid`.

Without `win32ContextMenu.x64.clsid`, `vscode-win32-x64-min` fails while building the AppX manifest (`product.win32ContextMenu![arch].clsid`). The workflow's `Validate Windows packaging metadata` step fails fast with a clear message when this metadata is missing or malformed. Either add stable CLSIDs to `product.json` (recommended, matching the file explorer context-menu registration) or adjust the Windows packaging path so the AppX branch is not enabled for the chosen quality.

## Signing and Release Notes

- The CI workflow builds unsigned installers. macOS users will see Gatekeeper warnings until the `.app` is signed with a Developer ID certificate and notarized; Windows users will see SmartScreen warnings until the `.exe` files are Authenticode-signed. Signing requires repository secrets and platform certificates not present in this workflow.
- `publish-release` creates `SHA256SUMS.txt` with lowercase SHA-256 hashes (`<hash>  <filename>`) for every uploaded installer; users can verify downloads with `sha256sum -c SHA256SUMS.txt` (Linux) or `shasum -a 256 -c SHA256SUMS.txt` (macOS).
- Updater note: `backend/supabase/functions/updates/index.ts` scores release assets by platform keyword and extension. The macOS ZIP (`...darwin...zip`), Linux tarball (`...linux...tar.gz`), and Windows portable ZIP (`...win32...zip`) match its naming heuristics; if the Windows update service should deliver the Inno Setup installer instead of the portable ZIP, publish an additional alias named with `win32` and `.exe` (for example `O-Code-<version>-win32-x64.exe` copied from the user setup installer).
