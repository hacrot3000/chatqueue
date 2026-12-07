#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"
git pull --ff-only
bash tools/install-firefox.sh --build-only
bash tools/install-chrome.sh --build-only
