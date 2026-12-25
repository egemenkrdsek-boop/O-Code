#!/usr/bin/env bash
#---------------------------------------------------------------------------------------------
#  Copyright (c) Microsoft Corporation. All rights reserved.
#  Licensed under the MIT License. See License.txt in the project root for license information.
#---------------------------------------------------------------------------------------------

# Builds the Linux AppImage installer and portable tarball for O Code from a
# packaged VSCode-linux-<arch> directory.
#
# Usage:
#   build-linux-appimage.sh <VSCode-linux-arch-dir> <version> <arch> <output-dir>
#
# Example:
#   scripts/build-installers/build-linux-appimage.sh ../VSCode-linux-x64 1.152.0 x64 ./dist
#
# Outputs:
#   <output-dir>/O-Code-<version>-<arch>.AppImage
#   <output-dir>/o-code-linux-<arch>-<version>.tar.gz
#
# Environment overrides:
#   APPIMAGETOOL=<path>         Use an existing appimagetool executable instead
#                               of downloading one.
#   OCODE_TOOL_CACHE=<dir>      Cache directory for the downloaded appimagetool.
#   OCODE_REPO_ROOT=<path>      Override the repository root (used by tests).

set -euo pipefail

usage() {
	cat <<'EOF'
Usage: build-linux-appimage.sh <VSCode-linux-<arch>-dir> <version> <arch> <output-dir>

Arguments:
  VSCode-linux-<arch>-dir  Packaged directory produced by vscode-linux-<arch>-min
  version                  Product version (for example 1.152.0)
  arch                     Target architecture: x64 or arm64
  output-dir               Directory that receives the .AppImage and .tar.gz files
EOF
}

die() {
	printf 'error: %s\n' "$*" >&2
	exit 1
}

warn() {
	printf 'warning: %s\n' "$*" >&2
}

# Reads a string value from product.json when python3 is available, otherwise
# returns the provided O Code default.
product_value() {
	local key="$1"
	local fallback="$2"
	if [ -f "$PRODUCT_FILE" ] && command -v python3 >/dev/null 2>&1; then
		python3 -c 'import json,sys; p=json.load(open(sys.argv[1],encoding="utf-8")); v=p.get(sys.argv[2]); print(v if isinstance(v,str) and v else sys.argv[3])' "$PRODUCT_FILE" "$key" "$fallback"
	else
		printf '%s\n' "$fallback"
	fi
}

is_safe_name() {
	printf '%s' "$1" | grep -Eq '^[A-Za-z0-9._-]+$'
}

get_appimagetool() {
	if [ -n "${APPIMAGETOOL:-}" ]; then
		if [ ! -x "$APPIMAGETOOL" ]; then
			die "APPIMAGETOOL is not executable: $APPIMAGETOOL"
		fi
		printf '%s\n' "$APPIMAGETOOL"
		return
	fi

	if command -v appimagetool >/dev/null 2>&1; then
		command -v appimagetool
		return
	fi

	local appimage_arch cache_dir tool_path url downloaded magic
	case "$ARCH" in
		x64) appimage_arch="x86_64" ;;
		arm64) appimage_arch="aarch64" ;;
		*) die "Unsupported architecture '$ARCH'" ;;
	esac

	cache_dir="${OCODE_TOOL_CACHE:-${TMPDIR:-/tmp}/o-code-build-tools}"
	mkdir -p "$cache_dir"
	tool_path="$cache_dir/appimagetool-${appimage_arch}.AppImage"

	if [ ! -s "$tool_path" ]; then
		downloaded=0
		# Prefer the current AppImage/appimagetool repository and fall back to the
		# historical AppImageKit continuous release.
		for url in \
			"https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-${appimage_arch}.AppImage" \
			"https://github.com/AppImage/AppImageKit/releases/download/continuous/appimagetool-${appimage_arch}.AppImage"; do
			printf 'Downloading appimagetool from %s\n' "$url" >&2
			rm -f "$tool_path"
			if command -v curl >/dev/null 2>&1; then
				if curl -fsSL --retry 3 --retry-delay 2 --connect-timeout 20 -o "$tool_path" "$url"; then
					downloaded=1
					break
				fi
			elif command -v wget >/dev/null 2>&1; then
				if wget -qO "$tool_path" "$url"; then
					downloaded=1
					break
				fi
			else
				die "Neither curl nor wget is available to download appimagetool"
			fi
			rm -f "$tool_path"
		done
		if [ "$downloaded" -ne 1 ]; then
			die "Failed to download appimagetool for ${appimage_arch}"
		fi
		chmod +x "$tool_path"
	fi

	magic="$(head -c 4 "$tool_path" | od -An -tx1 | tr -d ' \n')"
	if [ "$magic" != "7f454c46" ]; then
		die "Downloaded appimagetool is not an ELF executable: $tool_path"
	fi
	printf '%s\n' "$tool_path"
}

if [ "$#" -ne 4 ]; then
	usage >&2
	exit 1
fi

SOURCE_DIR="$1"
VERSION="$2"
ARCH="$3"
OUTPUT_DIR="$4"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="${OCODE_REPO_ROOT:-$(cd "$SCRIPT_DIR/../.." && pwd)}"
PRODUCT_FILE="$REPO_ROOT/product.json"

case "$ARCH" in
	x64) APPIMAGE_ARCH="x86_64" ;;
	arm64) APPIMAGE_ARCH="aarch64" ;;
	*) die "Unsupported architecture '$ARCH' (expected x64 or arm64)" ;;
esac

if [ -z "$VERSION" ] || printf '%s' "$VERSION" | grep -Eq '[^0-9A-Za-z._+-]'; then
	die "Invalid version '$VERSION'"
fi

if [ ! -d "$SOURCE_DIR" ]; then
	die "Source directory does not exist: $SOURCE_DIR"
fi
SOURCE_DIR="$(cd "$SOURCE_DIR" && pwd)"

PRODUCT_NAME_LONG="$(product_value nameLong 'O Code')"
APP_BINARY="$(product_value applicationName 'ocode')"
DESKTOP_NAME="$(product_value linuxDesktopName 'com.ocode.OCode')"
ICON_NAME="$(product_value linuxIconName 'o-code')"
URL_PROTOCOL="$(product_value urlProtocol 'ocode')"

for name in "$APP_BINARY" "$ICON_NAME" "$DESKTOP_NAME" "$URL_PROTOCOL"; do
	if ! is_safe_name "$name"; then
		die "Unsupported product identifier '$name' in product.json"
	fi
done

APP_BINARY_PATH="$SOURCE_DIR/$APP_BINARY"
if [ ! -f "$APP_BINARY_PATH" ]; then
	die "Expected application binary not found: $APP_BINARY_PATH"
fi
if [ ! -x "$APP_BINARY_PATH" ]; then
	die "Application binary is not executable: $APP_BINARY_PATH"
fi

ICON_SRC="$REPO_ROOT/resources/linux/code.png"
if [ ! -f "$ICON_SRC" ]; then
	ICON_SRC="$SOURCE_DIR/resources/linux/code.png"
fi
if [ ! -f "$ICON_SRC" ]; then
	die "Could not find the Linux application icon (resources/linux/code.png)"
fi

mkdir -p "$OUTPUT_DIR"
OUTPUT_DIR="$(cd "$OUTPUT_DIR" && pwd)"

APPIMAGE_NAME="O-Code-${VERSION}-${ARCH}.AppImage"
APPIMAGE_PATH="$OUTPUT_DIR/$APPIMAGE_NAME"
TAR_NAME="o-code-linux-${ARCH}-${VERSION}.tar.gz"
TAR_PATH="$OUTPUT_DIR/$TAR_NAME"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/o-code-appimage.XXXXXX")"
APP_DIR="$WORK_DIR/o-code.AppDir"

cleanup() {
	rm -rf "$WORK_DIR"
}
trap cleanup EXIT

echo "Packaging ${PRODUCT_NAME_LONG} (version ${VERSION}, arch ${ARCH})..."
echo "  Source: $SOURCE_DIR"
echo "  Output: $OUTPUT_DIR"

echo "Creating portable tarball ${TAR_NAME}..."
rm -f "$TAR_PATH"
BUILD_PARENT="$(dirname "$SOURCE_DIR")"
BUILD_BASE="$(basename "$SOURCE_DIR")"
if ! is_safe_name "$BUILD_BASE"; then
	die "Unsupported characters in build directory name: $BUILD_BASE"
fi
ARCHIVE_ROOT="o-code-linux-${ARCH}-${VERSION}"
if tar --version 2>/dev/null | grep -qi 'GNU tar'; then
	tar --owner=0 --group=0 --numeric-owner \
		--transform="s|^${BUILD_BASE}|${ARCHIVE_ROOT}|" \
		-czf "$TAR_PATH" -C "$BUILD_PARENT" "$BUILD_BASE"
else
	tar --owner=0 --group=0 --numeric-owner \
		-czf "$TAR_PATH" -C "$BUILD_PARENT" "$BUILD_BASE"
fi
if [ ! -s "$TAR_PATH" ]; then
	die "Failed to create tarball at $TAR_PATH"
fi

echo "Staging AppDir..."
mkdir -p "$APP_DIR"
cp -a "$SOURCE_DIR"/. "$APP_DIR"/
chmod 755 "$APP_DIR/$APP_BINARY"
if [ -f "$APP_DIR/bin/$APP_BINARY" ]; then
	chmod 755 "$APP_DIR/bin/$APP_BINARY"
fi

cp "$ICON_SRC" "$APP_DIR/${ICON_NAME}.png"
cp "$ICON_SRC" "$APP_DIR/.DirIcon"

DESKTOP_FILE_NAME="${ICON_NAME}.desktop"
cat > "$APP_DIR/$DESKTOP_FILE_NAME" <<EOF
[Desktop Entry]
Name=${PRODUCT_NAME_LONG}
Comment=Zero-Retention Code Editor.
GenericName=Text Editor
Exec=${APP_BINARY} %F
Icon=${ICON_NAME}
Type=Application
Terminal=false
StartupNotify=false
StartupWMClass=${DESKTOP_NAME}
Categories=TextEditor;Development;IDE;
MimeType=application/x-${APP_BINARY}-workspace;x-scheme-handler/${URL_PROTOCOL};
Keywords=${APP_BINARY};editor;ide;
Actions=new-empty-window;

[Desktop Action new-empty-window]
Name=New Empty Window
Exec=${APP_BINARY} --new-window %F
Icon=${ICON_NAME}
EOF
chmod 644 "$APP_DIR/$DESKTOP_FILE_NAME"

if command -v desktop-file-validate >/dev/null 2>&1; then
	desktop-file-validate "$APP_DIR/$DESKTOP_FILE_NAME"
fi

cat > "$APP_DIR/AppRun" <<'APPRUN_EOF'
#!/bin/sh
set -e

HERE="${APPDIR:-}"
if [ -z "$HERE" ]; then
	HERE="$(dirname "$(readlink -f "$0")")"
fi

export PATH="$HERE/usr/bin:$HERE/bin:$PATH"

# The SUID chrome-sandbox helper does not work from a FUSE-mounted AppImage.
# Keep Electron's user-namespace sandbox when the system allows it, and fall
# back to --no-sandbox only when running as root, when explicitly requested,
# or when unprivileged user namespaces are unavailable.
if [ "$(id -u)" = "0" ]; then
	set -- --no-sandbox "$@"
elif [ "${OCODE_DISABLE_SANDBOX:-0}" = "1" ] || [ "${OCODE_APPIMAGE_SANDBOX:-auto}" = "0" ]; then
	set -- --no-sandbox "$@"
elif command -v unshare >/dev/null 2>&1 && ! unshare --user --map-root-user true >/dev/null 2>&1; then
	set -- --no-sandbox "$@"
fi

exec "$HERE/@APP_BINARY@" "$@"
APPRUN_EOF
sed "s|@APP_BINARY@|${APP_BINARY}|g" "$APP_DIR/AppRun" > "$APP_DIR/AppRun.tmp"
mv "$APP_DIR/AppRun.tmp" "$APP_DIR/AppRun"
chmod 755 "$APP_DIR/AppRun"

APPIMAGETOOL_BIN="$(get_appimagetool)"

echo "Building ${APPIMAGE_NAME}..."
rm -f "$APPIMAGE_PATH"
ARCH="$APPIMAGE_ARCH" APPIMAGE_EXTRACT_AND_RUN=1 \
	"$APPIMAGETOOL_BIN" --no-appstream "$APP_DIR" "$APPIMAGE_PATH"

if [ ! -s "$APPIMAGE_PATH" ]; then
	die "AppImage was not created at $APPIMAGE_PATH"
fi
chmod 755 "$APPIMAGE_PATH"

if command -v file >/dev/null 2>&1; then
	if ! file "$APPIMAGE_PATH" | grep -q 'ELF'; then
		die "AppImage output is not an ELF executable: $APPIMAGE_PATH"
	fi
fi

echo "Created Linux installers:"
printf '  %s (%s)\n' "$APPIMAGE_PATH" "$(du -h "$APPIMAGE_PATH" | cut -f1 | tr -d '[:space:]')"
printf '  %s (%s)\n' "$TAR_PATH" "$(du -h "$TAR_PATH" | cut -f1 | tr -d '[:space:]')"
