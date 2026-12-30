"""Generate a repeatable, street-grouped photo queue from the existing survey."""
import sys
from pathlib import Path
from collections import Counter, defaultdict
from shapely.geometry import LineString, Point
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'import'))
from extract_plateau import local, geo
from fetch_plateau import ROOT, STORE, save
from generate.housing import read_json


def report(key):
    root=ROOT/'data/areas'/key
    lib=ROOT/'samples/housing'
    def read(name):
        return read_json(root/(name+'.json'))
    release=read('current')['release']
    roads=read('releases/'+release+'/roads')['roads']
    routes={r['id']:LineString([local(*p) for p in r['points']]) for r in roads}
    profiles=read('housing')['houses']
    work=read('housing-work')['buildings']
    survey=read('housing-progress')['entries']
    solids=read('housing-lod1')
    metadata=read_json(STORE/'metadata'/(key+'.json'))
    manifest=read_json(STORE/'manifest.json')
    if release!=metadata['release']:raise ValueError('Run match_buildings.py first')
    matches={r['index']:r for r in metadata['rows'] if 'index' in r}
    numbers=read_json(lib/'registry.json')
    files={f['id']:f for f in read_json(lib/'catalog.json') if f['area']==key}
    queue=defaultdict(list)
    counts=Counter()
    output={}
    for h in profiles:
        uid=h['id']
        item=survey[uid]
        match=matches[h['index']]
        no=numbers[key+'/'+uid]
        info=files[uid]
        if info['no']!=no or match.get('id')!=uid or match['fid']!=info['gsiId']:
            raise ValueError('Review correspondence '+no)
        materials=work[uid]
        missing=materials['missing']
        built=all((lib/p).exists() for p in (no+'.html','glb/'+no+'.glb','data/'+no+'.json','thumb/'+no+'.png'))
        verified=info['status']=='比較検証済み' and not missing and item['status']=='比較検証済み'
        counts['listed']+=1
        counts['library']+=built
        counts['detailed']+=materials['detailed']
        counts['verified']+=verified
        counts['missingWalls']+=len(missing)
        counts['archived']+=item['status']!='未調査'
        output[no]=dict(id=uid,fid=match['fid'],status=item['status'],library=built,
                        verified=verified,lod1Height=solids[uid]['height'],measuredHeight=h['height'],
                        missing=missing,individual=materials['detailed'])
        if verified or not missing:continue
        # Nearest route only suggests where to look. It does not prove visibility.
        ring=item['outline']
        centroid=Point(*(sum(p[i] for p in ring)/len(ring) for i in (0,1)))
        road=min(routes,key=lambda k:routes[k].distance(centroid))
        line=routes[road]
        station=line.project(centroid)
        q=line.interpolate(station)
        plan=[]
        for wall in missing:
            a,b=item['walls'][wall]['edge']
            mid=Point((a[0]+b[0])/2,(a[1]+b[1])/2)
            plan.append((mid.distance(q),wall,materials['walls'][wall]['heading']))
        queue[road].append(dict(no=no,station=round(station,1),priority=[dict(wall=w,heading=t) for _,w,t in sorted(plan)]))
    for group in queue.values(): group.sort(key=lambda v:v['station'])
    if (root/'housing-roofs.json').exists():
        roof=read('housing-roofs')['buildings']
        counts['aerialReviewed']=len(roof)
        counts['roofApplied']=0
        for no,b in output.items():
            a=roof.get(b['id'])
            if not a:continue
            assert a['no']==no
            model=read_json(lib/'data'/(no+'.json'))['profile'].get('aerialRoof')
            linked=bool(model and model['token']==a['token'] and a['use'] and not b['individual'])
            b['roofReview']=dict(reason=a['reason'],linked=linked,street=a['street'])
            counts['roofApplied']+=int(linked)
    results=read_json(ROOT/'docs/road-regression/issues/after/audit.json')
    saved=dict(area=key,release=release,counts=counts,buildings=output,streetQueue=queue,
               review=metadata['extra'],source=manifest['source'],sheets=list(manifest['sheets']),
               matches=read_json(STORE/'metadata/summary.json'),regression=results.get('reports',{}))
    previous=root/'housing-resume.json'
    if previous.exists():
        old=read_json(previous)
        if old.get('area')!=key:raise ValueError('Mismatched housing ledger')
        # Historical decisions retain their original release. Never apply
        # camera candidates or source checks to a different survey version.
        if 'groundHistory' in old:saved['groundHistory']=old['groundHistory']
        for name,field in [('sourceCheck','checkedRelease'),('groundFollowup','release')]:
            review=old.get(name)
            if review and review.get(field)==release:saved[name]=review
    save(previous,saved)
    print(dict(counts,streets=len(queue),review=len(metadata['extra'])))


if __name__=='__main__':
    report(sys.argv[1] if len(sys.argv)>1 else 'takuhoku-7-2')
