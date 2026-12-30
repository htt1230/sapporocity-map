"""Match published BldA footprints jointly across district borders."""
import argparse, math
from collections import Counter
from extract_plateau import extract, mesh, geo, local, Polygon
from pathlib import Path
from fetch_plateau import ROOT, STORE, save
from generate.housing import read_json
from shapely import STRtree

AREAS=ROOT/'data/areas'


def heading(p):
    a,b=list(p.minimum_rotated_rectangle.exterior.coords)[:2]
    return math.degrees(math.atan2(b[1]-a[1],b[0]-a[0]))%90


def compare(a,b):
    overlap=a.intersection(b).area
    iou=overlap/(a.area+b.area-overlap)
    distance=a.centroid.distance(b.centroid)
    ratio=min(a.area,b.area)/max(a.area,b.area)
    angle=abs((heading(a)-heading(b)+45)%90-45)
    offset=a.hausdorff_distance(b)
    return dict(iou=iou,distance=distance,ratio=ratio,angle=angle,offset=offset)


def match(offline=True,only=None,staging=None):
    staging=staging or {}
    districts={}
    footprints,owners,roads=[],[],[]
    sheets=set()
    registry=read_json(AREAS/'index.json')
    for key,path in staging.items():
        if not any(d['directory']==key for d in registry):
            registry.append(dict(directory=key,fgd=True))
    exclude={i for d in registry for i in d.get('railReplaces',[])}
    for d in registry:
        if not d.get('fgd'): continue
        key=d['directory']
        area=AREAS/key
        if key in staging:
            path=staging[key]
            release='staged'
        else:
            release=read_json(area/'current.json')['release']
            path=area/'releases'/release
        f=read_json(path/'fgd.json')
        exclude.update(f.get('railway',{}).get('replaces',[]))
        ring=read_json(path/'roads.json')['boundary']
        boundary=Polygon([local(*p) for p in ring]).buffer(0)
        for layer in ('sidewalks','carriageways','medians'):
            roads.extend(Polygon(r,h).buffer(0) for r,*h in f.get(layer,[]))
        houses={}
        supplemental=[]
        if (area/'housing.json').exists():
            ids=read_json(area/'housing-gsi.json')
            profiles=read_json(area/'housing.json')['houses']
            houses={h['index']:(h['id'],ids[h['id']]['fid']) for h in profiles}
            supplemental=[(h['index'],h['supplement']) for h in profiles if h.get('supplement')]
        districts[key]=dict(boundary=boundary,release=release,rows=[],models={},houses=houses)
        for i,(r,*h) in [*enumerate(f['buildings']),*supplemental]:
            fid=f['buildingInfo'][i]['fid'] if 'buildingInfo' in f and isinstance(i,int) else houses.get(i,(None,None))[1]
            owners.append((key,i,fid))
            footprints.append(Polygon(r,h).buffer(0))
            sheets.update(mesh(*geo(*p)) for p in r)
        x,y,X,Y=boundary.bounds
        for u in range(int(x)-1,int(X)+301,300):
            for v in range(int(y)-1,int(Y)+301,300):
                sheets.add(mesh(*geo(min(u,X),min(v,Y))))
    tree=STRtree(footprints)
    asphalt=STRtree(roads)
    items,shapes,within={}, {}, {}
    links=[[] for _ in owners]
    reverse={}
    for b in extract(sheets,offline):
        if not b['footprint']: continue
        r,*holes=b['footprint'][0]
        p=Polygon(r,holes).buffer(0)
        if p.area<.1: continue
        key=next((k for k,d in districts.items() if d['boundary'].covers(p.centroid)),None)
        candidates=tree.query(p,predicate='intersects')
        if not key and not len(candidates): continue
        uid=b['id']
        if uid in items: continue
        items[uid],shapes[uid],within[uid]=b,p,key
        reverse[uid]=[]
        for i in candidates:
            if footprints[i].area<.1: continue
            m=compare(footprints[i],p)
            if m['iou']<.001: continue
            links[i].append((m['iou'],uid,m))
            reverse[uid].append((m['iou'],int(i)))
    used=set()
    for j,(key,i,fid) in enumerate(owners):
        d=districts[key]
        row=dict(fid=fid,index=i,status='FGDのみ存在')
        d['rows'].append(row)
        if not links[j]: continue
        score,uid,m=max(links[j])
        b=items[uid]
        p=shapes[uid]
        row.update(id=uid,**{k:round(v,4) for k,v in m.items()})
        unique=max(reverse[uid])[1]==j and sum(s>.15 for s,*_ in links[j])==1 and sum(s>.15 for s,_ in reverse[uid])==1
        old=d['houses'].get(i)
        if score<.15: status='不一致'
        elif not unique or (old and old[0]!=uid): status='要確認'
        elif score<.85 or m['distance']>.9 or m['ratio']<.88 or m['angle']>8 or m['offset']>1.8: status='一部一致'
        else: status='一致'
        row['status']=status
        if status!='一致' or fid in exclude or old or not fid or d['houses']: continue
        height=round(b['lod1Top']-b['ground'],3) if b['lod1'] else b['measuredHeight']
        if not height or not 1.5<=height<=150:
            row['status']='要確認'
            continue
        if uid in used: raise ValueError(uid)
        used.add(uid)
        model=dict(id=uid,height=height,source='lod1' if b['lod1'] else 'measuredHeight',
                   floors=b['storeysAboveGround'],measuredHeight=b['measuredHeight'])
        # The newer FGD envelope wins whenever a change or intrusion is plausible.
        rings=b['footprint'][0]
        if (len(b['footprint'])==1 and Polygon(rings[0],rings[1:]).is_valid
            and m['offset']<=.55 and not len(asphalt.query(p,predicate='intersects'))
            and all(n==j for n in tree.query(p,predicate='intersects'))):
            model['rings']=b['footprint'][0]
        d['models'][fid]=model
    for uid,key in within.items():
        if key and not reverse[uid]:
            districts[key]['rows'].append(dict(id=uid,status='PLATEAUのみ存在'))
    # Test candidate-vs-candidate intersections as well as the original neighbours.
    final=[]
    for n,(key,i,fid) in enumerate(owners):
        r=districts[key]['models'].get(fid,{})
        final.append(shapes[r['id']] if 'rings' in r else footprints[n])
    test=STRtree(final)
    for n,p in enumerate(final):
        for j in test.query(p,predicate='intersects'):
            if j<=n or p.intersection(final[j]).area<=.0001: continue
            for k in (n,j):
                a,_,fid=owners[k]
                districts[a]['models'].get(fid,{}).pop('rings',None)
    summary={}
    if only and only not in districts: raise ValueError(only)
    for key,d in districts.items():
        if (only and key!=only) or (staging and key not in staging): continue
        rows=d['rows']
        models=d['models']
        homes={v[0] for v in d['houses'].values()}
        residential={uid for uid,b in items.items() if within[uid]==key and b['usage'] in ('411','412')}
        stats=dict(Counter(r['status'] for r in rows))
        stats.update(applied=len(models),solids=sum('rings' in m for m in models.values()),
                     residential=len(residential),listed=len(homes),common=len(homes&residential))
        summary[key]=stats
        suffix='-staged' if staging else ''
        extra=[]
        if homes:
            for uid in sorted(residential-homes):
                b=items[uid]
                row=next((r for r in rows if r.get('id')==uid),{})
                extra.append(dict(id=uid,index=row.get('index'),location=b['geo'],area=round(b['area'],2),
                                  floors=b['storeysAboveGround'],measuredHeight=b['measuredHeight'],
                                  match=row.get('status'),status='要確認'))
        save(STORE/'metadata'/(key+suffix+'.json'),dict(release=d['release'],stats=stats,rows=rows,
             extra=extra,missing=sorted(homes-residential)))
        if staging:
            path=staging[key]/'fgd.json'
            f=read_json(path)
            if f.get('buildingInfo'):
                for info in f['buildingInfo']:
                    if info['heightSource']=='assumed':
                        info.pop('plateau',None)
                        if info['fid'] in models:
                            info['plateau']=models[info['fid']]
                f['plateauStats']=stats
                save(path,f)
        elif not homes:
            save(AREAS/key/'plateau.json',dict(release=d['release'],year=2020,models=models,stats=stats))
    if not staging and not only:
        save(STORE/'metadata'/'summary.json',summary)
    print(summary)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--fetch',action='store_true')
    parser.add_argument('--area')
    parser.add_argument('--stage',type=Path,nargs='+')
    args=parser.parse_args()
    folders={}
    for folder in args.stage or []:
        folder=folder.resolve()
        if not folder.is_relative_to((ROOT/'survey/derived').resolve()):
            raise ValueError('Only stage under survey/derived')
        code=read_json(folder/'roads.json')['code']
        key=next((r['directory'] for r in read_json(AREAS/'index.json') if r['id']==code),folder.name)
        if key in folders: raise ValueError('Duplicate district')
        folders[key]=folder
    match(not args.fetch,args.area,folders)
