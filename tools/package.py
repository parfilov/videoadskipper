"""Build the same installable ZIP locally and in GitHub Actions."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
EXT = ROOT / 'extension'
DIST = ROOT / 'dist'
ARCHIVE = DIST / 'video-ad-skipper.zip'


def build(tag=None):
    manifest = json.loads((EXT / 'manifest.json').read_text(encoding='utf-8'))
    version = 'v' + manifest['version']
    if tag is not None and tag != version:
        raise SystemExit(f'Tag {tag!r} does not match manifest {version!r}')

    # Only ship runtime files. Keep manifest.json directly at the ZIP root.
    files = {'manifest.json', 'popup.js', 'popup.css', manifest['action']['default_popup'],
             manifest['background']['service_worker'], *manifest['icons'].values()}
    files.update(path.relative_to(EXT).as_posix() for path in EXT.glob('_locales/*/messages.json'))
    for script in manifest['content_scripts']:
        files.update(script['js'])
        files.update(script.get('css', []))

    paths = {}
    for name in sorted(files):
        path = EXT / name
        if not path.is_file() or path.resolve() != path or path.relative_to(EXT).as_posix() != name:
            raise SystemExit(f'Missing or unsafe extension file: {name!r}')
        paths[name] = path
    paths['LICENSE'] = ROOT / 'LICENSE'

    DIST.mkdir(exist_ok=True)
    with ZipFile(ARCHIVE, 'w') as archive:
        for name, path in paths.items():
            entry = ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED)
    with ZipFile(ARCHIVE) as archive:
        if archive.testzip() or archive.namelist() != list(paths):
            raise SystemExit('ZIP verification failed')

    digest = hashlib.sha256(ARCHIVE.read_bytes()).hexdigest()
    ARCHIVE.with_suffix('.zip.sha256').write_text(f'{digest}  {ARCHIVE.name}\n', encoding='ascii')
    print(f'{version}  {ARCHIVE.name}  {len(paths)} files  SHA-256 {digest}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tag', help='Require an exact match with v<manifest version>')
    build(parser.parse_args().tag)
