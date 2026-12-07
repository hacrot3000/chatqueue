#!/usr/bin/env bash
# Standalone ChatQueue installer/updater for macOS and Linux.
set -euo pipefail

REPO_URL="https://github.com/hacrot3000/chatqueue.git"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
CALLER_DIR="$(pwd -P)"

fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }
usage() {
  cat <<'HELP'
Usage: bash update-then-build.sh [--help]
Run inside an existing ChatQueue checkout to update and build it, or
run a downloaded copy to install into chatqueue/ beside the script.
Requires Git and Python 3.8+. Builds Firefox and Chrome; browser loading
is manual. Existing checkout branches are preserved (fast-forward only).
HELP
}
case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  '') [[ $# -eq 0 ]] || fail 'Unexpected empty argument.' ;;
  *) usage >&2; exit 2 ;;
esac

command -v git >/dev/null 2>&1 || fail 'Install Git first.'
command -v python3 >/dev/null 2>&1 || fail 'Install Python 3.8 or newer first.'
python3 -c 'import sys; sys.exit(sys.version_info < (3, 8))' || fail 'Python 3.8 or newer is required.'

is_chatqueue_root() {
  local dir="$1" top origin
  top="$(git -C "$dir" rev-parse --show-toplevel 2>/dev/null)" || return 1
  [[ "$(cd -- "$top" && pwd -P)" == "$dir" ]] || return 1
  origin="$(git -C "$dir" config --get remote.origin.url)" || return 1
  case "$origin" in
    https://github.com/hacrot3000/chatqueue|https://github.com/hacrot3000/chatqueue.git|git@github.com:hacrot3000/chatqueue|git@github.com:hacrot3000/chatqueue.git|ssh://git@github.com/hacrot3000/chatqueue|ssh://git@github.com/hacrot3000/chatqueue.git) return 0 ;;
    *) return 1 ;;
  esac
}

ROOT=""
# A copy tracked in the repository updates that repository even when called
# from another directory. A downloaded copy can also be run from a checkout.
for candidate in "$SCRIPT_DIR" "$CALLER_DIR"; do
  if is_chatqueue_root "$candidate"; then ROOT="$candidate"; break; fi
done

if [[ -z "$ROOT" ]]; then
  TARGET="$SCRIPT_DIR/chatqueue"
  [[ ! -L "$TARGET" ]] || fail "Refusing symbolic-link install destination: $TARGET"
  if [[ -d "$TARGET" ]] && is_chatqueue_root "$(cd -- "$TARGET" && pwd -P)"; then
    ROOT="$(cd -- "$TARGET" && pwd -P)"
  else
    if [[ -e "$TARGET" ]]; then
      [[ -d "$TARGET" ]] || fail "Install destination is not a directory: $TARGET"
      [[ -z "$(ls -A -- "$TARGET")" ]] || fail "Install destination is not empty or is not a ChatQueue checkout: $TARGET"
    fi
    printf 'Installing ChatQueue into %s\n' "$TARGET"
    git clone --branch main -- "$REPO_URL" "$TARGET"
    ROOT="$(cd -- "$TARGET" && pwd -P)"
    is_chatqueue_root "$ROOT" || fail 'Cloned repository could not be verified.'
  fi
fi

BRANCH="$(git -C "$ROOT" symbolic-ref --quiet --short HEAD)" || fail "Detached HEAD in $ROOT; check out a branch before updating."
printf 'Updating ChatQueue (%s) in %s\n' "$BRANCH" "$ROOT"
# Do not reset, switch branches, stash, or overwrite the user's local changes.
git -C "$ROOT" pull --ff-only origin "$BRANCH"

for file in manifest.json tools/build-extension.py tools/install-firefox.sh tools/install-chrome.sh; do
  [[ -f "$ROOT/$file" ]] || fail "Incomplete checkout: missing $file"
done
cd -- "$ROOT"
printf '\nBuilding Firefox and Chrome packages...\n'
bash tools/install-firefox.sh --build-only
bash tools/install-chrome.sh --build-only
printf '\nBuild complete. Load the extension from:\n  Firefox: %s/dist/unpacked/manifest.json\n  Chrome:  %s/dist/chrome-unpacked/\n' "$ROOT" "$ROOT"
printf 'Run this script again to update and rebuild. Reload the extension in your browser, then refresh ChatGPT tabs.\n'
