"""Clip residential exterior estimates to the rendered non-street surface."""
import json, math, sys
from pathlib import Path
import shapely as sh
from shapely.geometry import Polygon, Point, box, LineString
from shapely.geometry.polygon import orient
from shapely.ops import nearest_points
import numpy as np
from housing import read_json

area, mask = map(Path,sys.argv[1:3])
release=area/"releases"/read_json(area/"current.json")["release"]
fgd=read_json(release/"fgd.json")
houses=read_json(area/"housing.json")
models={r["index"]: {**r,**houses["observations"].get(r["id"],{})} for r in houses["houses"]}
building=[orient(Polygon(r[0],r[1:])) for r in fgd["buildings"]]
raw=read_json(mask)
cache = mask.with_suffix(".wkb")
if cache.exists() and cache.stat().st_mtime > mask.stat().st_mtime:
    yards=sh.from_wkb(cache.read_bytes())
else:
    parts=sh.set_precision(sh.polygons(np.asarray(raw["yard"])),.015)
    yards=sh.union_all(parts).buffer(.025,quad_segs=1).buffer(-.025,quad_segs=1).simplify(.035)
    cache.write_bytes(sh.to_wkb(yards))

survey=read_json(area/"frontages.json")
rng=np.random.default_rng(27012)
plots=yards.buffer(-.1,quad_segs=1)
houses_union=sh.union_all([building[i] for i in models])
obstacles=[houses_union]
sheds=[]
# Secondary buildings can be garages or stores. Do not assign homes to them.
for i,p in enumerate(building):
    if i in models or i in survey["omitSmall"] or not 4<p.area<29:
        continue
    rect=p.minimum_rotated_rectangle
    if not plots.contains(rect) or rect.distance(houses_union)<.22:
        continue
    path=list(rect.exterior.coords)
    idx=min(range(4), key=lambda n: LineString(path[n:n+2]).centroid.distance(yards.boundary))
    a,b,c=path[idx],path[idx+1],path[(idx+2)%4]
    if not rect.exterior.is_ccw:
        a,b=b,a
        c=path[(idx-1)%4]
    if min(math.dist(a,b),math.dist(b,c))<1.45:
        continue
    sheds.append([*rect.centroid.coords[0],math.dist(a,b),math.dist(b,c),math.atan2(b[1]-a[1],b[0]-a[0])])
    obstacles.append(rect)

def union(polys):
    return sh.union_all(polys).buffer(0)


def line_frame(a,b):
    ds=np.array(b)-a
    length=np.linalg.norm(ds)
    dx,dz=ds/length
    return length,lambda u,d:(a[0]+dx*u+dz*d,a[1]+dz*u-dx*d)


def parts(shape):
    if shape.is_empty:
        return
    if shape.geom_type.startswith("Multi") or shape.geom_type=="GeometryCollection":
        for g in shape.geoms:
            yield from parts(g)
    else:
        yield shape


parking=[box(*b) for b in survey["parking"]]
gravel=[box(*b) for b in survey["gravel"]]
entries=[]
ports=[]
for x,z,u,v,d in survey["ports"]:
    p=box(x,z,u,v)
    if plots.contains(p) and not p.intersects(union(obstacles)):
        ports.append([x,z,u,v,d])
        obstacles.append(p)
        parking.append(p.buffer(.32,join_style="mitre"))
built=union(obstacles)
available=plots.difference(built.buffer(.12))
for index,h in models.items():
    points=list(building[index].exterior.coords)
    front=h["front"]
    length,at=line_frame(*points[front:front+2])
    door,n,_=h["entry"]
    def reach(s):
        start=Point(at(s,0))
        hits=LineString([at(s,0),at(s,15)]).intersection(yards.boundary)
        return start.distance(hits) if not hits.is_empty else 0
    def pad(a,b,d):
        return Polygon([at(a,-.05),at(b,-.05),at(b,d),at(a,d)])
    pos=length*(door+.5)/n
    if str(front) not in h.get("facades",{}):
        d=reach(pos)
        if d>0:
            entries.append(pad(pos-.95,pos+.95,d+.08))
    # Prefer a continuous strip facing a street, leaving the gate clear.
    if length>4.5:
        mid=length-1.85 if pos<length/2 else 1.85
        depth=reach(mid)
        if 2.1<depth<11.5:
            strip=pad(mid-1.65,mid+1.65,depth+.12)
            if strip.intersection(built).area<.5:
                parking.append(strip)
                if 5.75<depth<9 and rng.random()<.38:
                    rect=pad(mid-1.47,mid+1.47,5.1)
                    # Keep automatic carports on straight frontage only.
                    x,z,u,v=rect.bounds
                    if available.contains(box(x+.3,z+.3,u-.3,v-.3)):
                        ports.append([x+.28,z+.28,u-.28,v-.28,int(u-x>v-z)])
                        obstacles.append(box(x+.28,z+.28,u-.28,v-.28))
                        available=available.difference(obstacles[-1])
    if building[index].area>40:
        gravel.append(building[index].buffer(.59,join_style="mitre"))
built=union(obstacles)
# Retain the per-building apron where it has a clear path to the boundary.
drive=union(parking).intersection(yards).difference(houses_union)
walk=union(entries).intersection(yards).difference(houses_union)
stone=union(gravel).intersection(yards).difference(houses_union)
paving=union([drive,walk])
fences=[]
gate=walk.buffer(.17)
free=plots.difference(built.buffer(.18)).difference(gate)
def fence(line,kind,space):
    for run in parts(line.intersection(space)):
        if run.length<1.6:
            continue
        a,b=run.coords[0],run.coords[-1]
        fences.append([*a,*b,kind])
for x,z,u,v,kind in survey["fences"]:
    fence(LineString([(x,z),(u,v)]),kind,free)
def fence_mask():
    return sh.union_all([LineString([(x,z),(u,v)]) for x,z,u,v,k in fences]).buffer(.22)
free=free.difference(drive.buffer(.23)).difference(fence_mask().buffer(.5))
free=free.difference(union([box(*b) for b in survey.get("noFence",[])]))
for block in parts(yards.buffer(-.46)):
    if block.area<100:
        continue
    coords=list(block.exterior.coords)
    for a,b in zip(coords,coords[1:]):
        length,at=line_frame(a,b)
        start=1.6
        while start<length-2:
            end=min(length-.85,start+rng.uniform(3,9))
            if rng.random()<.75:
                fence(LineString([at(start,0),at(end,0)]),rng.choice(["low","block","hedge","mesh"]),free)
            start=end+rng.uniform(2,5)
walls=fence_mask()
support=plots.buffer(-.18).difference(built.buffer(.36)).difference(walls.buffer(.11)).difference(gate)
poles=[]
links=[]
for route in survey["feeds"]:
    last=None
    for coord in route:
        guess=Point(coord)
        p=nearest_points(guess,support)[1]
        if guess.distance(p)>4:
            last=None
            continue
        match=next((i for i,q in enumerate(poles) if Point(q).distance(p)<6),None)
        if match is None:
            match=len(poles)
            poles.append(list(p.coords[0]))
        if last is not None and last!=match:
            path=LineString([poles[last],poles[match]])
            if path.length<52 and path.distance(houses_union)>.15:
                links.append([last,match])
        last=match
# Do not instantiate an orphan support where the span failed clearance.
used=sorted(set(v for link in links for v in link))
poles=[poles[i] for i in used]
links=[[used.index(a),used.index(b)] for a,b in links]
trees=[]
garden=plots.difference(built.buffer(.29)).difference(gate).difference(walls).difference(sh.MultiPoint(poles).buffer(.58))
def plant(x,z,h):
    if not garden.contains(Point(x,z)):
        return
    if any(math.hypot(x-u,z-v)<min(3,.36*(h+t)) for u,v,t in trees):
        return
    if drive.contains(Point(x,z)):
        return
    trees.append([x,z,h])
for tree in survey["plantings"]:
    plant(*tree)
garden=garden.difference(union([box(*b) for b in survey.get("clearPlanting",[])]))
for b in parts(plots):
    if b.area<100:
        continue
    x,z,u,v=b.bounds
    for _ in range(round(b.area/21)):
        a,c=rng.uniform(x,u),rng.uniform(z,v)
        d=Point(a,c).distance(b.exterior)
        if d>6 or not b.contains(Point(a,c)) or drive.contains(Point(a,c)):
            continue
        height=rng.uniform(.52,1.68)
        if d>1.15 and rng.random()<.22 and built.distance(Point(a,c))>1.45:
            height=rng.uniform(2.4,5.3)
        plant(a,c,height)

def surface(poly):
    result=[]
    for p in parts(poly.buffer(0).simplify(.018)):
        if p.area<.12:
            continue
        for face in sh.constrained_delaunay_triangles(p).geoms:
            if face.area>.00025:
                result.append(list(orient(face).exterior.coords)[:3])
    return result

# Units are metres. Keep the binary masks separate from rendering profiles.
result=dict(poles=poles,spans=links,plants=trees,fences=fences,garages=sheds,ports=ports,
            paving=surface(drive.difference(walk)),entry=surface(walk),
            gravel=surface(stone.difference(paving)))

def rounded(o):
    if isinstance(o,(list,tuple)):
        return [rounded(s) for s in o]
    return round(o,3) if isinstance(o,float) else o
print({k:len(v) for k,v in result.items()})
print('pole positions',rounded(poles)[:14])
result={k:rounded(v) for k,v in result.items()}
result["release"]=release.name
(area/"residential-sites.json").write_text(json.dumps(result,separators=(",",":"))+"\n",encoding="utf8")
