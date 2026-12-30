"""Build sidewalk faces from the two surveyed boundary classes."""
import math

import shapely as sh
from shapely.geometry import LineString


def sidewalks(road, lot_edge, curb_edge, window, axes=None, split_frontage=False):
    # End caps close a recorded curb to its own verge. They do not connect
    # successive curb endpoints across a driveway or a missing stretch.
    # Use floating precision for ray tests (a snapped endpoint may otherwise
    # spuriously cross its own source), grid precision for polygonisation.
    road,lot_edge,curb_edge=(sh.set_precision(g,0) for g in (road,lot_edge,curb_edge))
    curb_edge = sh.line_merge(curb_edge.intersection(road.buffer(.012)))
    caps = []
    for line in sh.get_parts(curb_edge):
        if line.geom_type != 'LineString' or line.length < .1 or line.is_ring:
            continue
        for distance, inward in ((0, .3), (line.length, line.length-.3)):
            end, near = [line.interpolate(d) for d in (distance, inward)]
            if end.distance(road.boundary)<.025: continue
            dx, dy = end.x-near.x, end.y-near.y
            length = math.hypot(dx,dy)
            if not length: continue
            hits = []
            for sign in (-1,1):
                ray = LineString([end,(end.x-sign*5*dy/length,end.y+sign*5*dx/length)])
                for hit in sh.get_parts(ray.intersection(lot_edge)):
                    if hit.geom_type=='Point' and end.distance(hit)>.025:
                        cap=LineString([end,hit])
                        if road.buffer(.012).covers(cap) and not cap.crosses(curb_edge):
                            hits.append(cap)
            if hits: caps.append(min(hits,key=lambda cap:cap.length))
    # Split the containing line at each end cap, avoiding floating-point
    # near misses on the boundaries and rounding only the topology input.
    if split_frontage:
        # A continuous kerb can span several RdEdg islands at a driveway.
        # Partition with frontage normals; retain ONLY cells with both surveyed
        # borders and no road axis. Never infer a curb across the gap.
        tree=sh.STRtree(sh.get_parts(curb_edge))
        for p in sh.extract_unique_points(road.boundary).geoms:
            match=tree.nearest(p)
            if match is None:continue
            bridge=sh.shortest_line(p,tree.geometries[match])
            if .025<bridge.length<6 and road.covers(bridge) and not bridge.intersects(axes):
                caps.append(bridge)
    cutters=sh.union_all([curb_edge,*caps])
    verge=sh.snap(road.boundary,cutters,.025)
    network=sh.union_all([verge,cutters],grid_size=.00001)
    faces,cuts,dangles,invalid=sh.polygonize_full([network])
    walks=[]
    curb_band=curb_edge.buffer(.002)
    lot_band=lot_edge.buffer(.025)
    for face in sh.get_parts(faces):
        if not face.is_valid or not road.covers(face.representative_point()):
            continue
        inner=face.boundary.intersection(curb_band).length
        outer=face.boundary.intersection(lot_band).length
        # The road face has a large area per metre of curb. A sidewalk
        # face has both recorded borders and an effective width <= 5 m.
        if axes is not None and face.intersection(axes).length>.05:continue
        # Wide sidewalks with two nearly parallel recorded sides: the two
        # lines, not a nominal 5 m width, define the boundary. Require
        # matching frontages and a narrow strip outside the route graph.
        paired=(axes is not None and min(inner,outer)>.9*max(inner,outer)
                and min(inner,outer)>10 and face.buffer(-3).is_empty)
        if min(inner,outer)>.3 and (paired or face.area/min(inner,outer)<=5 or (axes is not None and face.area/max(inner,outer)<5 and face.buffer(-4).is_empty)):
            walks.append(face)
    unresolved=sh.union_all([cuts,dangles,invalid]).intersection(curb_edge.buffer(.003))
    return walks,unresolved


# Single publication format for both district entry points. Topology is
# computed in metres; the supplied source lines remain immutable.
def paired_access(u,v,edge,front):
    """Two parcel returns bounding a narrow access, with one surveyed
    continuous curb. The medial road graph need not include footpaths."""
    from shapely.geometry import Point
    gap=LineString([u,v])
    if not (1<gap.length<=4 and .75*front.length<=gap.length<=1.3*front.length):return False
    if gap.crosses(edge) or gap.intersection(edge).length>.001:return False
    if gap.distance(front)<.3:return False
    # Require an outward branch of the lot line at *each* jamb. Reject
    # a lone nearby segment, fork, return towards the curb or diverging arms.
    arms=[]
    for p in (u,v):
        center=Point(p)
        if center.distance(edge)>.00002:return False
        ends=[]
        for piece in sh.get_parts(edge.intersection(center.buffer(.8))):
            if piece.geom_type!='LineString' or piece.distance(center)>.00002:continue
            for q in (piece.coords[0],piece.coords[-1]):
                if math.dist(p,q)<.78:continue
                if Point(q).distance(front)<center.distance(front)+.4:continue
                ends.append((q[0]-p[0],q[1]-p[1]))
        if len(ends)!=1:return False
        arms.append(ends[0])
    a,b=arms
    return a[0]*b[0]+a[1]*b[1]>.90*math.hypot(*a)*math.hypot(*b)


def restore_frontages(walk_union,walk,domain,outer,road,axes,report):
    """A medial-axis branch through a continuous RdCompt does not end a walk.
    Reuse measured end sections on both sides; never join separate curb lines."""
    from shapely.geometry import Point,Polygon
    from shapely.ops import substring
    if walk_union.is_empty:return walk_union
    sw=sh.set_precision(walk_union,0)
    raw=sh.set_precision(walk,0)
    edge=sh.set_precision(outer,0)
    lines=list(sh.get_parts(sh.line_merge(raw)))
    loops=[list(r.coords)[:-1] for p in sh.get_parts(sw) for r in [p.exterior,*p.interiors]]
    def anchors(end,line):
        for ring in loops:
            for i,p in enumerate(ring):
                if math.dist(end,p)>.026:continue
                for q in (ring[i-1],ring[(i+1)%len(ring)]):
                    if .3<math.dist(p,q)<8 and line.distance(Point(q))>.25 and (edge.distance(Point(q))<.025 or (domain.boundary.distance(Point(q))<.0001 and edge.distance(Point(q))<.1)):
                        yield p,q
    missing=sh.line_merge(raw.intersection(domain).difference(sw.boundary.buffer(.025)))
    outside=sh.set_precision(road.boundary,0)
    def back_path(u,v):
        # Follow the same surveyed perimeter, including actual bends.
        for path in sh.get_parts(outside):
            if max(path.distance(Point(p)) for p in (u,v))>.1:continue
            a,b=[path.project(Point(p)) for p in (u,v)]
            arc=substring(path,a,b)
            if arc.length<=math.dist(u,v)*1.1:
                return [v,*list(arc.coords)[1:-1][::-1],u]
        return None
    for segment in sh.get_parts(missing):
        if segment.length<.05:continue
        # Restore only an interval of ONE measured trace.
        matches=[l for l in lines if l.distance(segment.centroid)<segment.length and
                 all(l.distance(Point(q))<.0001 for q in segment.coords)]
        if len(matches)!=1:continue
        # An inside diagonal that disappeared in union_all can leave a
        # triangular road cell on the wrong side of a surveyed bend.
        if sw.covers(segment):
            from shapely.ops import split
            vertices=[p for ring in loops for p in ring]
            a,b=[min(vertices,key=lambda p:math.dist(p,q)) for q in (segment.coords[0],segment.coords[-1])]
            # The lot end of a return can fall inside a long, straight
            # RdEdg segment. Polygon union removes that collinear vertex.
            # Insert it only at the measured intersection on this same line.
            for i,p in enumerate((a,b)):
                q=segment.coords[0 if not i else -1]
                if math.dist(p,q)<.05:continue
                hits=[pt for pt in sh.get_parts(matches[0].intersection(edge))
                      if pt.geom_type=='Point' and pt.distance(Point(q))<.05
                      and pt.distance(sw.boundary)<.00002]
                if len(hits)!=1:continue
                cutpoint=hits[0].coords[0]
                sw=sh.snap(sw,hits[0],.00002)
                if i:a,b=a,cutpoint
                else:a,b=cutpoint,b
            if max(math.dist(a,segment.coords[0]),math.dist(b,segment.coords[-1]))<.05:
                cut=substring(matches[0],matches[0].project(Point(a)),matches[0].project(Point(b)))
                chord=LineString([a,*list(cut.coords)[1:-1],b])
                cells=split(sw,chord)
                ends=[p for p in sh.get_parts(cells) if len(p.exterior.coords)==4 and
                    p.boundary.intersection(chord).length>=segment.length and
                    p.boundary.intersection(edge.buffer(.025)).length>.3 and
                    p.boundary.difference(chord.buffer(.025)).intersection(raw.buffer(.025)).length<.1]
                if len(ends)==1 and not ends[0].intersects(axes):
                    sw=sw.difference(ends[0])
                    report.append(dict(reason='merged-tip',trace=list(chord.coords)))
                    continue
        line=matches[0]
        caps=[list(anchors(p,line)) for p in (segment.coords[0],segment.coords[-1])]
        if any(len(c)!=1 for c in caps):continue
        (a,u),(b,v)=[c[0] for c in caps]
        front=substring(line,line.project(Point(a)),line.project(Point(b)))
        if abs(front.length-segment.length)>.06:continue
        def side(q):return (b[0]-a[0])*(q[1]-a[1])-(b[1]-a[1])*(q[0]-a[0])
        if side(u)*side(v)<=0:continue
        if max(math.dist(a,u),math.dist(b,v))>1.65*min(math.dist(a,u),math.dist(b,v)):continue
        # Follow a recorded parcel edge where one exists. At an opening,
        # require a transverse access axis and matching, measured returns.
        back=back_path(u,v)
        why='measured-frontage'
        if not back:
            back=[v,u]
            if front.length>12:continue
            if any(edge.distance(Point(x))>.025 for x in [u,v]):continue
            # Curved returns fan out. The aperture must be bounded by
            # two measured cross sections and a transverse intersection.
            if math.dist(u,v)>front.length+math.dist(a,u)+math.dist(b,v):continue
            if axes.intersects(front):why='access-crossing'
            elif paired_access(u,v,edge,front):why='paired-access'
            else:continue
        pts=[a,*list(front.coords)[1:-1],b,*back]
        poly=Polygon(pts)
        if not poly.is_valid or poly.area<.1 or sw.intersection(poly).area>.0001:continue
        if why=='paired-access' and (poly.intersects(axes) or poly.difference(domain).area>.0001):continue
        if poly.difference(road).area>.0001:continue
        if raw.difference(line).intersection(poly.buffer(-.025)).length>.01:continue
        sw=sw.union(poly.intersection(domain))
        report.append(dict(reason=why,trace=list(front.coords),returns=[u,v]))
    return sh.set_precision(sw,.00001)

def classify_gaps(output,gaps,gardens):
    from shapely.geometry import Polygon,Point
    domain=sh.union_all([Polygon(r[0],r[1:]) for k in ('carriageways','sidewalks','medians') for r in output[k]])
    pending=[]
    for l in gaps:
        paths=[fid for fid,pts in gardens if any(Point(p).distance(LineString(pts))<.025 for p in l.coords)]
        if l.disjoint(domain):reason='outside-domain'
        elif all(any(Point(p).distance(LineString(pts))<.025 for _,pts in gardens) for p in l.coords):
            reason='garden-path-opening'
        else:
            pending.append(list(l.coords))
            continue
        output['boundaryReview'].append(dict(reason=reason,trace=list(l.coords),sources=paths))
    output['unresolved']['selectionGaps']=pending

def district_faces(output, road, outer, walk, median, window, axes, previous=None, district=None):
    from shapely.geometry import mapping
    def parts(g):
        return [p for p in sh.get_parts(g) if p.geom_type=='Polygon' and p.area>0]
    # Noding uses a 10 µm grid. Its intersection with a long oblique
    # edge may round to either side. Write the actual cut station on the
    # owning edge, shared across every touching ring, at full precision.
    from functools import lru_cache
    owner=previous.boundary if previous is not None else None
    @lru_cache(None)
    def station(x,y):
        if owner is None:return x,y
        p=sh.Point(x,y)
        if not sh.dwithin(p,owner,.000015):return x,y
        return tuple(sh.shortest_line(p,owner).coords[-1])
    def rings(g):
        if not g.is_valid:raise ValueError(sh.is_valid_reason(g))
        return [[station(*p) for p in path] for path in mapping(g)['coordinates']]
    def lines(g):
        return [list(p.coords) for p in sh.get_parts(sh.line_merge(g)) if p.length>0]
    def grid(g):
        return sh.set_precision(g,.00001)
    road, outer, walk, median = map(grid,(road,outer,walk,median))

    # Restrict ownership to the registered routes. The envelope cuts the
    # surveyed network at its mouths, never offsets the carriageway edges.
    # Never cut at an internal through station: buffering two flat caps at
    # an angle removes a wedge of actual roadway between their normals.
    through=sh.line_merge(axes)
    ownership=grid(through.buffer(12,cap_style='flat',join_style='mitre'))
    scope=road.intersection(ownership)
    # Flat ownership caps may sever a narrow connecting street or a
    # cul-de-sac. Retain only bounded FGD remnants inside this district
    # that actually touch a registered endpoint. No proximity bridging.
    retained=[]
    if district is not None:
        for p in parts(road.difference(ownership)):
            if not district.contains(p) or not sh.dwithin(p,axes,.00002):continue
            if p.boundary.intersection(scope.boundary).length<=.01:continue
            if p.boundary.difference(outer.buffer(.00005)).difference(ownership.buffer(.00005)).length>.001:continue
            retained.append(p)
        if retained:scope=grid(sh.union_all([scope,*retained]))
    output['retainedCaps']=[rings(p) for p in retained]
    # Give each surveyed square metre one owner before any triangulation.
    # The prior coverage is made from actual faces, not administrative boxes.
    domain=scope if previous is None else scope.difference(grid(previous))
    if domain.is_empty or not domain.is_valid:
        raise ValueError('No surveyed road face for registered axes')
    # Node boundary cuts before closing faces so a curb running beyond a
    # district cannot leave the entire in-district chain dangling.
    walks,unresolved=sidewalks(road,outer,walk,window,axes)
    # Secondary cuts resolve partial polygons ending on a viewport or
    # registered mouth. They cannot overwrite already classified lots.
    partial,unresolved=sidewalks(road,outer,walk,window,axes,True)
    fixed=sh.union_all(walks)
    walks.extend(p for p in partial if fixed.intersection(p).area<.00001)
    # Close islands BEFORE district clipping. A cut across an existing
    # median must not convert the entire in-district island to asphalt.
    med_net=median
    islands,cut,dangle,invalid=sh.polygonize_full([med_net])
    if not invalid.is_empty: raise ValueError('Invalid median')
    med=sh.union_all([p for p in parts(islands) if road.covers(p)]).intersection(domain)
    med=sh.union_all(parts(med))
    walk_union=sh.union_all([grid(p) for p in walks]).intersection(domain).difference(med)
    walk_union=sh.union_all(parts(walk_union))
    report=output['boundaryReview']=[]
    walk_union=restore_frontages(walk_union,walk,domain,outer,road,axes,report)
    # When two surveyed lines coincide at a taper, digitisation can
    # leave a disconnected sub-centimetre triangle between their chords.
    # Require both source bands and the original endpoint, not area alone.
    keep=[]
    for p in parts(walk_union):
        if (len(p.exterior.coords)==4 and p.area<.01 and not p.interiors and
            outer.distance(p)<.001 and outer.buffer(.025).covers(p) and walk.buffer(.025).covers(p)):
            report.append(dict(reason='coincident-tip',trace=list(p.exterior.coords)))
        else:keep.append(p)
    if len(keep)!=len(parts(walk_union)):walk_union=sh.union_all(keep)
    pavement=sh.union_all(parts(domain.difference(walk_union).difference(med)))
    # A large unclosed block or incorrectly selected lot must not become asphalt.
    if not pavement.is_valid or not walk_union.is_valid or axes.difference(scope.buffer(.05)).length>.05:
        raise ValueError('Broken FGD ownership / road selection')
    if walk.intersection(domain).length>1 and walk_union.is_empty:
        raise ValueError('Missing walk faces')
    issues=lines(unresolved.intersection(domain).difference(walk_union.boundary.buffer(.025)))
    # Tag only actual road-facing segments, never an artificial clipping seam.
    def marked(poly):
        boundary=pavement.boundary
        shared=poly.boundary.intersection(boundary)
        flags=[]
        for ring in [poly.exterior,*poly.interiors]:
            pts=list(ring.coords)
            flags.append([int(sh.dwithin(sh.Point((a[0]+b[0])/2,(a[1]+b[1])/2),shared,.00002))
                          for a,b in zip(pts,pts[1:])])
        return flags
    sw=parts(walk_union)
    mids=parts(med)
    # Record uncovered traces; they are not evidence that the walk ends.
    lost=walk.intersection(domain)
    if sw:lost=lost.difference(walk_union.boundary.buffer(.025))
    coincident=[]
    remaining=[]
    for line in lines(lost):
        l=LineString(line)
        if outer.buffer(.025).covers(l) and min(outer.distance(sh.Point(p)) for p in line)<.001:
            coincident.append(dict(reason='coincident-lot',trace=line))
        else:remaining.append(line)
    report.extend(coincident)
    output.update(surfaceVersion=1,sidewalks=[rings(p) for p in sw],
                  carriageways=[rings(p) for p in parts(pavement)],
                  medians=[rings(p) for p in mids],median=lines(median),
                  curbEdges=[marked(p) for p in sw],medianEdges=[marked(p) for p in mids],
                  unresolved={'walk':issues,'missing':remaining,'median':lines(sh.union_all([cut,dangle]).intersection(domain))})
    return walks,unresolved

def extraction_window(zone,outer):
    # A rectangular envelope may extend well beyond a buffered source
    # query. Never polygonize across an unobserved corner of that box.
    band=zone.buffer(32)
    rect=band.envelope
    _,cuts,dangles,_,_=select_road(outer.intersection(rect),rect)
    if not cuts.is_empty or not dangles.is_empty:
        _,a,b,_,_=select_road(outer.intersection(band),band)
        if a.length+b.length<cuts.length+dangles.length:return band
    return rect

def garden_mouths(outer,loose,near):
    """Separate a garden entrance only where both jambs are sourced in XML."""
    from pathlib import Path
    import json
    file=Path('survey/derived/face-candidates/issue-xml.json')
    if not file.exists():return []
    jambs={}
    for _,kind,fid,line in json.loads(file.read_text(encoding='utf8')):
        if kind!='庭園路等' or len(line)<2:continue
        for l in (line,line[::-1]):
            key=tuple(l[0])
            v=LineString(l).interpolate(.25)
            jambs.setdefault(key,[]).append((v.x-key[0],v.y-key[1]))
    def side(p):
        return [v for key,rows in jambs.items() if math.dist(p,key)<=.00001 for v in rows]
    links=[]
    for p,q in near.items():
        if not q or q<=p or near[q]!=p or len(side(p))!=1 or len(side(q))!=1:continue
        d=math.dist(p,q)
        if d<8 or any(min(math.dist(r,p),math.dist(r,q))<1.8*d for r in loose if r not in (p,q)):continue
        dx,dy=(q[0]-p[0])/d,(q[1]-p[1])/d
        a,b=side(p)[0],side(q)[0]
        # Both path edges must depart to the same side, normal to the cut.
        if min(math.hypot(*a),math.hypot(*b))<.2 or a[0]*b[0]+a[1]*b[1]<=0:continue
        if any(abs(dx*x+dy*y)>.12*math.hypot(x,y) for x,y in (a,b)):continue
        cut=LineString([p,q])
        if not cut.relate_pattern(outer,'FF*******'):continue
        # At least one continuing street edge and no reversing edge.
        dots=[]
        for l in sh.get_parts(outer):
            for start,dist in [(tuple(l.coords[0]),.25),(tuple(l.coords[-1]),-.25)]:
                if start not in (p,q):continue
                v=l.interpolate(dist)
                x,y=v.x-start[0],v.y-start[1]
                dots.append((dx*x+dy*y)*(1 if start==q else -1)/max(math.hypot(x,y),1e-8))
        if len(dots)==2 and min(dots)>.7 and max(dots)>.98:links.append(cut)
    return links


def select_road(outer,window,axes=None):
    from collections import Counter
    from shapely.geometry import Point
    ends=Counter(p for l in sh.get_parts(outer) for p in [l.coords[0],l.coords[-1]])
    loose=[p for p,n in ends.items() if n==1 and window.boundary.distance(Point(p))>.01]
    near={p:min((q for q in loose if q!=p),key=lambda q:math.dist(p,q),default=None) for p in loose}
    gaps=[LineString([p,q]) for p,q in near.items() if q and p<q and near[q]==p and math.dist(p,q)<8]
    paired={p for l in gaps for p in l.coords}
    unresolved=[p for p in loose if p not in paired]
    partners={p:min((q for q in unresolved if q!=p),key=lambda q:math.dist(p,q),default=None) for p in unresolved}
    gaps.extend(garden_mouths(outer,unresolved,partners))
    net=sh.union_all([outer,window.boundary,*gaps],grid_size=.00001)
    faces,cuts,dangles,invalid=sh.polygonize_full([net])
    road=max(sh.get_parts(faces),key=lambda p:p.length if axes is None else p.intersection(axes).length)
    return road,cuts,dangles,invalid,gaps

def registered_axes(base):
    """Use the same legacy ownership and cut stations as buildRoads."""
    import json, subprocess
    script="""
import fs from 'node:fs'
import {loadNetwork} from './src/world.js'
import {areaId} from './src/area.js'
import {prepareConnections} from './src/generators/connections.js'
import {local} from './src/geo.js'
globalThis.fetch=async url=>({ok:true,json:async()=>JSON.parse(fs.readFileSync(url))})
const base=JSON.parse(fs.readFileSync(0,'utf8')),data=await loadNetwork()
if(base.code===areaId)prepareConnections(base,data)
const c=data.connections
const axes=[]
for(const r of base.roads){
  if(c?.owned.has(r.id)||c?.inherited.has(r.id))continue
  const p=r.points.map(local),cut=c?.cuts.get(r.id)
  if(cut)p[p.length-1]=cut.axis.point(cut.axis.length)
  axes.push(p)
}
console.log(JSON.stringify(axes))
"""
    result=subprocess.run(['node','--input-type=module','-e',script],input=json.dumps(base),capture_output=True,text=True)
    if result.returncode:raise ValueError(result.stderr[:500])
    return sh.union_all([LineString(l) for l in json.loads(result.stdout)])
