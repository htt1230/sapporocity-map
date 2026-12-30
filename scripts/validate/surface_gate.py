"""Fail closed. Run against immutable staging files before changing current.json."""
from collections import Counter
import json,os,hashlib
from pathlib import Path
import subprocess
import sys

import shapely as sh
from shapely.geometry import Polygon


def buried_edges(fgd):
    """Independently test the raw lot boundary against the actual classified surface."""
    from shapely.geometry import LineString
    lines=fgd.get('raw',{}).get('edge') or fgd['edge']
    if not lines:raise ValueError('Missing road perimeter')
    road=sh.union_all([Polygon(r[0],r[1:]) for r in fgd['carriageways']])
    inside=road.buffer(-.05)
    traces=sh.line_merge(sh.union_all([LineString(p) for p in lines]).intersection(inside))
    return [dict(metres=round(l.length,4),point=list(l.interpolate(.5,normalized=True).coords[0]))
            for l in sorted(sh.get_parts(traces),key=lambda g:-g.length) if l.length>0]


def check(folder):
    def read(name):
        return json.loads((folder/(name+'.json')).read_text(encoding='utf8'))
    fgd,roads,traffic=map(read,['fgd','roads','traffic'])
    errors=Counter()
    if fgd.get('surfaceVersion')!=1 or not fgd.get('carriageways'):
        raise ValueError('FGD surface version or carriageways missing')
    if not set(['walk','edge','sidewalks','medians','curbEdges','medianEdges','unresolved','sourceIds'])<=fgd.keys():
        raise ValueError('FGD face pipeline incomplete')
    polygons=[]
    for name,tag in [('carriageways',None),('sidewalks','curbEdges'),('medians','medianEdges')]:
        if tag and len(fgd[name])!=len(fgd[tag]):errors['tag-count']+=1
        for i,rings in enumerate(fgd[name]):
            if any(len(r)<4 or r[0]!=r[-1] for r in rings):errors['open']+=1
            if tag and [len(r)-1 for r in rings]!=[len(row) for row in fgd[tag][i]]:errors['tag-size']+=1
            poly=Polygon(rings[0],rings[1:])
            if not poly.is_valid or not poly.area:errors['invalid']+=1
            polygons.append(poly)
    if not errors and sum(p.area for p in polygons)-sh.union_all(polygons).area>1e-5:
        errors['face-overlap']+=1
    if fgd['walk'] and not fgd['sidewalks']:errors['absent-walks']+=1
    if not errors:
        hidden=buried_edges(fgd)
        if hidden:
            errors['buried-road-edge']=len(hidden)
            print(json.dumps(dict(metres=round(sum(o['metres'] for o in hidden),2),longest=hidden[:3])))
    for r in traffic['regulations']:
        if r['type']!='stop':continue
        signs=[s for s in traffic['signs'] if s.get('sourceId')==r.get('sourceId') and s['roadId']==r['roadId'] and s['modelId']=='stop']
        if len(signs)!=int(bool(r.get('direction'))):errors['stop-direction']+=1
    if len(roads['roads'])!=len({r['id'] for r in roads['roads']}):errors['duplicate-road']+=1
    pending={k:len(v) for k,v in fgd['unresolved'].items() if v}
    print(json.dumps(dict(district=roads['code'],polygons=len(polygons),errors=errors,unresolved=pending)),flush=True)
    if errors:raise ValueError('Invalid road faces')
    coverage=sh.union_all(polygons)
    if fgd.get('railway'):
        sys.path.insert(0,'scripts/generate')
        from railway_checks import validate
        validate(roads['code'],fgd['railway'],coverage,fgd.get('retainedCaps',[]))
    return pending,coverage


def fingerprint(folders):
    keys=['fgd.json','roads.json','traffic.json']
    return {p.name:{k:hashlib.sha256((p/k).read_bytes()).hexdigest() for k in keys} for p in folders}


def check_town_ownership(folders):
    """Do not allow an older combined candidate to reclaim a published phase."""
    root=Path('data/areas')
    staged={p.name:p for p in folders}
    active={}
    for item in json.loads((root/'index.json').read_text(encoding='utf8')):
        name=item['directory']
        if not item.get('fgd') or name in staged:continue
        current=root/name/'current.json'
        active[name]=current.parent/'releases'/json.loads(current.read_text(encoding='utf8'))['release']
    owners={}
    for name,p in {**active,**staged}.items():
        r=json.loads((p/'roads.json').read_text(encoding='utf8'))
        for town in r.get('towns',[r['code']]):
            if town in owners:raise ValueError(f"Duplicate town {town}: {owners[town]}, {name}")
            owners[town]=name
    return len(owners)


def gate(folders):
    certificate=Path('survey/derived/face-candidates/verified.json')
    if certificate.exists():certificate.write_text('{}',encoding='utf8')
    check_town_ownership(folders)
    start=fingerprint(folders)
    if len(start)!=len(folders):raise ValueError('Duplicate folder')

    pending=[]
    owner=None
    for folder in folders:
        unknown,coverage=check(folder)
        pending.append(unknown)
        if owner is not None:
            overlap=owner.intersection(coverage)
            if overlap.area>1e-5:
                raise SystemExit(f'Duplicate surface in {folder.name}: {overlap.area:.6f} m² at {overlap.representative_point()}')
        owner=coverage if owner is None else owner.union(coverage)
    env=os.environ.copy()
    for folder in folders:
        if json.loads((folder/'roads.json').read_text(encoding='utf8'))['code']=='01102160702':env['SURFACE_PRIMARY']=str(folder)
    for name in ('fgd-topology','road-surfaces'):
        subprocess.run(['node',f'scripts/validate/{name}.mjs'],check=True,env=env)
    subprocess.run([sys.executable,'scripts/validate/fresh-faces.py'],check=True)
    result=subprocess.run(['node','scripts/validate/surface-browser.mjs',*map(str,folders)])
    if result.returncode:raise SystemExit('Browser validation failed. Previous release retained.')
    if any(pending):raise SystemExit('Unresolved FGD traces require review; previous release retained')
    out=Path('survey/derived/face-candidates')
    if 'SURFACE_PRIMARY' in env:
        reports=out/'reports'
        reports.mkdir(exist_ok=True)
        env.update(VALIDATION_AREA_DIR=env['SURFACE_PRIMARY'],VALIDATION_REPORT_DIR=str(reports))
        for task in ('district','pavement','walk-surface'):
            subprocess.run(['node',f'scripts/validate/{task}.mjs'],env=env,check=True)
        subprocess.run([sys.executable,'scripts/validate/check_connections.py'],env=env,check=True)
        sys.path.insert(0,'scripts/generate')
        from verify_fgd import verify
        from takuhoku import transform
        results=reports/'fgd.json'
        verify(Path(env['SURFACE_PRIMARY']),transform,update=False,report_path=results)
        if json.loads(results.read_text(encoding='utf8')):raise SystemExit('Final surface comparison failed')
    tasks=['editor-surfaces','full-scene']
    if 'takuhoku-7-8' in start:tasks[:0]=['expansion-data','expansion-editor','expansion','expansion-index']
    for task in tasks:
        subprocess.run(['node',f'scripts/validate/{task}.mjs',*map(str,folders)],env=env,check=True)
    if start!=fingerprint(folders):raise ValueError('Candidate changed during validation')
    (out/'verified.json').write_text(json.dumps(start,indent=2),encoding='utf8')



if __name__=='__main__':
    if len(sys.argv)<2:raise SystemExit('Specify staged district folders')
    gate(list(map(Path,sys.argv[1:])))
