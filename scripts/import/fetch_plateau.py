"""Read a pinned CityGML archive by member. Never extract unrelated files."""
import hashlib, io, json, os, re, shutil, subprocess, sys, tempfile, zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
STORE = ROOT / 'scraping/plateau'
URL = 'https://assets.cms.plateau.reearth.io/assets/19/748b09-977d-4fff-bad6-4e90a85f6b0b/01100_sapporo-shi_city_2020_citygml_6_op.zip'
SIZE = 2656260139
TAG = '"045c19dd4213b3ba7f81b9b1d2bcb943"'
SOURCE = 'https://www.geospatial.jp/ckan/dataset/plateau-01100-sapporo-shi-2020'


def save(path, obj):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False)+'\n', encoding='utf8')
    tmp.replace(path)


class RemoteZip(io.RawIOBase):
    cursor = 0

    def seekable(self):
        return True

    def tell(self):
        return self.cursor

    def seek(self, offset, whence=0):
        self.cursor = [0, self.cursor, SIZE][whence]+offset
        return self.cursor

    def read(self, n=-1):
        start = self.cursor
        end = SIZE if n < 0 else min(start+n, SIZE)
        if start >= end:
            return b''
        file = STORE / 'raw' / f'{start}-{end}.bin'
        if not file.exists() or file.stat().st_size != end-start:
            tmp = file.with_suffix('.part')
            status = subprocess.check_output(['curl.exe' if os.name=='nt' else 'curl',
                '-fsSL','--retry','2','--max-time','120','--max-filesize',str(end-start),
                '-H','If-Match: '+TAG,'-r',f'{start}-{end-1}','-o',str(tmp),'-w','%{http_code}',URL])
            if status != b'206' or tmp.stat().st_size != end-start:
                raise IOError('Expected an exact partial response')
            tmp.replace(file)
        self.cursor = end
        return file.read_bytes()


def acquire(meshes, offline=False):
    for d in ('raw','extracted','cache','metadata'):
        (STORE / d).mkdir(parents=True,exist_ok=True)
    path = STORE/'manifest.json'
    state = json.loads(path.read_text('utf8')) if path.exists() else dict(
        url=URL, source=SOURCE, license='CC BY 4.0', city='札幌市', year=2020,
        archiveBytes=SIZE, etag=TAG, sheets={})
    if state['etag'] != TAG:
        raise ValueError('Different dataset in cache')
    archive = None
    for mesh in sorted(set(meshes)):
        if not re.fullmatch(r'\d{8}',mesh):
            raise ValueError(mesh)
        name = mesh+'_bldg_6697_op.gml'
        dest = STORE/'extracted'/name
        if not dest.exists():
            local = Path(os.environ.get('CITYGML') or tempfile.gettempdir())/name
            tmp = dest.with_suffix('.part')
            if local.exists():
                shutil.copyfile(local,tmp)
                origin = 'local'
            elif offline:
                raise FileNotFoundError(dest)
            else:
                if archive is None:
                    archive = zipfile.ZipFile(RemoteZip())
                [member] = [m for m in archive.infolist() if m.filename.endswith('/'+name)]
                if shutil.disk_usage(STORE).free < member.file_size*4:
                    raise OSError('Insufficient space')
                with archive.open(member) as src, tmp.open('wb') as dst:
                    shutil.copyfileobj(src,dst,2**22)
                origin = member.filename
            tmp.replace(dest)
        else:
            origin = 'existing'
        with dest.open('rb') as f:
            sha = hashlib.file_digest(f,'sha256').hexdigest()
        if mesh in state['sheets'] and state['sheets'][mesh]['sha256'] != sha:
            raise ValueError('Changed local file '+name)
        state['sheets'].setdefault(mesh,dict(file=name,origin=origin,sha256=sha,
            bytes=dest.stat().st_size, imported=datetime.now(timezone.utc).isoformat()))
        save(path,state)
        yield dest,sha


if __name__ == '__main__':
    files = list(acquire(sys.argv[1:]))
    print(len(files),sum(f.stat().st_size for f,_ in files))
