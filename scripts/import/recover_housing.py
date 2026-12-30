"""Reconcile missing residential footprints against original GSI XML, offline."""
from pathlib import Path
import sys
from collections import defaultdict
from xml.etree import ElementTree as ET
from extract_plateau import local, mesh, extract, Polygon
from fetch_plateau import ROOT, STORE, save
from generate.housing import read_json, frontage, orient, LineString, unary_union, STRtree
from match_buildings import compare, AREAS


def recover(key):
    base=AREAS/key
    meta=read_json(STORE/'metadata'/(key+'.json'))
    if meta['release']!=read_json(base/'current.json')['release']:
        raise ValueError('Stale matches')
    district=base/'releases'/meta['release']
    roads=read_json(district/'roads.json')
    zone=Polygon([local(*q) for q in roads['boundary']])
    axes=unary_union([LineString([local(*p) for p in r['points']]) for r in roads['roads']])
    layer=read_json(base/'housing.json')
    ids=read_json(base/'housing-gsi.json')
    solids=read_json(base/'housing-lod1.json')
    pending={o['id']:mesh(*o['location']) for o in meta['extra']
             if o['index'] is None and o['area']>=30 and o['id'] not in ids}
    if not pending:return []
    protected=[]
    for d in read_json(AREAS/'index.json'):
        if not d.get('fgd'):continue
        area=AREAS/d['directory']
        f=read_json(area/'releases'/read_json(area/'current.json')['release']/'fgd.json')
        for name in ('carriageways','sidewalks','medians','buildings'):
            protected.extend(Polygon(r,h).buffer(0) for r,*h in f[name])
    mask=STRtree(protected)
    records={b['id']:b for b in extract(set(pending.values()),True) if b['id'] in pending}
    keys=list(records)
    plans=[Polygon(records[k]['footprint'][0][0]) for k in keys]
    candidates=STRtree(plans)
    hits=defaultdict(list)
    for tile in sorted({t[:6] for t in pending.values()}):
        for path in (ROOT/'scraping/fgd_xml').glob('FG-GML-'+tile+'-BldA-*.xml'):
            for _,obj in ET.iterparse(path):
                if not obj.tag.endswith('}BldA'):continue
                seq=obj.findall('.//{*}posList')
                if len(seq)==1:
                    ll=list(map(float,seq[0].text.split()))
                    if len(ll)>=8:
                        p=Polygon([local(x,y) for y,x in zip(ll[::2],ll[1::2])])
                        if p.is_valid and zone.covers(p) and p.area>=30:
                            for i in candidates.query(p):
                                metrics=compare(p,plans[i])
                                if metrics['iou']<.98 or metrics['offset']>.05:continue
                                source=dict(fid=obj.findtext('{*}fid'),gmlId=obj.get('{http://www.opengis.net/gml/3.2}id'),
                                            file=path.name,maxDeviationM=round(metrics['offset'],6))
                                hits[keys[i]].append((source,orient(p),metrics['iou']))
                obj.clear()
    added=[]
    for uid,entries in hits.items():
        if len(entries)!=1:continue
        source,p,iou=entries[0]
        b=records[uid]
        n,height=b['storeysAboveGround'],b['measuredHeight']
        if not n or not height or height<2.6 or height/n<2.2 or not b['lod1']:continue
        if len(mask.query(p,predicate='intersects')) or any(p.intersects(a) for a in added):continue
        if not source['fid'] or any(v['fid']==source['fid'] for v in ids.values()):continue
        ring=list(p.exterior.coords)
        ids[uid]=source
        solids[uid]=dict(file=b['source'],geometry='lod1Solid',axes='local X, source elevation, local Z',
                         faces=[r for face in b['lod1'] for r in face],height=round(b['lod1Top']-b['ground'],4),
                         footprintIoU=round(iou,5))
        layer['houses'].append(dict(id=uid,index='xml-'+source['fid'],supplement=[ring],anchor=ring[0],
                             floors=int(n),height=height,usage=b['usage'],built=b['yearOfConstruction'],
                             roof=None,front=frontage(ring,axes),entry=None))
        added.append(p)
    if added:
        import json
        (base/'housing-gsi.json').write_text(json.dumps(ids,indent=2)+'\n',encoding='utf8')
        save(base/'housing-lod1.json',solids)
        save(base/'housing.json',layer)
    return added


if __name__=='__main__':
    print(dict(recovered=len(recover(sys.argv[1]))))
