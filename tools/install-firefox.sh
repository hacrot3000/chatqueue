#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODE="${1:---run}"
case "$MODE" in --run|--build-only) ;; *) echo "Usage: bash tools/install-firefox.sh [--run|--build-only]" >&2; exit 2;; esac
command -v python3 >/dev/null || { echo "Install Python 3 first." >&2; exit 1; }
if [[ "$MODE" == --run ]]; then
  command -v web-ext >/dev/null || { echo "Install Mozilla web-ext: npm install -g web-ext" >&2; exit 1; }
fi
DIST="$ROOT/dist"
mkdir -p "$DIST"
python3 "$ROOT/tools/build-extension.py" firefox
[[ "$MODE" == --build-only ]] && exit 0
if [[ "$(uname -s)" == Darwin ]]; then
  DEFAULT_PROFILE="$HOME/Library/Application Support/ChatQueueDev/FirefoxProfile"
else
  DEFAULT_PROFILE="${XDG_DATA_HOME:-$HOME/.local/share}/chatqueue-dev/firefox-profile"
fi
PROFILE="${CQS_FIREFOX_PROFILE:-$DEFAULT_PROFILE}"
mkdir -p "$PROFILE"
# Firefox itself checks the live profile lock; .parentlock may persist after exit.
ARGS=(run --source-dir "$DIST/unpacked" --target firefox-desktop --firefox-profile "$PROFILE" --keep-profile-changes --no-reload --start-url "https://chatgpt.com/")
if [[ -n "${CQS_FIREFOX_BINARY:-}" ]]; then
  ARGS+=(--firefox "$CQS_FIREFOX_BINARY")
elif [[ "$(uname -s)" == Darwin && -x "/Applications/Firefox.app/Contents/MacOS/firefox" ]]; then
  ARGS+=(--firefox "/Applications/Firefox.app/Contents/MacOS/firefox")
fi
echo "Launching Firefox with temporary add-on. Profile: $PROFILE"
echo "Keep this terminal running; rerun after Firefox exits. This is not a signed permanent installation."
exec web-ext "${ARGS[@]}"
