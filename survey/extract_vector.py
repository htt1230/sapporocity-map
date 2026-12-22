"""Rebuild vector.json from GSI Vector using Python 3.11+, mapbox-vector-tile 2.x, requests."""
from pathlib import Path
from datetime import date
import json, math, requests, mapbox_vector_tile
from shapely.geometry import LineString, Point
from shapely.ops import unary_union, substring

here = Path(__file__).resolve().parent
north = json.loads((here.parent / 'north-extension.json').read_text(encoding='utf8'))
angle = math.radians(json.loads((here.parent / 'junction.json').read_text(encoding='utf8')).get('bearing',6.3))
scale = north['metresPerPixel']
zoom, tx, ty = north['tile']
ox, oy = north['originPixel']
url = 'https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/16/{}/{}.pbf'

def model(x,y):
    e, s = (x-ox)*scale, (y-oy)*scale
    return (round(e*math.cos(angle)+s*math.sin(angle),3), round(s*math.cos(angle)-e*math.sin(angle),3))

def load(x,y):
    r=requests.get(url.format(x,y),timeout=20)
    r.raise_for_status()
    road=mapbox_vector_tile.decode(r.content,default_options={'y_coord_down':True})['road']
    k=256*2**(zoom-16)
    for f in road['features']:
        geometry=f['geometry']
        for line in ([geometry['coordinates']] if geometry['type']=='LineString' else geometry['coordinates']):
            yield f['properties'],LineString([model((x+i/road['extent'])*k-tx*256,(y+j/road['extent'])*k-ty*256) for i,j in line])

from collections import defaultdict
from heapq import heappop, heappush


def arterial_end(name):
    survey = json.loads(next(here.glob(f"sapporo/kita-ku/*/*-{name}-sections.json")).read_text(encoding="utf8"))
    z,x,y = survey["tileOrigin"]
    px,a,b,*_ = survey["sections"][-1]
    k = 2**(zoom-z)
    return model((k*x-tx)*256+k*px*(-1 if survey.get('westward') else 1),(k*y-ty)*256+k*(a+b)/2)

def route(network,start,end):
    near = lambda p: min(network,key=lambda q: math.dist(p,q))
    source,goal = near(start),near(end)
    queue,previous = [(0,source,None)],{}
    while queue:
        dist,node,parent = heappop(queue)
        if node in previous:
            continue
        previous[node] = parent
        if node == goal:
            path = []
            while node:
                path.append(node)
                node = previous[node]
            return path[::-1]
        for neighbor in network[node]:
            if neighbor not in previous:
                heappush(queue,(dist+math.dist(node,neighbor),neighbor,node))
    raise ValueError(('Disconnected',source,goal,len(previous),min(previous,key=lambda n: math.dist(goal,n))))

tiles = [(x,24041) for x in range(58500,58507)] + [(x,24040) for x in range(58502,58505)] + [(58505,24042)]
roads = [pair for tile in tiles for pair in load(*tile)]
network = defaultdict(set)
streets = defaultdict(set)
for props,line in roads:
    if not (2700 <= props['ftCode'] < 2800):
        continue
    for a,b in zip(line.coords,line.coords[1:]):
        if a == b:
            continue
        if props['ftCode'] == 2701:
            streets[a].add(b)
            streets[b].add(a)
        network[a].add(b)
        network[b].add(a)
junction = min((p for p in network if len(network[p])>=3),key=lambda p: math.dist(p,(0,-310)))
result = dict(north=route(network,(0,0),junction))
for name,sign in [('east',1),('west',-1)]:
    x,z = arterial_end(name)
    path = route(network,junction,(x,z))
    # Preserve actual T junctions. Only clip through roads with a continuing edge.
    for candidate in network[path[-1]]:
        if (candidate[0]-x)*sign >= 0 and (path[-1][0]-x)*sign < 0:
            a,b = path[-1]
            u,v = candidate
            path.append((x,round(b+(v-b)*(x-a)/(u-a),3)))
            break
    result[name] = path
    print(name,'desired',x,z)
for name,line in result.items():
    print(name,len(line),line[0],line[-1],round(LineString(line).length,1),max(map(lambda ab:math.dist(*ab),zip(line,line[1:]))))


def approach(dx,dz,length=120):
    # Follow the straight continuation through intersections, then clip at chainage.
    points = [result['north'][0]]
    travelled = 0
    while travelled < length:
        x,z = points[-1]
        def alignment(q):
            return ((q[0]-x)*dx+(q[1]-z)*dz)/math.dist((x,z),q)
        q = max(network[x,z]-set(points),key=alignment)
        if alignment(q) < 0.85:
            raise ValueError(('Check approach continuity',points,q))
        travelled += math.dist((x,z),q)
        points.append(q)
    line = substring(LineString(points),0,length)
    chord = LineString([points[0],line.coords[-1]])
    x,z = (b-a for a,b in zip(points[0],line.coords[-1]))
    print('arm',dx,dz,'degrees',math.degrees(math.atan2(dx*z-dz*x,dx*x+dz*z)),
          'offset',max(chord.distance(Point(p)) for p in line.coords),list(line.coords))
    return [(round(x,3),round(z,3)) for x,z in line.coords]

arms = [approach(x,z) for x,z in [(1,0),(0,1),(-1,0)]]
buffer = unary_union([LineString(line) for line in [*result.values(),*arms]]).buffer(65)
# Keep candidate outgoing tangents separate from the selected through route.
branches = {}
for name, path in result.items():
    main = set(path)
    branches[name] = []
    for p in path[1:-1]:
        for q in sorted(streets[p] - main):
            if math.dist(p,q) > 0.5:
                branches[name].append([p,q])
result['branches'] = branches
result['arms'] = [None,*arms]
background = []
for props,line in roads:
    if props['ftCode'] not in (2201,2411):
        continue
    inside = buffer.intersection(line)
    for part in getattr(inside,'geoms',[inside]):
        if part.geom_type=='LineString' and not part.is_empty:
            background.append([(round(x,3),round(z,3)) for x,z in part.coords])
result.update(background=background,metadata={
    'source':'国土地理院 地理院地図Vector（試験公開）を加工して作成',
    'url':url.replace('{}','{x}',1).replace('{}','{y}',1),
    'accessedDate':date.today().isoformat(),
    'tiles':tiles, 'layer':'road',
    'method':'2700番台の線から交点間の最短経路を抽出。西端は国道231号との接続点、東端は既存断面のX位置で線分を切断。東西分離区間は単一の中心線。backgroundは近傍65m以内の道路縁等（2201・2411）を切り出した照合用。道路縁は縁石位置や歩道幅を保証しない。',
    'coordinates':'north-extension.jsonのタイル原点と縮尺、junction.jsonの方位に基づくモデル平面 X,Z（m）。Z16、extent 4096、約0.109m刻み。地図情報レベル25000等を含み、位置精度は未検証。'
})
(here/'vector.json').write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
