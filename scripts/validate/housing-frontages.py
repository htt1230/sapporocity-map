from pathlib import Path
import json,sys
import shapely as sh
from shapely.geometry import Point,LineString,Polygon,box
from shapely.affinity import rotate
import numpy as np

area,mask=map(Path,sys.argv[1:])
def read(p):return json.loads(p.read_text(encoding="utf8"))
sv=read(area/'housing-survey.json')
foot=read(area/'releases'/read(area/'current.json')['release']/'fgd.json')['buildings']
parts=sh.set_precision(sh.polygons(np.asarray(read(mask)["yard"])),.015)
yard=sh.union_all(parts).buffer(.025,quad_segs=1).buffer(-.025,quad_segs=1).simplify(.035)
homes=[]
for h in read(area/'housing.json')['houses']:
    b=sv['buildings'].get(h['id'])
    if b and 'offsets' in b['profile']:
        homes.append(Polygon(np.add(b['referenceRing'],b['profile']['offsets'])))
    else:
        homes.append(Polygon((h.get('supplement') or foot[h['index']])[0]))
houses=sh.union_all(homes)
counts={}
failures=[]
for b in sv['buildings'].values():
    for kind,items in b['site'].items():
        if kind=='source':continue
        counts[kind]=counts.get(kind,0)+len(items)
        for i,it in enumerate(items):
            x,z=it[:2]
            if kind=='plants':shape=Point(x,z).buffer(.08)
            elif kind=='fences':shape=LineString([it[:2],it[2:4]]).buffer(.09)
            elif kind=='garages':
                w,d,a=it[2:5]
                shape=rotate(box(x-w/2,z-d/2,x+w/2,z+d/2),a,use_radians=True)
            else:shape=box(*it[:4])
            if not yard.covers(shape) or houses.intersection(shape).area>.001:
                failures.append([b['primaryView'],kind,i,shape.difference(yard).bounds,houses.intersection(shape).bounds])
print(counts)
if failures:sys.exit(str(failures))
print("Surveyed frontage clearances OK")
