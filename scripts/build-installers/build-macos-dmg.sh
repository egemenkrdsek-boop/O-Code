#!/usr/bin/env bash
#---------------------------------------------------------------------------------------------
#  Copyright (c) Microsoft Corporation. All rights reserved.
#  Licensed under the MIT License. See License.txt in the project root for license information.
#---------------------------------------------------------------------------------------------

# Builds the macOS DMG installer and ZIP archive for O Code from a packaged
# VSCode-darwin-<arch> directory (containing "O Code.app").
#
# Usage:
#   build-macos-dmg.sh <VSCode-darwin-arch-dir> <version> <arch> <output-dir>
#
# Example:
#   scripts/build-installers/build-macos-dmg.sh ../VSCode-darwin-arm64 1.152.0 arm64 ./dist
#
# Outputs:
#   <output-dir>/O-Code-<version>-<arch>.dmg
#   <output-dir>/O-Code-<version>-darwin-<arch>.zip
#
# Environment overrides:
#   OCODE_DISABLE_DMG_LAYOUT=1  Skip the Finder AppleScript window layout step and
#                               produce a standard compressed UDZO DMG.
#   OCODE_REPO_ROOT=<path>      Override the repository root (used by tests).
#   OCODE_DMG_VOLUME_NAME=<name> Override the mounted DMG volume name.

set -euo pipefail

usage() {
	cat <<'EOF'
Usage: build-macos-dmg.sh <VSCode-darwin-<arch>-dir> <version> <arch> <output-dir>

Arguments:
  VSCode-darwin-<arch>-dir  Packaged directory containing "O Code.app"
  version                   Product version (for example 1.152.0)
  arch                      Target architecture: arm64 or x64
  output-dir                Directory that receives the .dmg and .zip files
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
	arm64|x64) ;;
	*) die "Unsupported architecture '$ARCH' (expected arm64 or x64)" ;;
esac

if [ -z "$VERSION" ] || printf '%s' "$VERSION" | grep -Eq '[^0-9A-Za-z._+-]'; then
	die "Invalid version '$VERSION'"
fi

if [ ! -d "$SOURCE_DIR" ]; then
	die "Source directory does not exist: $SOURCE_DIR"
fi
SOURCE_DIR="$(cd "$SOURCE_DIR" && pwd)"

if ! command -v hdiutil >/dev/null 2>&1; then
	die "hdiutil is required (run this script on macOS)"
fi
if ! command -v ditto >/dev/null 2>&1; then
	die "ditto is required (run this script on macOS)"
fi

PRODUCT_NAME_LONG="$(product_value nameLong 'O Code')"
PRODUCT_NAME_SHORT="$(product_value nameShort 'O Code')"
APP_NAME="${PRODUCT_NAME_LONG}.app"
APP_BUNDLE="$SOURCE_DIR/$APP_NAME"
VOLUME_NAME="${OCODE_DMG_VOLUME_NAME:-$PRODUCT_NAME_LONG}"

if [ ! -d "$APP_BUNDLE" ]; then
	die "Expected app bundle not found: $APP_BUNDLE"
fi

APP_EXECUTABLE="$APP_BUNDLE/Contents/MacOS/$PRODUCT_NAME_SHORT"
if [ ! -x "$APP_EXECUTABLE" ]; then
	die "Expected app executable not found or not executable: $APP_EXECUTABLE"
fi

ICON_SRC="$REPO_ROOT/resources/darwin/code.icns"
BACKGROUND_SRC="$REPO_ROOT/build/darwin/dmg-background-stable.tiff"

mkdir -p "$OUTPUT_DIR"
OUTPUT_DIR="$(cd "$OUTPUT_DIR" && pwd)"

DMG_NAME="O-Code-${VERSION}-${ARCH}.dmg"
ZIP_NAME="O-Code-${VERSION}-darwin-${ARCH}.zip"
DMG_PATH="$OUTPUT_DIR/$DMG_NAME"
ZIP_PATH="$OUTPUT_DIR/$ZIP_NAME"

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/o-code-dmg.XXXXXX")"
STAGING_DIR="$WORK_DIR/staging"
RW_DMG="$WORK_DIR/o-code-rw.dmg"
MOUNT_POINT=""

cleanup() {
	if [ -n "$MOUNT_POINT" ] && [ -d "$MOUNT_POINT" ]; then
		hdiutil detach "$MOUNT_POINT" -quiet -force >/dev/null 2>&1 || true
	fi
	rm -rf "$WORK_DIR"
}
trap cleanup EXIT

echo "Packaging ${APP_NAME} (version ${VERSION}, arch ${ARCH})..."
echo "  Source: $APP_BUNDLE"
echo "  Output: $OUTPUT_DIR"

mkdir -p "$STAGING_DIR"

# Copy the bundle with ditto so symlinks, permissions, extended attributes and
# code signatures are preserved.
ditto "$APP_BUNDLE" "$STAGING_DIR/$APP_NAME"
ln -s /Applications "$STAGING_DIR/Applications"

if [ -f "$ICON_SRC" ]; then
	cp "$ICON_SRC" "$STAGING_DIR/.VolumeIcon.icns"
	if [ -x /usr/bin/SetFile ]; then
		/usr/bin/SetFile -a C "$STAGING_DIR" || true
	fi
else
	warn "Volume icon not found at $ICON_SRC; continuing without .VolumeIcon.icns"
fi

if [ -f "$BACKGROUND_SRC" ]; then
	mkdir -p "$STAGING_DIR/.background"
	cp "$BACKGROUND_SRC" "$STAGING_DIR/.background/dmg-background.tiff"
else
	warn "DMG background not found at $BACKGROUND_SRC; continuing without custom background"
fi

echo "Creating writable disk image..."
CREATE_RW=1
if ! hdiutil create -srcfolder "$STAGING_DIR" \
	-volname "$VOLUME_NAME" \
	-fs HFS+ \
	-format UDRW \
	-ov "$RW_DMG" >/dev/null; then
	CREATE_RW=0
	warn "Could not create writable UDRW image; creating a standard compressed UDZO DMG directly"
fi

if [ "$CREATE_RW" -eq 1 ] && [ "${OCODE_DISABLE_DMG_LAYOUT:-0}" != "1" ]; then
	echo "Applying Finder window layout (volume: ${VOLUME_NAME})..."
	ATTACH_OUTPUT=""
	if ATTACH_OUTPUT="$(hdiutil attach "$RW_DMG" -readwrite -noverify -noautoopen 2>&1)"; then
		MOUNT_POINT="$(printf '%s\n' "$ATTACH_OUTPUT" | sed -n 's|^.*\(/Volumes/.*\)$|\1|p' | head -n 1)"
	else
		warn "Could not mount writable image; continuing with standard compressed UDZO DMG"
		printf '%s\n' "$ATTACH_OUTPUT" >&2
	fi

	if [ -n "$MOUNT_POINT" ] && [ -d "$MOUNT_POINT" ]; then
		if [ -f "$ICON_SRC" ]; then
			cp "$ICON_SRC" "$MOUNT_POINT/.VolumeIcon.icns" >/dev/null 2>&1 || true
			if [ -x /usr/bin/SetFile ]; then
				/usr/bin/SetFile -a C "$MOUNT_POINT" >/dev/null 2>&1 || true
			fi
		fi
		if [ -f "$BACKGROUND_SRC" ]; then
			mkdir -p "$MOUNT_POINT/.background" >/dev/null 2>&1 || true
			cp "$BACKGROUND_SRC" "$MOUNT_POINT/.background/dmg-background.tiff" >/dev/null 2>&1 || true
		fi

		LAYOUT_APPLIED=0
		if command -v osascript >/dev/null 2>&1; then
			APPLESCRIPT_FILE="$WORK_DIR/dmg-layout.applescript"
			cat > "$APPLESCRIPT_FILE" <<APPLESCRIPT
set diskAlias to (POSIX file "$MOUNT_POINT") as alias
tell application "Finder"
	open diskAlias
	tell diskAlias
		set current view of container window to icon view
		set toolbar visible of container window to false
		set statusbar visible of container window to false
		set the bounds of container window to {100, 100, 580, 452}
		set viewOptions to the icon view options of container window
		set arrangement of viewOptions to not arranged
		set icon size of viewOptions to 80
		try
			set background picture of viewOptions to file ".background:dmg-background.tiff"
		end try
		set position of item "$APP_NAME" of container window to {120, 160}
		set position of item "Applications" of container window to {360, 160}
		update without registering applications
		delay 1
		close
	end tell
end tell
APPLESCRIPT

			# Guard against a headless runner blocking on an automation consent
			# prompt: give Finder 45 seconds, then terminate osascript and fall
			# back to the standard compressed UDZO DMG.
			osascript "$APPLESCRIPT_FILE" &
			OSASCRIPT_PID=$!
			(
				sleep 45
				kill -TERM "$OSASCRIPT_PID" >/dev/null 2>&1 || true
			) &
			WATCHDOG_PID=$!
			if wait "$OSASCRIPT_PID"; then
				LAYOUT_APPLIED=1
				echo "Finder window layout applied"
			else
				warn "Finder AppleScript layout failed or timed out (headless runner?); using standard compressed UDZO DMG"
			fi
			kill "$WATCHDOG_PID" >/dev/null 2>&1 || true
			wait "$WATCHDOG_PID" 2>/dev/null || true
		else
			warn "osascript not available; using standard compressed UDZO DMG"
		fi

		sync || true
		if hdiutil detach "$MOUNT_POINT" -quiet >/dev/null 2>&1 || hdiutil detach "$MOUNT_POINT" -quiet -force >/dev/null 2>&1; then
			MOUNT_POINT=""
		fi

		if [ "$LAYOUT_APPLIED" -eq 0 ]; then
			echo "Note: producing a standard compressed UDZO DMG without custom Finder layout"
		fi
	else
		warn "Unable to determine mount point for writable image; continuing with standard compressed UDZO DMG"
		MOUNT_POINT=""
	fi
fi

rm -f "$DMG_PATH"
echo "Compressing disk image (UDZO)..."
if [ "$CREATE_RW" -eq 1 ] && [ -f "$RW_DMG" ] && \
	hdiutil convert "$RW_DMG" -format UDZO -imagekey zlib-level=9 -o "$DMG_PATH" -ov >/dev/null; then
	:
else
	warn "Converting writable image failed or was skipped; creating a standard UDZO DMG from the staging folder"
	rm -f "$DMG_PATH"
	hdiutil create -srcfolder "$STAGING_DIR" \
		-volname "$VOLUME_NAME" \
		-fs HFS+ \
		-format UDZO \
		-imagekey zlib-level=9 \
		-ov "$DMG_PATH" >/dev/null
fi

if [ ! -s "$DMG_PATH" ]; then
	die "DMG was not created at $DMG_PATH"
fi

hdiutil verify "$DMG_PATH" >/dev/null

echo "Creating ZIP archive..."
rm -f "$ZIP_PATH"
(
	cd "$SOURCE_DIR"
	ditto -c -k --sequesterRsrc --keepParent "$APP_NAME" "$ZIP_PATH"
)

if [ ! -s "$ZIP_PATH" ]; then
	die "ZIP was not created at $ZIP_PATH"
fi
if command -v unzip >/dev/null 2>&1; then
	unzip -t "$ZIP_PATH" >/dev/null
fi

echo "Created macOS installers:"
printf '  %s (%s)\n' "$DMG_PATH" "$(du -h "$DMG_PATH" | cut -f1 | tr -d '[:space:]')"
printf '  %s (%s)\n' "$ZIP_PATH" "$(du -h "$ZIP_PATH" | cut -f1 | tr -d '[:space:]')"
