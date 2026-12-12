"""Check the runtime dependency graph and optionally stage it for Pages."""
import argparse
import hashlib
import json
import pathlib
import re
import shutil
import urllib.parse

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--assemble', action='store_true', help='Copy the verified runtime to a new _site folder')
args = parser.parse_args()
root = pathlib.Path(__file__).resolve().parents[1]
html = (root / 'index.html').read_text(encoding='utf-8')
imports = json.loads(re.search(r'<script type="importmap">(.*?)</script>', html, re.S).group(1))['imports']
checked = set()
files = set()


def include(relative):
    path = (root / relative).resolve()
    assert path.is_relative_to(root) and path.is_file(), f'Missing or external resource: {relative}'
    files.add(path)
    return path


def local_path(spec):
    url = urllib.parse.urlsplit(spec)
    relative = urllib.parse.unquote(url.path)
    assert not (url.scheme or url.netloc or relative.startswith('/') or '\\' in relative), \
        f'Expected a repository-relative URL: {spec}'
    return relative


def check_module(path):
    path = include(path)
    if path in checked:
        return
    checked.add(path)
    source = path.read_text(encoding='utf-8')
    for spec in re.findall(r'(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)[\'"]([^\'"]+)[\'"]', source):
        spec = local_path(spec)
        if spec.startswith('.'):
            target = path.parent / spec
        elif spec in imports:
            target = root / local_path(imports[spec])
        else:
            prefix = next((p for p in imports if p.endswith('/') and spec.startswith(p)), None)
            assert prefix, f'Unmapped module: {spec}'
            target = root / (local_path(imports[prefix]) + spec[len(prefix):])
        check_module(target)


include('index.html')
entry = re.search(r'<script type="module" src="([^"]+)"', html)
assert entry, 'Missing module entry point'
check_module(local_path(entry.group(1)))

# These resources are loaded through URL(), fetch() or the MediaPipe loader.
for suffix in ['wasm_internal', 'wasm_nosimd_internal']:
    include(f'vendor/vision/wasm/vision_{suffix}.js')
    wasm = include(f'vendor/vision/wasm/vision_{suffix}.wasm')
    assert wasm.read_bytes()[:4] == b'\x00asm'
model = include('assets/gesture_recognizer.task')
assert hashlib.sha256(model.read_bytes()).hexdigest() == '97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482'
sky = include('assets/reference-sky.jpg').read_bytes()
assert sky.startswith(b'\xff\xd8\xff') and sky.endswith(b'\xff\xd9'), 'Invalid sky JPEG'
for license_path in ('vendor/three/LICENSE', 'vendor/vision/LICENSE', 'THIRD_PARTY_NOTICES.md'):
    include(license_path)

photos = json.loads(include('photos.json').read_text(encoding='utf-8'))
assert isinstance(photos, list) and len(photos) <= 60, 'Expected up to 60 photo slots'
for photo in photos:
    if photo is None:
        continue
    assert isinstance(photo, str) and photo.startswith('./photos/'), f'Invalid photo: {photo}'
    path = include(local_path(photo))
    assert path.is_relative_to(root / 'photos'), f'Photo escapes its directory: {photo}'

assert not (root / 'server.py').exists()
assert not (root / 'evidence').exists()
print(f'Site check passed: {len(checked)} modules, {len(files)} runtime files including sky, photos and model.')

if args.assemble:
    # Copy only validated runtime files. Never publish a whole working directory.
    site = root / '_site'
    site.mkdir()
    for path in sorted(files):
        dest = site / path.relative_to(root)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, dest)
    (site / '.nojekyll').touch()
