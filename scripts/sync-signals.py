"""Pin a reviewed signal.github.io commit. No network access or survey media."""
from pathlib import Path
import argparse
import io
import json
import os
import re
import subprocess
import tarfile

root = Path(__file__).resolve().parents[1]
dest = root / 'vendor/signal'
parser = argparse.ArgumentParser()
parser.add_argument('revision', help='reviewed commit or local Git ref')
parser.add_argument('--repo', type=Path, default=root.parent/'signal.github.io')
args = parser.parse_args()


def git(*cmd):
    return subprocess.check_output(['git', '-C', str(args.repo), *cmd])


sha = git('rev-parse', '--verify', '--end-of-options', args.revision+'^{commit}').decode().strip()
files = [
    'package.json', 'src/runtime/index.js', 'src/runtime/response.js', 'src/runtime/sapporo.js',
    'src/catalog/index.js', 'src/components/geometry.js', 'src/generators/head.js',
    'src/generators/suspended.js', 'src/materials/optics.js', 'src/materials/units.js',
    'vendor/three/LICENSE', 'vendor/three/addons/utils/BufferGeometryUtils.js',
    'vendor/three/addons/exporters/GLTFExporter.js',
    'data/catalog.json', 'data/sources.json', 'survey/measurements/models.json',
]
files += [name for name in git('ls-tree','--name-only',sha).decode().splitlines()
          if re.fullmatch(r'(LICENSE|NOTICE|COPYING)(\.\w+)?',name,re.I)]


def archive(paths):
    data = git('archive','--format=tar',sha,'--',*paths)
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        return {p:tar.extractfile(p).read() for p in paths}


bundle = archive(files)
version = json.loads(bundle.pop('package.json'))['dependencies']['three']
revision = subprocess.check_output(['node','--input-type=module','-e',
    "import {REVISION} from './three.module.min.js';console.log(REVISION)"],cwd=root).decode().strip()
if version != f'0.{revision}.0':
    raise ValueError(f'Three revision mismatch: {version} and r{revision}')

rows = json.loads(bundle['data/catalog.json'])
ids = [r['id'] for r in rows if r['available']]
if len(set(r['id'] for r in rows)) != len(rows) or not all(re.fullmatch('[A-Za-z0-9_-]+',i) for i in ids):
    raise ValueError('Invalid or duplicate model ID')
if set(ids) - json.loads(bundle['survey/measurements/models.json']).keys():
    raise ValueError('Missing model dimensions')
bundle.update(archive(['data/optics/'+i+'.json' for i in ids]))
# listModels and matches only need catalog metadata. Keep credits and source links.
fields = 'id code detailCode maker originalMaker kind product family group type light directions available status confidence flags optical location date year source'.split()
bundle['data/catalog.json'] = json.dumps([{k:r[k] for k in fields if k in r} for r in rows],
    ensure_ascii=False,separators=(',',':')).encode()
for name in bundle:
    if not name.endswith('.js'):
        continue
    def relative(target):
        path = Path(os.path.relpath(target,(dest/name).parent)).as_posix()
        return path if path.startswith('.') else './'+path
    js = bundle[name].decode()
    js = js.replace("'three'",repr(relative(root/'three.module.min.js')))
    js = js.replace("'three/addons/","'"+relative(dest/'vendor/three/addons')+'/')
    bundle[name] = js.encode()
meta = dict(source='https://github.com/htt1230/signal.github.io',commit=sha,three=version,
            records=len(rows),available=len(ids),files=sorted(bundle))
lock = dest/'version.json'
previous = json.loads(lock.read_bytes()) if lock.exists() else {}
for name,data in bundle.items():
    file = dest/name
    file.parent.mkdir(parents=True,exist_ok=True)
    if not file.exists() or file.read_bytes()!=data:
        file.write_bytes(data)
for name in set(previous.get('files',[]))-bundle.keys():
    if re.fullmatch(r'data/optics/[A-Za-z0-9_-]+\.json',name):
        (dest/name).unlink(missing_ok=True)
lock.write_text(json.dumps(meta,indent=2)+'\n',encoding='utf8')
print(sha,version,len(rows),len(ids))
