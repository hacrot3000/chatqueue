import json, pathlib, shutil, sys, tempfile, zipfile
root = pathlib.Path(__file__).resolve().parent.parent
target = sys.argv[1] if len(sys.argv) == 2 else ''
if target not in ('firefox', 'chrome'):
    raise SystemExit('Usage: python3 tools/build-extension.py firefox|chrome')
dist = root / 'dist'
dist.mkdir(exist_ok=True)
manifest = json.loads((root / 'manifest.json').read_text(encoding='utf-8'))
files = ['manifest.json', 'background.js', 'content.js', 'content.css', 'i18n.js', 'queue-settings.js']
dirs = ['_locales', 'icons', 'export', 'popup']
if target == 'chrome':
    manifest.pop('browser_specific_settings', None)
    manifest.get('action', {}).pop('default_area', None)
    manifest['background'] = {'service_worker': 'background-worker.js'}
    manifest['minimum_chrome_version'] = '116'
    manifest['incognito'] = 'not_allowed'
    manifest['permissions'].append('offscreen')
    manifest['description'] = 'Queue, repeat, schedule and auto-continue ChatGPT prompts. Auto Stop, saved prompts, Markdown and ZIP export.'
    assert len(manifest['description']) <= 132
    files += ['background-worker.js', 'chrome-download.js', 'offscreen.html', 'offscreen.js']
stage = pathlib.Path(tempfile.mkdtemp(prefix='cqs-stage-', dir=dist))
try:
    for name in files:
        shutil.copy2(root / name, stage / name)
    for name in dirs:
        shutil.copytree(root / name, stage / name, ignore=shutil.ignore_patterns('.DS_Store', '*.xpi', '*.zip', '__pycache__'))
    if target == 'chrome':
        (stage / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
        for locale in (stage / '_locales').glob('*/messages.json'):
            messages = json.loads(locale.read_text(encoding='utf-8'))
            messages['extensionDescription']['message'] = manifest['description']
            locale.write_text(json.dumps(messages, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    for cs in manifest.get('content_scripts', []):
        for name in cs.get('js', []) + cs.get('css', []):
            if not (stage / name).is_file():
                raise RuntimeError('Missing manifest resource: ' + name)
    for name in manifest.get('background', {}).get('scripts', []):
        if not (stage / name).is_file():
            raise RuntimeError('Missing background resource: ' + name)
    for name in [manifest.get('background', {}).get('service_worker'), manifest.get('action', {}).get('default_popup'), *manifest.get('icons', {}).values()]:
        if name and not (stage / name).is_file():
            raise RuntimeError('Missing manifest resource: ' + name)
    suffix = '-local.xpi' if target == 'firefox' else '-chrome.zip'
    package = dist / ('chatgpt-queue-sender-' + manifest['version'] + suffix)
    # Upstream 4f5f9255: validate the raw ZIP names, CRC and manifest before
    # replacing the last known good XPI. Use an exclusive temporary file.
    with tempfile.NamedTemporaryFile(prefix='cqs-package-', suffix='.tmp', dir=dist, delete=False) as tmp:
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
                raise RuntimeError('Generated archive failed its CRC check')
            if json.loads(archive.read('manifest.json')) != manifest:
                raise RuntimeError('Archived manifest does not match the build manifest')
        temporary.replace(package)
    finally:
        temporary.unlink(missing_ok=True)
    unpacked = dist / ('unpacked' if target == 'firefox' else 'chrome-unpacked')
    if unpacked.exists():
        shutil.rmtree(unpacked)
    stage.rename(unpacked)
    print('Built ' + target + ' (POSIX paths, CRC and manifest verified):', package)
    print('Unpacked:', unpacked)
finally:
    if stage.exists():
        shutil.rmtree(stage)
