#!/usr/bin/env bash
set -euo pipefail

BIN_PATH="${1:-$(pwd)/src-tauri/target/release/overfiles}"
APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$APP_DIR"

sed "s|^Exec=.*|Exec=\"${BIN_PATH}\" %U|" "$(dirname "$0")/overfiles.desktop" > "$APP_DIR/overfiles.desktop"
chmod 644 "$APP_DIR/overfiles.desktop"

if [[ "${2:-}" == "--default" ]]; then
  if command -v xdg-mime >/dev/null 2>&1; then
    xdg-mime default overfiles.desktop inode/directory
  fi
fi

echo "Installed $APP_DIR/overfiles.desktop"
