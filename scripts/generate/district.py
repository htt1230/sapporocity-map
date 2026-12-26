"""Import a single census polygon and GSI roads, keeping source tiles outside the public site."""
from datetime import date
from pathlib import Path
import argparse
import json
import math
import statistics
import tempfile

import mapbox_vector_tile
import requests
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box
from shapely.ops import linemerge, substring, unary_union
from shapely import get_parts

ROOT = Path(__file__).resolve().parents[2]
GSI = 'https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/16/{}/{}.pbf'
CENSUS = 'https://geoshape.ex.nii.ac.jp/ka/topojson/2020/{}/r2ka{}.topojson'


def fetch(path, url, offline=False):
    if not path.exists():
        if offline:
            raise FileNotFoundError(f"Required tile or boundary missing from cache: {path}")
        response = requests.get(url, timeout=30)
        response.raise_for_status()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(response.content)
    return path.read_bytes()


def boundary(data, code):
    feature = next(g for g in data['objects']['town']['geometries'] if g['properties']['KEY_CODE'] == code)
    if feature['type'] != 'Polygon' or len(feature['arcs']) != 1 or 'transform' in data:
        raise ValueError('Expected one unquantized polygon without holes')
    ring = []
    for i in feature['arcs'][0]:
        points = data['arcs'][i if i >= 0 else ~i]
        ring.extend((points if i >= 0 else points[::-1])[:-1])
    return ring


def tile(lon, lat):
    return (lon+180)/360*65536, (1-math.asinh(math.tan(math.radians(lat)))/math.pi)*32768


class Projection:
    def __init__(self, origin):
        self.x, self.y = tile(*origin)
        self.scale = math.cos(math.radians(origin[1]))*2*math.pi*6378137/65536

    def local(self, x, y):
        return ((x-self.x)*self.scale, (y-self.y)*self.scale)

    def geo(self, p):
        x, y = self.x+p[0]/self.scale, self.y+p[1]/self.scale
        return [round(x*360/65536-180, 9), round(math.degrees(math.atan(math.sinh(math.pi*(1-y/32768)))), 9)]


def load(cache, ring, offline=False):
    projection = Projection(ring[0])
    zone = Polygon([projection.local(*tile(*p)) for p in ring])
    if not zone.is_valid:
        raise ValueError('Invalid area polygon')
    # Keep just enough context for width checks and the surveyed junction cut.
    window = zone.buffer(22)
    a, b, c, d = window.bounds
    X, Y = tile(*projection.geo((a,b)))
    R, B = tile(*projection.geo((c,d)))
    tiles, pieces, edges, snapped = [], [], [], {}
    def snap(p):
        # Buffered PBF lines duplicate neighbours. Quantization can move each
        # tile's interpolated seam position by a fraction of a grid cell.
        for existing in snapped:
            if math.dist(existing, p) <= 0.4:
                return existing
        snapped[p] = True
        return p

    for i in range(int(X), int(R)+1):
        for j in range(int(Y), int(B)+1):
            area = window.intersection(box(*projection.local(i,j), *projection.local(i+1,j+1)))
            if area.is_empty:
                continue
            tiles.append([16, i, j])
            raw = fetch(cache/f'{i}-{j}.pbf', GSI.format(i,j), offline)
            layer = mapbox_vector_tile.decode(raw, default_options={'y_coord_down':True})['road']
            n = layer['extent']
            for f in layer['features']:
                code = f['properties']['ftCode']
                if code not in (2201,2701):
                    continue
                g = f['geometry']
                for path in ([g['coordinates']] if g['type']=='LineString' else g['coordinates']):
                    line = LineString([projection.local(i+x/n,j+y/n) for x,y in path])
                    for part in get_parts(area.intersection(line)):
                        if part.geom_type != 'LineString' or part.length < 0.05:
                            continue
                        if code == 2201:
                            edges.append(part)
                        elif f['properties'].get('lvOrder',0) == 0:
                            pts = list(part.coords)
                            pts[0], pts[-1] = snap(pts[0]), snap(pts[-1])
                            if pts[0] != pts[-1]:
                                pieces.append(pts)
    network = linemerge(unary_union(MultiLineString(pieces)))
    return projection, zone, tiles, list(get_parts(network)), unary_union(edges)


def width(line, edges):
    samples = []
    for f in (.25,.35,.45,.55,.65,.75):
        s = line.length*f
        x,y = line.interpolate(s).coords[0]
        u,v = line.interpolate(s+.1).coords[0]
        nx,ny = (y-v)*120,(u-x)*120
        left,right = [Point(x,y).distance(edges.intersection(LineString([(x,y),(x+k*nx,y+k*ny)]))) for k in (-1,1)]
        if min(left,right) > .5 and 3 < left+right < 22:
            samples.append(left+right)
    return round(statistics.median(samples),2) if samples else None

def facing(line, zone, half):
    # Orthogonal projection of each polygon/strip intersection onto the centreline,
    # retaining disjoint intervals separately, including the opposite pavement.
    intervals, station = [], 0
    for p,q in zip(line.coords, list(line.coords)[1:]):
        segment = LineString([p,q])
        strip = segment.buffer(half, cap_style='flat')
        for part in get_parts(zone.intersection(strip)):
            if part.is_empty or part.geom_type != 'Polygon':
                continue
            s = [station+segment.project(Point(u)) for u in part.exterior.coords]
            intervals.append((min(s),max(s)))
        station += segment.length
    merged = []
    for a,b in sorted(intervals):
        if merged and a-merged[-1][1] < .001:
            merged[-1][1] = max(merged[-1][1],b)
        else:
            merged.append([a,b])
    for a,b in merged:
        # Ignore leakage of the census line into a continuation inside a junction.
        if (a < .01 or b > line.length-.01) and b-a < min(half, 3) and b-a < line.length-.01:
            continue
        yield 0 if a<half else a, line.length if line.length-b<half else b


def roads_for_area(projection, zone, lines, edges, survey):
    result, omitted = [], []
    for line in lines:
        # Canonical directions eastward or northward.
        a,b = line.coords[0],line.coords[-1]
        east = abs(b[0]-a[0]) > abs(b[1]-a[1])
        if (a[0]>b[0] if east else a[1]<b[1]):
            line = line.reverse()
        points = [projection.geo(q) for q in line.coords]
        key = 'gsi-'+'-'.join(str(round(u*1e6)) for p in [points[0],points[-1]] for u in p)
        edge_width = width(line,edges)
        total = round(edge_width*2)/2 if edge_width else 6
        left = right = 0
        car = total
        features = {}
        if survey:
            origin = Point(projection.local(*tile(*survey['origin'])))
            at_start = line.project(origin) < line.length/2
            if min(Point(line.coords[i]).distance(origin) for i in (0,-1)) < 3:
                arm = (1 if at_start else 3) if east else (0 if at_start else 2)
                m = survey['approaches'][arm]
                features['junction'] = dict(start=at_start,cross=m['crosswalk'],stop=m['stopLine'])
                car, left, right = m['carriageway'], m['sidewalkLeft'], m['sidewalkRight']
                if not at_start:
                    left, right = right, left
            elif total >= 14:
                car, left, right = survey['east' if east else 'north']
            if left+right:
                features['centerLine'] = True
        intervals = list(facing(line,zone,total/2))
        if not intervals and features.get('junction'):
            length = features['junction']['stop'][0]+.5
            intervals = [(0,length)] if at_start else [(line.length-length,line.length)]
            features['connector'] = True
        if not intervals:
            omitted.append((line,car,left,right))
        for i,(a,b) in enumerate(intervals):
            part = substring(line,a,b)
            if part.length < .05:
                continue
            road = dict(id=key+(f'-{i}' if i else ''),points=[projection.geo(q) for q in part.coords],
                        width=car,left=left,right=right,edgeWidth=edge_width,cutStart=a>0,
                        cutEnd=b<line.length,**features)
            result.append(road)
    nodes = {tuple(r['points'][i]) for r in result for i in (0,-1)}
    # Keep the bearing and cross section of excluded arms only at shared nodes.
    openings = []
    for line,car,left,right in omitted:
        for path, L, R in [(line,left,right),(line.reverse(),right,left)]:
            p = projection.geo(path.coords[0])
            if tuple(p) in nodes:
                openings.append(dict(node=p,direction=projection.geo(path.interpolate(1).coords[0]),
                                     width=car,left=L,right=R))
    return sorted(result,key=lambda r:r['id']), openings


def add_survey(roads, projection, survey):
    # Follow each marked route, maintaining the same dash phase and stations.
    station = {}
    for r in roads:
        if r.get('junction') and not r.get('connector'):
            station[tuple(r['points'][0 if r['junction']['start'] else -1])] = 0
    pending = [r for r in roads if r.get('centerLine') and not r.get('connector')]
    while pending:
        for r in pending:
            a,b = (tuple(r['points'][i]) for i in (0,-1))
            if a not in station and b not in station:
                continue
            line = LineString([projection.local(*tile(*p)) for p in r['points']])
            forward = a in station
            s = station[a if forward else b]
            station[b if forward else a] = s+line.length
            r['phase'] = round(-s if forward else (s+line.length-5),3)
            if forward:
                r['driveways'] = [[i,round(p-s,2),round(q-s,2)] for i,p,q in survey['driveways']
                                  if s < p < q < s+line.length]
            pending.remove(r)
            break
        else:
            break


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--code',default='01102160702')
    parser.add_argument('--cache',type=Path,default=Path(tempfile.gettempdir())/'aokan-district')
    parser.add_argument('--output',type=Path)
    parser.add_argument('--boundary',type=Path,help='Optional editor JSON or GeoJSON polygon override')
    parser.add_argument('--offline', action='store_true')
    args = parser.parse_args()
    code = args.code
    if not code.isdigit() or len(code)!=11:
        parser.error('Invalid census key')
    url = CENSUS.format(code[:2],code[:5])
    if args.boundary:
        patch = json.loads(args.boundary.read_text(encoding='utf-8-sig'))
        if patch.get('type') == 'FeatureCollection':
            patch = next(f for f in patch['features'] if f['properties'].get('role')=='boundary')
        if patch.get('type') == 'Feature':
            patch = patch['geometry']
        if patch.get('type') == 'Polygon':
            if len(patch['coordinates'])!=1:
                parser.error('Only single-ring polygons are supported')
            ring = patch['coordinates'][0]
        else:
            ring = patch['boundary']
        if ring[0] == ring[-1]:
            ring = ring[:-1]
    else:
        raw = fetch(args.cache/f'r2ka{code[:5]}.topojson',url,args.offline)
        ring = boundary(json.loads(raw),code)
    projection,zone,tiles,lines,edges = load(args.cache, ring,args.offline)
    survey = None
    config = Path(__file__).with_name(f'{code}.json')
    if config.exists():
        survey = json.loads(config.read_text(encoding='utf8'))
        site = json.loads((ROOT/'survey'/survey['file']).read_text(encoding='utf8'))
        survey.update(origin=site['coordinates'][::-1],approaches=site['measurements']['approaches'])
        survey['driveways'] = json.loads((ROOT/survey['northProfile']).read_text(encoding='utf8'))['driveways']
    roads, openings = roads_for_area(projection,zone,lines,edges,survey)
    if survey:
        add_survey(roads,projection,survey)
    if not roads or len({r['id'] for r in roads}) != len(roads):
        raise ValueError('Check network coverage and unique IDs')
    out = args.output or ROOT/'data/areas'/(survey['folder'] if survey else code)/'roads.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    result = dict(code=code,boundary=ring,roads=roads,openings=openings,sources=dict(
        census=url,vector=GSI.replace('{}','{x}',1).replace('{}','{y}',1),tiles=tiles,
        layer='road',centerline=2701,edge=2201,survey=survey and survey['file'],
        generated=date.today().isoformat()))
    if args.boundary:
        result['sources']['boundaryOverride'] = args.boundary.name
    out.write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(out,len(roads),'roads',sum(bool(r.get('connector')) for r in roads),'junction cuts')


if __name__ == '__main__':
    main()
