"""Build sidewalk faces from the two surveyed boundary classes."""
import math

import shapely as sh
from shapely.geometry import LineString


def sidewalks(road, lot_edge, curb_edge, window):
    # End caps close a recorded curb to its own verge. They do not connect
    # successive curb endpoints across a driveway or a missing stretch.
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
    cutters=sh.union_all([curb_edge,*caps])
    verge=sh.snap(road.boundary,cutters,.025)
    network=sh.union_all([verge,cutters],grid_size=.00001)
    faces,cuts,dangles,invalid=sh.polygonize_full([network])
    walks=[]
    for face in sh.get_parts(faces):
        if not face.is_valid or not road.covers(face.representative_point()):
            continue
        inner=face.boundary.intersection(curb_edge.buffer(.002)).length
        outer=face.boundary.intersection(lot_edge.buffer(.025)).length
        # The road face has a large area per metre of curb. A sidewalk
        # face has both recorded borders and an effective width <= 5 m.
        if min(inner,outer)>.3 and face.area/min(inner,outer)<=5:
            walks.append(face)
    unresolved=sh.union_all([cuts,dangles,invalid]).intersection(curb_edge.buffer(.003))
    return walks,unresolved

