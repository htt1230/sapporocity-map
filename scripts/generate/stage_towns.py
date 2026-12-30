"""Stage a contiguous selection of official towns, reusing the recorded street IDs."""
from pathlib import Path
import sys
import shapely as sh
from shapely.geometry import Polygon,LineString
from stage_faces import stage,prior_coverage,active
from takuhoku import read,write,transform

def subset(parent,code,name,keys):
    import re
    if code==parent or not all(re.fullmatch(r'[a-z0-9-]+',v) for v in (parent,code)):
        raise ValueError('Use distinct district identifiers')
    if not keys or len(set(keys))!=len(keys):raise ValueError('Expected unique town codes')
    root=Path('survey/derived')
    staged=root/'face-candidates'
    base=read(staged/parent/'roads.json')
    if not base.get('roadsOnly') or not set(keys)<set(base['towns']):raise ValueError('Expected subset of road-only candidate')
    towns=read(root/parent/'towns.json')
    selected={k:towns[k] for k in keys}
    pg=sh.union_all([Polygon(r) for r in selected.values()])
    if pg.geom_type!='Polygon' or pg.interiors:raise ValueError('Select contiguous towns')
    zone=Polygon(transform(list(pg.exterior.coords),'local'))
    live=Path('data/areas')
    used=set()
    for item in read(live/'index.json'):
        if item['id']==code or not item.get('fgd'):continue
        previous=read(active(live/item['directory'])/'roads.json')
        if set(keys).intersection(previous.get('towns',[])):raise ValueError('Town already registered')
        used.update(r['id'] for r in previous['roads'])
    parentBoundary=base["boundary"]
    roads=[]
    for r,line in zip(base['roads'],transform([r['points'] for r in base['roads']],'local')):
        path=LineString(line)
        if r['id'] in used:continue
        if path.distance(zone)<=r['edgeWidth']/2 and (zone.intersection(path).length>.05 or
            path.interpolate(.5,normalized=True).distance(zone)<=r['edgeWidth']/2):
            roads.append(r)
    ends={tuple(r['points'][i]) for r in roads for i in (0,-1)}
    base.update(code=code,name=name,towns=keys,boundary=list(pg.exterior.coords),roads=roads,
                openings=[o for o in base['openings'] if tuple(o['node']) in ends])
    base['source']['parent']=parent
    cache=root/code
    cache.mkdir(exist_ok=True)
    write(cache/'towns.json',selected)
    write(cache/'survey-boundary.json',parentBoundary)
    f=read(staged/parent/'fgd.json')
    raw=f['raw']
    # Keep source IDs aligned with untrimmed survey paths in this window.
    data=dict(buildings=[],buildingInfo=[],height=f['height'],raw={},sourceIds={})
    frame=Polygon(transform(parentBoundary,"local")).buffer(32).envelope
    for k in ['walk','edge','median']:
        ids=[i for i,p in enumerate(raw[k]) if frame.intersects(LineString(p))]
        data[k]=data['raw'][k]=[raw[k][i] for i in ids]
        data['sourceIds'][k]=[f['sourceIds'][k][i] for i in ids]
    print('roads',len(roads),flush=True)
    stage(base,dict(regulations=[],signs=[],unresolved=[]),data,staged/code,previous=prior_coverage(code))

if __name__=='__main__':subset(*sys.argv[1:4],sys.argv[4:])
