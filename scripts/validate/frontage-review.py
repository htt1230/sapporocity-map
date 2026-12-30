"""Review changes between staged faces in metres, without promoting either."""
import sys
from pathlib import Path
import shapely as sh
from shapely.geometry import Polygon,LineString,Point
sys.path.insert(0,'scripts/generate')
from takuhoku import read,write,transform
from stage_faces import registered_axes
from surface_gate import check

old,trial=map(Path,sys.argv[1:3])
base=read(old/'roads.json')
assert base==read(trial/'roads.json')
f,g=[read(d/'fgd.json') for d in (old,trial)]
assert f['raw']==g['raw']
pending,domain=check(trial)
axes=registered_axes(base)
towns=read(Path('survey/derived')/base['code']/'towns.json')
areas={key:Polygon(ring) for key,ring in zip(towns,transform(list(towns.values()),'local'))}
lot=sh.union_all([LineString(p) for p in g['edge']])
sw=sh.union_all([Polygon(p[0],p[1:]) for p in g['sidewalks']])
open_lines=sh.union_all([LineString(l) for l in g['unresolved']['walk']])
raw=[(fid,LineString(l)) for fid,l in zip(g['sourceIds']['walk'],g['raw']['walk'])]
def nearby(line):
    return min(areas,key=lambda k:areas[k].distance(line.centroid))
def classify(p,gps):
    line=LineString(p)
    overlap=line.intersection(open_lines.buffer(.001)).length
    measure=line.intersection(sw.boundary.buffer(.025)).length
    if measure>=line.length-.0001 and any(a['reason']=='paired-access' and line.difference(LineString(a['trace']).buffer(.001)).length<.001 for a in g['boundaryReview']):
        why='paired-access'
    elif line.distance(domain.boundary)<.001 and line.distance(lot)>.05:why='ownership-cut'
    elif line.length<.05:why='short-trace'
    elif line.distance(lot)<.001:why='lot-tip'
    elif line.intersects(axes):why='axis-crossing'
    else:why='inspect'
    return dict(townNearest=nearby(line),coordinates=gps,metres=round(line.length,3),reason=why,
                matched=why=='paired-access',openOverlapM=round(overlap,4),
                fids=[fid for fid,l in raw if line.intersection(l.buffer(.0001)).length>.001])
lines=f['unresolved']['missing']
rows=[classify(p,q) for p,q in zip(lines,transform(lines,'geo'))]
park=[dict(townNearest=nearby(LineString(a['trace'])),**a) for a in g['boundaryReview'] if a['reason']=='garden-path-opening']
# Retain acute vertices for review even when they are on surveyed edges.
import math
corners=[]
for r in g['carriageways']:
    pts=r[0][:-1]
    for i,p in enumerate(pts):
        a,b=pts[i-1],pts[(i+1)%len(pts)]
        if min(math.dist(a,p),math.dist(b,p))<.1:continue
        angle=math.degrees(math.acos(max(-1,min(1,sum((u-w)*(v-w) for u,v,w in zip(a,b,p))/(math.dist(a,p)*math.dist(b,p))))))
        if angle>=60 or min(Point(p).distance(LineString(o['trace'])) for o in park)>80:continue
        corners.append(dict(point=p,angle=round(angle,2),lotDistance=round(lot.distance(Point(p)),4)))
out=Path('docs/tasks/startup')/base['code']/'frontage-review.json'
write(out,dict(source=base['code'],trial=trial.name,unresolved=pending,lines=rows,park=park,acute=corners))
from collections import Counter
print(Counter(o['reason'] for o in rows),len(park),len(corners),corners[:2])
