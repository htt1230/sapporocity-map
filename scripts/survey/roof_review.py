"""Check existing GSI roof swatches street by street. No imagery downloads."""
import argparse, json, math, os, sys
from pathlib import Path
from statistics import median
from hashlib import sha256
from functools import lru_cache
from shapely.geometry import Point, Polygon
from PIL import Image
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'import'))
from fetch_plateau import ROOT,save
from extract_plateau import OX,OY,C,R
from generate.housing import read_json

def rgb(c):
    return list(bytes.fromhex(c[1:]))
def med(rows):
    return [round(median(c)) for c in zip(*rows)]

@lru_cache(maxsize=12)
def load(name):
    path=folder/(name+'.jpg')
    with Image.open(path) as im:
        assert im.size==(256,256)
        return im.convert('RGB'),sha256(path.read_bytes()).hexdigest()

def inspect(row,previous):
    points=row['outline']
    # Same z18 transform as the original sampler, now checking all interior
    # pixels, not deriving the footprint or classifying anything on the facade.
    shape=Polygon([(OX+(x*C-z*R)/.4357,OY+(x*R+z*C)/.4357) for x,z in points])
    inside=shape.buffer(-1.25/.4357)
    if inside.is_empty:return dict(use=False,reason='no-core')
    x,y,u,v=map(math.floor,inside.bounds)
    tiles={f'{a}-{b}':load(f'{a}-{b}')[1] for a in range(x//256,u//256+1) for b in range(y//256,v//256+1)}
    sample=row['roofSample']
    token=sha256(json.dumps([2,tiles,points,sample],sort_keys=True).encode()).hexdigest()
    if previous and previous.get('token')==token:return previous
    obs=dict(token=token,tiles=list(tiles),anchor=points[0],sample=sample,use=False)
    cx,cz=inside.centroid.coords[0]
    sections=[[] for _ in range(4)]
    for j in range(y,v+1):
        for i in range(x,u+1):
            if not inside.contains(Point(i+.5,j+.5)):continue
            tile=load(f'{i//256}-{j//256}')[0]
            sections[int(i+.5>cx)+2*int(j+.5>cz)].append(tile.getpixel((i%256,j%256)))
    pixels=sum(sections,[])
    obs['pixels']=len(pixels)
    if len(pixels)<48 or min(map(len,sections))<5:return dict(obs,reason='insufficient-pixels')
    if not sample:return dict(obs,reason='no-prior-sample')
    middle=med(pixels)
    delta=math.dist(rgb(sample),middle)
    spread=max(math.dist(med(s),middle) for s in sections)
    support=sum(math.dist(p,middle)<38 for p in pixels)/len(pixels)
    obs.update(median='#%02x%02x%02x'%tuple(middle),difference=round(delta,1),spread=round(spread,1),support=round(support,3))
    if delta>14:return dict(obs,reason='sample-disagreement')
    if spread>42 or support<.70:return dict(obs,reason='mixed-tones')
    if min(middle)>239 or max(middle)<50:return dict(obs,reason='exposure')
    return dict(obs,use=True,reason='aerial-colour-only')

def run():
    plan=read_json(area/'housing-resume.json')
    progress=read_json(area/'housing-progress.json')['entries']
    db=read_json(file) if file.exists() else dict(source='国土地理院 全国最新写真（シームレス）を加工',zoom=18,captureDate=None,tiles={},buildings={})
    items=db['buildings']
    n=used=0
    for street,group in sorted(plan['streetQueue'].items()):
        if args.street and args.street!=street:continue
        for entry in group:
            no=entry['no']
            b=plan['buildings'][no]
            uid=b['id']
            if b['individual'] or b['verified']:continue
            data=inspect(progress[uid],items.get(uid))
            for k in data.get('tiles',[]):db['tiles'][k]=load(k)[1]
            items[uid]=dict(data,street=street,no=no)
            n+=1
            used+=int(data['use'])
        save(file,db)
    if args.street and args.street not in plan['streetQueue']:raise ValueError('Unknown street')
    print(dict(checked=n,accepted=used,held=n-used))

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('--street')
    p.add_argument('--cache',type=Path,default=Path(os.environ.get('TEMP','/tmp'))/'takuhoku-ortho')
    args=p.parse_args()
    folder=args.cache
    area=ROOT/'data/areas/takuhoku-7-2'
    file=area/'housing-roofs.json'
    run()
