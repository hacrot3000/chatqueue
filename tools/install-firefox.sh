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
# Package only the active extension; exclude other/, old signatures, old XPI, Git and tools.
python3 - "$ROOT" "$DIST" <<'PY'
import json, pathlib, shutil, sys, tempfile, zipfile
root, dist = map(pathlib.Path, sys.argv[1:])
manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
files = ['manifest.json', 'background.js', 'content.js', 'content.css', 'i18n.js', 'queue-settings.js']
dirs = ['_locales', 'icons', 'export', 'popup']
stage = pathlib.Path(tempfile.mkdtemp(prefix='cqs-stage-', dir=dist))
try:
    for name in files:
        shutil.copy2(root / name, stage / name)
    for name in dirs:
        shutil.copytree(root / name, stage / name, ignore=shutil.ignore_patterns('.DS_Store', '*.xpi', '*.zip', '__pycache__'))
    for cs in manifest.get('content_scripts', []):
        for name in cs.get('js', []) + cs.get('css', []):
            if not (stage / name).is_file():
                raise RuntimeError('Missing manifest resource: ' + name)
    for name in manifest.get('background', {}).get('scripts', []):
        if not (stage / name).is_file():
            raise RuntimeError('Missing background resource: ' + name)
    package = dist / ('chatgpt-queue-sender-' + manifest['version'] + '-local.xpi')
    # Upstream 4f5f9255: validate the raw ZIP names, CRC and manifest before
    # replacing the last known good XPI. Use an exclusive temporary file.
    with tempfile.NamedTemporaryFile(prefix='cqs-xpi-', suffix='.tmp', dir=dist, delete=False) as tmp:
        temporary = pathlib.Path(tmp.name)
    try:
        expected = set()
        with zipfile.ZipFile(temporary, 'w', zipfile.ZIP_DEFLATED) as archive:
            for path in sorted(stage.rglob('*')):
                if path.is_file():
                    name = path.relative_to(stage).as_posix()
                    if not name or name.startswith('/') or '\\' in name or any(
                        part in ('', '.', '..') for part in name.split('/')
                    ):
                        raise RuntimeError('Unsafe ZIP entry name: ' + repr(name))
                    expected.add(name)
                    archive.write(path, arcname=name)
        with zipfile.ZipFile(temporary, 'r') as archive:
            names = [entry.orig_filename for entry in archive.infolist()]
            if len(names) != len(expected) or set(names) != expected or any(
                name.startswith('/') or '\\' in name or any(
                    part in ('', '.', '..') for part in name.split('/')
                ) for name in names
            ):
                raise RuntimeError('Invalid raw ZIP entry names')
            if archive.testzip() is not None:
                raise RuntimeError('Generated XPI failed its CRC check')
            if json.loads(archive.read('manifest.json')) != manifest:
                raise RuntimeError('Archived manifest does not match the source')
        temporary.replace(package)
    finally:
        temporary.unlink(missing_ok=True)
    unpacked = dist / 'unpacked'
    if unpacked.exists():
        shutil.rmtree(unpacked)
    stage.rename(unpacked)
    print('Built unsigned XPI (POSIX paths, CRC and manifest verified):', package)
finally:
    if stage.exists():
        shutil.rmtree(stage)
PY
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
