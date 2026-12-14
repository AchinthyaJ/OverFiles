#!/usr/bin/env bash
set -euo pipefail

BIN_PATH="${1:-$(pwd)/src-tauri/target/release/overfiles}"
APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/512x512/apps"
mkdir -p "$APP_DIR" "$ICON_DIR"

sed "s|^Exec=.*|Exec=\"${BIN_PATH}\" %U|" "$(dirname "$0")/overfiles.desktop" > "$APP_DIR/overfiles.desktop"
chmod 644 "$APP_DIR/overfiles.desktop"

cp "$(dirname "$0")/../icon.png" "$ICON_DIR/overfiles.png"
chmod 644 "$ICON_DIR/overfiles.png"
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q "${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor" || true

if [[ "${2:-}" == "--default" ]]; then
  if command -v xdg-mime >/dev/null 2>&1; then
    xdg-mime default overfiles.desktop inode/directory
  fi
fi

echo "Installed $APP_DIR/overfiles.desktop"
