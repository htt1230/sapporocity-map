"""Cross-check non-residential context using only the existing district and two cached sheets."""
import json, re, math
from collections import Counter
from pathlib import Path
area=Path("data/areas/takuhoku-7-2")
def read(p):return json.loads(p.read_text(encoding="utf8"))
resume=read(area/"housing-resume.json")
table=read(Path('scraping/plateau/metadata/takuhoku-7-2.json'))
assert table['release']==resume['release']
byid={x['id']:x for x in table['rows'] if x.get('id') and 'index' in x}
number={b['id']:n for n,b in resume['buildings'].items()}
rows={}
for file in Path('scraping/plateau/cache').glob('644153[89]0-*-v1.jsonl'):
    with file.open(encoding='utf8') as f:
        for line in f:
            uid=re.search(r'bldg_[\w-]+',line)
            if uid and uid.group() in byid:rows[uid.group()]=json.loads(line)
others=[row for uid,row in rows.items() if uid not in number]
from shapely.geometry import Polygon, Point, LineString
from shapely.ops import nearest_points,unary_union
from survey.roof_estimates import tiles,xy,med,db
from PIL import Image,ImageDraw
f=read(area/'releases'/resume['release']/'fgd.json')
roaddata=read(area/'releases'/resume['release']/'roads.json')['roads']
from generate.housing import local
roads=[LineString([local(*p) for p in r['points']]) for r in roaddata]
def poly(t):return Polygon(t[0],t[1:]).buffer(0)
road=unary_union([poly(a) for a in f['sidewalks']+f['carriageways']])
bld={uid:poly(f['buildings'][x['index']]) for uid,x in byid.items() if isinstance(x['index'],int)}
for profile in read(area/'housing.json')['houses']:
    if 'supplement' in profile:bld[profile['id']]=poly(profile['supplement'])
archive=read(area/'housing.json')['observations']
houses={uid:g for uid,g in bld.items() if uid in number}
result=[]
skips=Counter()
for a in others:
    uid=a['id']
    t=byid[uid]
    if not t.get('iou') or t['iou']<.97 or uid not in bld: continue
    g=bld[uid]
    if not 4<g.area<30 or not a['measuredHeight'] or not 1.5<a['measuredHeight']<4.6:continue
    home=min(houses,key=lambda k:g.distance(houses[k]))
    near=houses[home]
    dist=g.distance(near)
    if g.distance(road)<.08 or g.distance(road)>6 or dist>5 or dist<.22:skips['clearance']+=1;continue
    if any(g.distance(h)<.26 for k,h in bld.items() if k!=uid) or any(g.distance(h)<6 for k,h in houses.items() if k in archive):skips['overlap']+=1;continue
    r=min(roads,key=lambda x:g.distance(x))
    camera=nearest_points(r,g.centroid)[0]
    line=LineString([camera,g.centroid])
    if any(line.intersects(h) for k,h in bld.items() if k!=uid):skips['obscured']+=1;continue
    result.append((uid,home,camera))
print('eligible',len(result),skips)

def colour(g):
    rect=g.minimum_rotated_rectangle
    pts=list(rect.exterior.coords)
    a,b,c,d=pts[:4]
    pixels=[]
    keys=set()
    for i in range(2,9):
        for j in range(2,9):
            u,v=xy(*(a[k]+(b[k]-a[k])*i/10+(d[k]-a[k])*j/10 for k in (0,1)))
            x,y=math.floor(u),math.floor(v)
            keys.add((x,y))
    for pix in keys:pixels.append(tiles.getpixel(pix))
    m=med(pixels)
    names=sorted({f'{234019+x//256}-{96166+y//256}' for x,y in keys})
    assert all(k in db['tiles'] for k in names)
    return names,len(keys),m,round(sum(math.dist(x,m)<40 for x in pixels)/len(pixels),3)

# Only the explicitly reviewed source IDs may enter the live map.
path=Path('survey/sapporo/kita-ku/takuhoku/takuhoku-7-2-frontage-review.json')
review=read(path)
assert review['release']==resume['release']
items=[]
for uid,home,camera in result:
    if uid not in review['seen']: continue
    t=byid[uid]
    assert t['index']==review['seen'][uid] and t['status']=='一致'
    g=bld[uid]
    ring=f['buildings'][t['index']]
    assert g.is_valid and len(ring)==1 and ring[0][0]==ring[0][-1]
    names,pixels,median,support=colour(g)
    color='#%02x%02x%02x'%tuple(median) if pixels>=20 and support>=.80 else None
    items.append(dict(id=uid,index=t['index'],anchor=ring[0][0],ring=ring[0][:-1],height=rows[uid]['measuredHeight'],
        near=home,nearNo=number[home],camera=camera.coords[0],target=g.centroid.coords[0],sheet=rows[uid]['sheet'],
        area=round(g.area,3),iou=t['iou'],clearance=round(g.distance(road),3),distance=round(g.distance(houses[home]),3),
        color=color,support=support,pixels=pixels,tiles=names))
assert len(items)==len(review['seen'])
from shapely.geometry import box
from shapely.ops import triangulate
# Candidate surface classification only. Not a parcel or driveway survey.
locations={x['nearNo']:x['target'] for x in items}

obstacles=unary_union(list(bld.values())+[road])
patches=[]
for no in review['pavingCandidates']:
    point=Point(locations[no])
    home=houses[resume['buildings'][no]['id']]
    masks=[]
    for i in range(-20,20):
        for j in range(-20,20):
            x=point.x+i*.5
            z=point.y+j*.5
            p=Point(x,z)
            if p.distance(home)>7 or p.distance(road)>5 or obstacles.contains(p):continue
            image=xy(x,z)
            red,green,blue=tiles.getpixel(tuple(map(math.floor,image)))
            if 109<green<192 and -9<red-green<16 and -5<green-blue<19 and max(red,green,blue)-min(red,green,blue)<23:
                masks.append(box(x-.25,z-.25,x+.25,z+.25))
    # Drop narrow shadows and isolated flecks, preserve holes around roofs.
    s=unary_union(masks).buffer(-.48,join_style=2).buffer(.48,join_style=2).simplify(.36)
    for g in getattr(s,'geoms',[s]):
        if g.area<6 or g.distance(road)>.7 or g.distance(home)>3:continue
        patches.append((no,g))

for no,g in patches:
    if no not in review['groundAccepted']: continue
    surface=g.simplify(.65).difference(obstacles)
    triangles=[t for t in triangulate(surface) if surface.covers(t)]
    assert abs(sum(t.area for t in triangles)-surface.area)<.001
    item=next(x for x in items if x['nearNo']==no)
    item['paving']=[list(t.exterior.coords)[:3] for t in triangles]
    item['pavingArea']=round(surface.area,3)
assert sum('paving' in x for x in items)==len(review['groundAccepted'])
out=Path('src/generated/frontage-context.js')
out.write_text('// GSI BldA + seamlessphoto (processed), PLATEAU Sapporo 2020. No ownership or use inferred.\nexport const context = '+json.dumps(items,indent=2)+'\n',encoding='utf8')
print(dict(small=len(items),sampled=sum(bool(x['color']) for x in items)))
