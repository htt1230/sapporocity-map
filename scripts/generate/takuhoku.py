"""Offline import of the surveyed Takuhoku blocks. Never fetch missing inputs."""
from pathlib import Path
import os,sys,json,ijson,math,hashlib
from collections import Counter
import shapely as sh
from shapely.geometry import shape,Polygon,LineString
from district import boundary,roads_for_area

district=sys.argv[sys.argv.index('--district')+1] if __name__=='__main__' and '--district' in sys.argv else 'takuhoku-7-8'
profiles={'takuhoku-1-4':('拓北1〜4条',[1,2,3,4],'takuhoku-1-4',None),
          'takuhoku-7-8':('拓北7・8条（拡張）',[7,8],'takuhoku-extension','01102160702'),
          'takuhoku-6':('拓北6条',[6],'takuhoku-6',None),
          'takuhoku-5':('拓北5条',[5],'takuhoku-5',None)}
title,rows,subdir,old=profiles[district]
roads_only=district=='takuhoku-1-4' or '--roads-only' in sys.argv
cache=Path('survey/derived')/subdir
cache.mkdir(parents=True,exist_ok=True)
source=Path(os.environ.get('LOCAL_SOURCE',os.environ.get('TEMP','/tmp')))
def write(file,data):
    file.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
def read(file):return json.loads(file.read_text(encoding='utf8'))
codes=['0110216%02d%02d'%(j,k) for j in rows for k in range(1,5 if j<=4 else 6)]
def towns():
    path=cache/'towns.json'
    if path.exists():return read(path)
    file=source/'aokan-district/r2ka01102.topojson'
    with file.open('rb') as f:
        features=[o for o in ijson.items(f,'objects.town.geometries.item',use_float=True) if o['properties']['KEY_CODE'] in codes]
    keys={k if k>=0 else ~k for o in features for k in o['arcs'][0]}
    with file.open('rb') as f:
        arcs={i:o for i,o in enumerate(ijson.items(f,'arcs.item',use_float=True)) if i in keys}
    obj={'objects':{'town':{'geometries':features}},'arcs':arcs}
    result={code:boundary(obj,code) for code in codes}
    write(path,result)
    return result
def extract(rings):
    path=cache/'features.json'
    if path.exists():return read(path)
    zone=sh.union_all([Polygon(r) for r in rings.values()]).buffer(.0008)
    sh.prepare(zone)
    data={k:[] for k in ('edge','walk','median','rdcl','buildings','crossing','signal')}
    for name in ('kita_ward_merged','osm_boundaries','fgd_boundaries'):
        with (Path('scraping')/(name+'.geojson')).open('rb') as f:
            for o in ijson.items(f,'features.item',use_float=True):
                p=o['properties'];g=o['geometry']
                k=p.get('_fgd_type',p.get('_layer'))
                if k in ('RdEdg','RdCompt'):
                    k={'真幅道路':'edge','歩道':'walk','分離帯':'median'}.get(p.get('type'))
                elif k=='BldA' and not roads_only:k='buildings'
                elif name=='osm_boundaries':
                    if p.get('highway')=='traffic_signals':k='signal'
                    elif k!='crossing':continue
                elif k!='rdcl' or p.get('lvOrder',0)!=0:continue
                if k not in data or not g or not g['coordinates']:continue
                if k=='buildings':
                    q=g['coordinates']
                    while isinstance(q[0],list):q=q[0]
                    if not sh.intersects_xy(zone,*q[:2]):continue
                    if g['type']=='LineString':
                        if g['coordinates'][0]!=g['coordinates'][-1]:continue
                        g={'type':'Polygon','coordinates':[g['coordinates']]}
                geom=shape(g)
                if not zone.intersects(geom):continue
                data[k].append([p,g])
    write(path,data)
    return data

from shapely.ops import substring
from shapely import get_parts
from shapely.geometry import Point
import numpy as np
def transform(data,op):
    # Project in the exact same rotated metre grid as the renderer.
    from subprocess import run
    code="""import {local,geo} from './src/geo.js'
import fs from 'node:fs'
const convert=p=>typeof p[0]==='number'?%s(p):p.map(convert)
process.stdout.write(JSON.stringify(convert(JSON.parse(fs.readFileSync(0,'utf8')))))"""%op
    return json.loads(run(['node','--input-type=module','-e',code],input=json.dumps(data),text=True,capture_output=True,check=True).stdout)
def topo():
    rings=towns()
    verify_ward(sh.union_all([Polygon(r) for r in rings.values()]))
    shapes=dict(zip(codes,map(Polygon,transform(list(rings.values()),'local'))))
    zone=sh.union_all(list(shapes.values()))
    target=zone.difference(shapes[old]) if old else zone
    data=extract(rings)
    window=zone.buffer(32).envelope
    def lines(k):
        coords=transform([g['coordinates'] for _,g in data[k]],'local')
        return sh.union_all([LineString(p) for p in coords],grid_size=.00001).intersection(window)
    outer=lines('edge')
    from walk_faces import extraction_window
    window=extraction_window(zone,outer)
    outer=outer.intersection(window)
    walk=lines('walk')
    from walk_faces import select_road
    road,*_=select_road(outer,window)
    return shapes,zone,target,window,road,outer,walk
def skeleton(road,window):
    # Voronoi edges between OPPOSING sides of the road, not same-side
    # digitisation vertices. Prune spurs ending at a street corner.
    perimeter=road.boundary
    pts=sh.extract_unique_points(sh.segmentize(perimeter,1.4))
    vor=sh.voronoi_polygons(pts,only_edges=True)
    rows=sh.get_parts(vor)
    sh.prepare(road)
    rows=rows[sh.contains(road,sh.line_interpolate_point(rows,.5,normalized=True))]
    def usable(rows):
        a,b=sh.get_point(rows,0),sh.get_point(rows,1)
        radius=sh.distance(a,perimeter)
        r2=sh.distance(b,perimeter)
        length=sh.length(rows)
        return sh.contains(road,a)&sh.contains(road,b)&(length>1e-7)&(np.abs(radius-r2)<length*.91)&(np.minimum(radius,r2)>1.25)
    rows=rows[usable(rows)]
    lines=list(get_parts(sh.line_merge(sh.multilinestrings(rows))))
    def ends(line):return [tuple(line.coords[i]) for i in (0,-1)]
    for _ in range(10):
        degree=Counter(p for l in lines for p in ends(l))
        kept=[l for l in lines if l.length>=13 or all(degree[p]>1 for p in ends(l))]
        if len(kept)==len(lines):break
        lines=list(get_parts(sh.line_merge(sh.multilinestrings(kept))))
    return lines

def get_network(road,window):
    p=cache/('axis-'+hashlib.sha256(road.wkb).hexdigest()+'.json')
    if not p.exists():write(p,[list(l.coords) for l in skeleton(road,window)])
    return [LineString(row) for row in read(p)]

from subprocess import run
from statistics import median
from xml.etree import ElementTree as ET

class Grid:
    @staticmethod
    def geo(p):
        x,z=p
        a=math.radians(6.3)
        u=(234021*256+280.0364+(x*math.cos(a)-z*math.sin(a))/.4357)/(256*2**18)
        v=(96165*256+833.1226+(x*math.sin(a)+z*math.cos(a))/.4357)/(256*2**18)
        return [round((u-.5)*360,9),round(math.degrees(math.atan(math.sinh(math.pi*(1-2*v)))),9)]

def verify_ward(target):
    polygons=[]
    for file in Path('scraping/fgd_xml').glob('*64415*-AdmArea-*.xml'):
        for _,obj in ET.iterparse(file):
            if not obj.tag.endswith('}AdmArea'):continue
            if obj.findtext('{*}admCode')=='01102':
                def ring(shell):
                    points=[]
                    for seq in shell.findall('.//{*}posList'):
                        v=list(map(float,seq.text.split()))
                        points.extend(zip(v[1::2],v[::2]))
                    return points
                for patch in obj.findall('.//{*}PolygonPatch'):
                    polygons.append(Polygon(ring(patch.find('{*}exterior')),
                        [ring(i) for i in patch.findall('{*}interior')]).buffer(0))
            obj.clear()
    if not polygons or not sh.union_all(polygons).covers(target):
        raise ValueError('Target is outside cached FGD AdmArea 01102')
    return 'FGD AdmArea 01102'

def administrations(target):
    # Check availability before using the town code rings. CommBdry can
    # contain only larger administrative units, never extrapolate a border.
    matches=[]
    for file in Path('scraping/fgd_xml').glob('*64415*-CommBdry*'):
        for _,o in ET.iterparse(file):
            if not o.tag.endswith('}posList'):continue
            coords=list(map(float,o.text.split()))
            line=LineString(zip(coords[1::2],coords[::2]))
            if target.intersects(line):matches.append(line)
            o.clear()
    return len(matches)

def consolidate(lines):
    # Collapse only the short internal links of a multi-arm junction.
    nodes={}
    def group(p):return nodes.setdefault(p,{p})
    for l in lines:
        if l.length<8:
            merged=group(l.coords[0])|group(l.coords[-1])
            for p in merged:nodes[p]=merged
    def snap(p):return tuple(np.mean(sorted(group(p)),axis=0))
    for l in lines:
        a,b=snap(l.coords[0]),snap(l.coords[-1])
        if a==b:continue
        chord=LineString([a,b])
        mid=substring(l,min(6,l.length*.27),max(l.length-6,l.length*.73))
        if all(chord.distance(Point(p))<1.6 for p in mid.coords):yield chord
        else:yield LineString([a,*mid.simplify(.65).coords,b]).simplify(.6)

def join_returns(axes):
    # A perpendicular stem ending on the inside of a through link is a T.
    # Node both directions at the very same station before allocating IDs.
    degree=Counter(l.coords[i] for l in axes for i in (0,-1))
    joins={}
    cuts=[[] for l in axes]
    for j,l in enumerate(axes):
        for end in (0,-1):
            p=l.coords[end]
            if degree[p]!=1:continue
            q=Point(p)
            for i,m in enumerate(axes):
                if i==j or m.distance(q)>1.5:continue
                s=m.project(q)
                if min(s,m.length-s)<5:continue
                t=np.subtract(m.interpolate(s+1).coords[0],m.interpolate(s-1).coords[0])
                v=np.subtract(l.coords[1 if end==0 else -2],p)
                if abs(np.dot(t,v))>np.linalg.norm(v)*.9:continue
                joins[p]=m.interpolate(s).coords[0]
                cuts[i].append(s)
                break
    for l,ss in zip(axes,cuts):
        stops=sorted({0,*ss,l.length})
        for a,b in zip(stops,stops[1:]):
            yield LineString([joins.get(p,p) for p in substring(l,a,b).coords])

def cross_section(l,outer,walk):
    samples=[]
    for f in (.22,.32,.41,.5,.59,.68,.78):
        s=l.length*f
        x,y=l.interpolate(s).coords[0]
        a,b=l.interpolate(s+.1).coords[0]
        vals=[]
        for d in (-1,1):
            ray=LineString([(x,y),(x+d*210*(y-b),y+d*210*(a-x))])
            q=Point(x,y)
            w=q.distance(outer.intersection(ray))
            u=q.distance(walk.intersection(ray))
            if not 1.1<w<20:break
            vals.extend([w,w-u if .4<w-u<6 else 0])
        if len(vals)==4:samples.append(vals)
    if not samples:return None
    a,left,b,right=map(median,zip(*samples))
    return dict(width=round(a+b-left-right,2),left=round(left,2),right=round(right,2),edgeWidth=round(a+b,2))

def streets(target,window,road,outer,walk):
    # Use only previous registrations, without building the old scene.
    script="""import fs from 'node:fs'
import {loadNetwork,loadWorld,buildWorld} from './src/world.js'
import {empty} from './src/area.js'
import {local} from './src/geo.js'
globalThis.localStorage={getItem:()=>null}
globalThis.fetch=async url=>({ok:true,status:200,json:async()=>JSON.parse(fs.readFileSync(url))})
const src=await loadWorld(await loadNetwork(),true)
for(const id of src.regions.keys()){
  if(id===process.argv[1])break
  await src.ensure(id)
}
const w=buildWorld(src,empty())
console.log(JSON.stringify(w.roads.map(r=>[r.points.map(local),r.width,r.scope])))"""
    owners=json.loads(run(['node','--input-type=module','-e',script,district],capture_output=True,text=True,check=True,encoding='utf8').stdout)
    owners=[r for r in owners if r[2]!=district]
    arterial=[(l[0],w) for l,w,k in owners if k.startswith('barato-fukui-') and LineString(l).length>200]
    if len(arterial)==2:
        ends,widths=zip(*arterial)
        owners.append([ends,round(median(widths)),'connection'])
    mask=sh.union_all([LineString(l).buffer(w*.46,cap_style='flat') for l,w,_ in owners])
    axes=list(join_returns(list(consolidate(get_network(road,window)))))
    roads,openings=roads_for_area(Grid,target,axes,outer,None)
    selected=[]
    missing=[]
    for r,pts in zip(roads,transform([r['points'] for r in roads],'local')):
        l=LineString(pts)
        free=l.difference(mask)
        if free.length<max(5,l.length*.16):continue
        intervals=[(l.project(Point(q.coords[0])),l.project(Point(q.coords[-1]))) for q in get_parts(free) if q.length>4]
        if not intervals:continue
        lo,hi=intervals[0][0],intervals[-1][1]
        # Leave a seam allowance; actual pavement triangles are subtracted at runtime.
        a,b=max(0,lo-1.8),min(l.length,hi+1.8)
        part=substring(l,a,b)
        profile=cross_section(substring(l,lo,hi),outer,walk)
        if not profile or profile['width']<2:
            missing.append(r['id'])
            continue
        r.update(profile,points=[Grid.geo(p) for p in part.coords],cutStart=r['cutStart'] or a>0,cutEnd=r['cutEnd'] or b<l.length)
        selected.append(r)
    # Two paths around a block can have identical endpoints. Never merge
    # those routes or give them the same editor / equipment namespace.
    groups={}
    for r in selected:groups.setdefault(r['id'],[]).append(r)
    for key,parallel in groups.items():
        if len(parallel)==1:continue
        paths=[LineString(p) for p in transform([r['points'] for r in parallel],'local')]
        for i,path in enumerate(paths):
            if any(path.hausdorff_distance(other)<.05 for other in paths[:i]):
                raise ValueError('Duplicate geometry '+key)
            parallel[i]['id']=key+'-'+hashlib.sha256(sh.normalize(path).wkb).hexdigest()[:12]
    ends={tuple(r['points'][i]) for r in selected for i in (0,-1)}
    return selected,[o for o in openings if tuple(o['node']) in ends],missing

def generate():
    shapes,zone,target,window,road,outer,walk=topo()
    roads,openings,missing=streets(target,window,road,outer,walk)
    base=dict(code=district,name=title,towns=[k for k in codes if k!=old],
        boundary=[Grid.geo(p) for p in target.exterior.coords],roads=roads,openings=openings,fgdBuildings=True,faced=True)
    base['source']=dict(boundary='R2 r2ka01102',commBdry=administrations(Polygon(base['boundary'])),axis='FGD RdEdg medial axis',excluded=missing)
    write(cache/'roads.json',base)
    print('streets',len(roads),'widths',Counter(round(r['width']) for r in roads),'openings',len(openings),'excluded',len(missing))
    return base

def buildings(base):
    zone=Polygon(base['boundary'])
    rows=[]
    for props,geom in extract(towns())['buildings']:
        b=shape(geom)
        if not zone.covers(b.representative_point()) or not b.is_valid:continue
        rows.append((props['fid'],geom['coordinates']))
    shapes=transform([p for _,p in rows],'local')
    ids=[dict(fid=fid,height=6,heightSource='assumed') for fid,_ in rows]
    # Cross-district PLATEAU matching runs only after road and rail masks exist.
    assert len(set(r['fid'] for r in ids))==len(ids)
    return shapes,ids

def evidence(base):
    # Reuse the fetcher's tile addressing, never its downloader. Window
    # bounds are for inventory only. Assignment uses the actual polygon.
    sys.path.insert(0,'scraping')
    from fetch_geojson import tile_targets
    target=Polygon(base['boundary'])
    missing=[(x,y) for _,x,y in tile_targets(target.bounds,['rdcl'])
             if not (source/'aokan-district'/f'{x}-{y}.pbf').is_file()]
    signals={}
    for path in (source/'aokan-traffic-cache/osm').glob('*.xml'):
        for _,node in ET.iterparse(path):
            if node.tag!='node':continue
            if any(t.get('k')=='highway' and t.get('v')=='traffic_signals' for t in node.findall('tag')):
                point=(float(node.get('lon')),float(node.get('lat')))
                if target.buffer(.0001).covers(Point(point)):signals[node.get('id')]=point
            node.clear()
    data=extract(towns())
    report=dict(ward=verify_ward(target),towns=base['towns'],source=base['source'],missingTiles=missing,
                signalNodes=signals,fgdSignals=len(data['signal']),rdcl=len(data['rdcl']))
    write(cache/'evidence.json',report)
    print('missing tile indices',missing,'cached signal nodes for review',len(signals)+len(data['signal']))

def publish(base):
    if roads_only:
        from stage_faces import stage,prior_coverage
        base.update(roadsOnly=True,fgdBuildings=False)
        dest=Path('survey/derived/face-candidates')/base['code']
        stage(base,dict(regulations=[],signs=[],unresolved=[]),dict(buildings=[],buildingInfo=[],height=6),
              dest,extract(towns()),prior_coverage(base['code']))
        return
    evidence(base)
    sys.path[:0]=['scripts/import','scripts']
    from import_traffic import import_traffic
    from traffic_sources import read_jartic
    file=source/'aokan-traffic-cache/jartic/202612010000/typeD_hokkaido.zip'
    records=list(read_jartic(file,Polygon(base['boundary']).bounds,Counter()))
    traffic=import_traffic(base,records,[])
    # Stop regulations and their proposed signs are separate records.
    traffic['source']=file.parent.name+'/'+file.name
    print('rules',Counter(r['type'] for r in traffic['regulations']),'signs',Counter(s['event'] for s in traffic['signs']),'unresolved',len(traffic['unresolved']))
    shapes,ids=buildings(base)
    print('buildings',Counter(r['heightSource'] for r in ids))
    data=extract(towns())
    fgd=dict(buildings=shapes,buildingInfo=ids,height=6)
    from stage_faces import stage
    directory=Path('survey/derived/face-candidates')/base['code']
    from stage_faces import prior_coverage
    stage(base,traffic,fgd,directory,data,prior_coverage(base['code']))
    for path in Path('survey/sapporo').glob('*/*/railway.json'):
        config=read(path)
        if config.get('district')==base['code']:
            from railway import generate as attach
            attach(directory,config)
    from match_buildings import match
    match(offline='--fetch-plateau' not in sys.argv,staging={base['code']:directory})
    print('Candidate only. Run the mesh gate before publishing.',directory)

if __name__=='__main__':publish(generate())
