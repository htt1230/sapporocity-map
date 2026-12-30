"""Check the final, indexed browser meshes against the active FGD boundary faces."""
import json
from pathlib import Path
import sys
from collections import Counter
import numpy as np
import shapely as sh

base=Path('data/areas/takuhoku-7-2')
release=json.loads((base/'current.json').read_text())['release']
fgd=json.loads((base/'releases'/release/'fgd.json').read_text())
data=json.loads((Path(sys.argv[1])/'mesh.json').read_text())
edge=sh.union_all([sh.LineString(line) for line in fgd['edge']])
walk=sh.union_all([sh.Polygon(p[0],p[1:]) for p in fgd['sidewalks']])
curb=sh.union_all([sh.LineString(line) for line in fgd['walk']])
meshes={}
for source,values in data['faces'].items():
    if source.endswith('center-line'):
        meshes.setdefault('center',[]).extend(values)
    k=source.split('-')[-1].split(':')[-1]
    if k=='joint': k='concrete'
    meshes.setdefault(k,[]).extend(values)
meshes={k:np.array(a) for k,a in meshes.items()}
def measure(x,z,w,h,center=False):
    box=sh.box(x-w,z-h,x+w,z+h)
    center_point=sh.Point(x,z)
    faces=sh.get_parts(sh.polygonize([sh.union_all([edge.intersection(box),box.boundary],grid_size=.00001)]))
    domain=next(g for g in faces if g.contains(center_point))
    # Match walk_faces.sidewalks' endpoint topology, then subtract the
    # saved walk faces. Do not derive the reference footprint from a mesh.
    road=sh.snap(domain,curb,.025).difference(walk)
    # The carriageway excludes the same openings used by the drain frames.
    for ring in data.get('drainCuts',[]):
        road=road.difference(sh.Polygon(ring))
    actual={}
    total={}
    for k,pos in meshes.items():
        mask=(pos[:,:,0].max(1)>x-w)&(pos[:,:,0].min(1)<x+w)&(pos[:,:,1].max(1)>z-h)&(pos[:,:,1].min(1)<z+h)
        tris=sh.polygons(pos[mask,:,:2])
        tris=tris[sh.area(tris)>1e-10]
        inside=sh.covers(box,tris)
        total[k]=sh.area(tris[inside]).sum()+sh.area(sh.intersection(tris[~inside],box)).sum()
        actual[k]=sh.union_all(tris).intersection(box)
    r,a,b=map(actual.get,['road','walk','concrete'])
    paved=sh.union_all([a,b])
    # Ignore only float32 seams. Include the beveled toe and joints in the footprint.
    def gap(u,v):return u.difference(v.buffer(.001)).area
    test={'overlap':r.intersection(paved).area,'roadDup':total['road']-r.area,
        'curbDup':total['concrete']-b.area,'curbInWalk':b.intersection(a).area,
        'roadMissing':gap(road,r),'walkMissing':gap(walk.intersection(domain),paved),
        'extraRoad':gap(r,road),'extraWalk':gap(paved,walk),
        'curbOff':gap(b,curb.buffer(data['width']+.001))}
    if center:
        def mid(u):
            points=sh.get_parts(curb.intersection(sh.LineString([(u,z-7),(u,z+7)])))
            assert len(points)==2
            return (u,sum(p.y for p in points)/2)
        line=sh.LineString([mid(x-w),mid(x+w)])
        marking=actual.get('center',actual['line']).intersection(line.buffer(3))
        test['noCenter']=int(marking.area==0)
        if marking.area:
            # Separate displacement from curvature. The local two-section
            # chord is independent of the fit across multiple road links.
            # Retain the 15 cm + 1 mm per side limit for straightness.
            corners=list(marking.minimum_rotated_rectangle.exterior.coords)
            sides=[sh.LineString(corners[i:i+2]) for i in range(4)]
            short=sorted(sides,key=lambda s:s.length)[:2]
            axis=sh.LineString([s.centroid for s in short])
            test['kink']=marking.difference(axis.buffer(.076,cap_style=3)).area
            # Independently require the stripe centre to agree with both
            # ordinary FGD cross-sections to within 1 cm, even in dash gaps.
            (a,b),(c,d)=axis.coords
            for u,v in line.coords:
                if abs(c-a)<1e-8 or abs(b+(d-b)*(u-a)/(c-a)-v)>.01:
                    test['centerOffset']=1
    return {k:round(float(v),5) for k,v in test.items()}
if __name__=='__main__':
    # Areas in m². Measure overlaps without buffering, and allow 1 mm
    # registration error only when comparing to the independently noded FGD.
    totals=Counter()
    failures=Counter()
    count=0
    for name,coords in dict(cross=(-119,-135,11,11),overview=(-217,-2,14,12,True),east=(-121,-2,14,12,True),west=(-314,-5,13,12),
                            inner=(-120,-46,12,12),inner2=(-120,-179,12,12),inner3=(-42,-134,10,10),branch=(-17,-44,15,10)).items():
        metrics=measure(*coords)
        totals.update(metrics)
        count+=1
        for k,v in metrics.items():
            # A 1 mm strip over one standard curb block is 0.0008 m².
            if v>.0008:
                failures[k]+=1
    print(json.dumps(dict(windows=count,errors=sum(failures.values()),byType=failures,
                          areaM2={k:round(v,5) for k,v in totals.items() if k!='noCenter'})))
