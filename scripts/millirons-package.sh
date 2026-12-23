#!/bin/bash
# Build the Millirons OpenBot fork, turn off the official auto-updater for this build,
# and optionally install it over /Applications/OpenBot.app.
# Usage: scripts/millirons-package.sh [--install]
set -euo pipefail
cd "$(dirname "$0")/.."

bun run package

APP="dist/mac-arm64/OpenBot.app"
# Marker that disables the official auto-updater (see updatesDisabledForLocalBuild).
touch "$APP/Contents/Resources/openbot-fork-no-updates"
# Also remove the updater feed file, as a second guard.
rm -f "$APP/Contents/Resources/app-update.yml"

if [ "${1:-}" = "--install" ]; then
  osascript -e 'tell application "OpenBot" to quit' 2>/dev/null || true
  sleep 3
  pkill -f "OpenBot.app/Contents/MacOS/OpenBot" 2>/dev/null || true
  sleep 1
  ditto "$APP" /Applications/OpenBot.app
fi
# Remove any update already downloaded by the official app.
rm -rf "$HOME/Library/Caches/openbot-updater"
echo "Millirons OpenBot build ready; auto-update is off for this build."
