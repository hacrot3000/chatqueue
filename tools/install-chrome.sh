#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
case "${1:---build-only}" in --build-only) ;; *) echo "Usage: bash tools/install-chrome.sh [--build-only]" >&2; exit 2;; esac
command -v python3 >/dev/null || { echo "Install Python 3 first." >&2; exit 1; }
python3 "$ROOT/tools/build-extension.py" chrome
echo "Open chrome://extensions, enable Developer mode, and Load unpacked: $ROOT/dist/chrome-unpacked"
