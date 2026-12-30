"""Survey + active neighbouring owners. Reject unclassified railway conflicts."""
from collections import Counter
import math
import shapely as sh
from shapely.geometry import Point,LineString,Polygon

def validate(code,record,coverage,retained):
    from stage_faces import prior_coverage
    previous=prior_coverage(code)
    if previous is not None:
        if previous.intersection(coverage).area>1e-5:raise ValueError('Rail district overlaps earlier owners')
        coverage=coverage.union(previous)
    for r in retained:
        if Polygon(r[0],r[1:]).difference(coverage.buffer(.00005)).area>1e-5:raise ValueError('Uncovered road cap')
    items=record['features']
    kinds=Counter(o['kind'] for o in items)
    def rows(k):return [o for o in items if o['kind']==k]
    def point(o):return Point(o['points'][0])
    tracks=[LineString(o['points']) for o in rows('track')]
    gauge=record['gauge']
    def height(x):
        knots=record['heightProfile']
        for (a,y),(b,z) in zip(knots,knots[1:]):
            if a<=x<=b:return y+(z-y)*(x-a)/(b-a)
        raise ValueError('Incomplete vertical profile')
    if not tracks or len({o['id'] for o in items})!=len(items) or gauge<=0:raise ValueError('Missing tracks or duplicate IDs')
    errors=[]
    for i,line in enumerate(tracks):
        if not rows('track')[i]['sources'] or not line.is_simple or not line.is_valid:errors.append(['line',i])
        if any(line.distance(t)<gauge+1 for t in tracks[:i]):errors.append(['clearance',i])
        if len(tracks)==2:
            for p in sh.get_parts(sh.extract_unique_points(line)):
                if p.distance(tracks[1-i])>6:errors.append(['separation',i,p.wkt]);break
        for part in sh.get_parts(line.intersection(coverage)):
            if part.is_empty:continue
            center=part.centroid
            bridge=any(LineString(o['points']).distance(center)<12 and height(center.x)>5 for o in rows('bridge'))
            deck=any(o['type']=='gated' and abs(part.length-o['width'])<.15 and
                     abs(line.project(center)-line.project(point(o)))<.25 and
                     max(height(x) for x,z in part.coords)<.05 for o in rows('crossing'))
            if not (bridge or deck):errors.append(['road conflict',i,center.wkt])
    for o in rows('crossing'):
        children=Counter(c['kind'] for c in items if c.get('parent')==o['id'])
        if children['warning']!=2 or children['arm']!=(2 if o['type']=='gated' else 0):errors.append(['equipment',o['id']])
        if max(point(o).distance(t) for t in tracks)>4:errors.append(['crossing',o['id']])
    for o in rows('platform'):
        t=tracks[-1 if o['side']>0 else 0]
        a,b=[t.project(Point(p)) for p in o['points']]
        if b-a<o['width'] or o['height']<=0 or any(t.distance(Point(p))>4 for p in o['points']):
            errors.append(['platform',o['id']])
    for o in rows('station'):
        if not o.get('apron') or point(o).distance(coverage)>16:errors.append(['station access',o['id']])
    for o in rows('passage'):
        if o['height']-1.53<=6.47:errors.append(['overhead clearance',o['id']])
    for a,b in zip(rows('mast'),rows('mast')[1:]):
        if not 1<point(a).distance(point(b))<65:errors.append(['suspension',a['id']])
    print(dict(rail=kinds,errors=len(errors),examples=errors[:4]),flush=True)
    if errors:raise ValueError('Rail validation failed')
