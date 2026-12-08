"""Validate relative module imports and bundled binary assets before publishing."""
import hashlib
import json
import pathlib
import re
import urllib.parse

root = pathlib.Path(__file__).resolve().parents[1]
html = (root / 'index.html').read_text(encoding='utf-8')
imports = json.loads(re.search(r'<script type="importmap">(.*?)</script>', html, re.S).group(1))['imports']
checked = set()

def check_module(path):
    path = path.resolve()
    assert path.is_relative_to(root), f'Module escapes site: {path}'
    assert path.is_file(), f'Missing module: {path}'
    if path in checked:
        return
    checked.add(path)
    source = path.read_text(encoding='utf-8')
    for spec in re.findall(r'(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)[\'"]([^\'"]+)[\'"]', source):
        spec = urllib.parse.urlsplit(spec).path
        if spec.startswith('.'):
            target = path.parent / spec
        elif spec in imports:
            target = root / imports[spec]
        else:
            prefix = next((p for p in imports if p.endswith('/') and spec.startswith(p)), None)
            assert prefix, f'Unmapped module: {spec}'
            target = root / (imports[prefix] + spec[len(prefix):])
        check_module(target)

check_module(root / 'main.js')
check_module(root / 'gestures.js')
for suffix in ['wasm_internal', 'wasm_nosimd_internal']:
    assert (root / f'vendor/vision/wasm/vision_{suffix}.js').is_file()
    assert (root / f'vendor/vision/wasm/vision_{suffix}.wasm').read_bytes()[:4] == b'\x00asm'
model = root / 'assets/gesture_recognizer.task'
assert hashlib.sha256(model.read_bytes()).hexdigest() == '97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482'
assert (root / 'vendor/three/LICENSE').is_file()
assert (root / 'vendor/vision/LICENSE').is_file()
assert not (root / 'server.py').exists()
assert not (root / 'evidence').exists()
print(f'Site check passed: {len(checked)} JavaScript modules; WASM, official model hash and licenses verified.')
