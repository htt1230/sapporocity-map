"""Build a residential profile layer from PLATEAU CityGML, BldA and GSI ortho tiles."""
import json
import math
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree as ET

from shapely import STRtree
from shapely.geometry import Polygon, Point, LineString, shape
from PIL import Image
from statistics import median
from shapely.geometry.polygon import orient
from shapely.ops import nearest_points, unary_union

S = 256 * 2**18
OX, OY = 234021*256 + 280.0364, 96165*256 + 833.1226
C, R = math.cos(math.radians(6.3)), math.sin(math.radians(6.3))

def local(lon, lat):
    x = ((lon/360 + .5)*S - OX)*.4357
    z = ((.5 - math.asinh(math.tan(math.radians(lat)))/(2*math.pi))*S - OY)*.4357
    return x*C + z*R, z*C - x*R


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def models(folder, boundary):
    for path in sorted(folder.glob("*_bldg_6697_op.gml")):
        for _, obj in ET.iterparse(path):
            if not obj.tag.endswith("}cityObjectMember"):
                continue
            b = obj.find("{*}Building")
            if b is not None:
                raw = b.findtext(".//{*}lod0RoofEdge//{*}posList")
                if raw:
                    coords = list(map(float, raw.split()))
                    ring = [(lon, lat) for lat, lon in zip(coords[::3], coords[1::3])]
                    if boundary.contains(Point(ring[0])) or boundary.contains(Polygon(ring).centroid):
                        poly = Polygon([local(*p) for p in ring]).buffer(0)
                        if not poly.is_empty and poly.geom_type == "Polygon":
                            attrs = [b.findtext("{*}"+key) for key in ("usage","storeysAboveGround","measuredHeight","yearOfConstruction")]
                            yield poly, b.get("{http://www.opengis.net/gml}id"), attrs
            obj.clear()


def collect(area, folder):
    release = area/"releases"/read_json(area/"current.json")["release"]
    boundary = shape(read_json(area/"boundary.geojson")["geometry"])
    base = read_json(release/"roads.json")
    roads = unary_union([LineString([local(*p) for p in r["points"]]) for r in base["roads"]])
    fgd = read_json(release/"fgd.json")
    footprints = [Polygon(r[0], r[1:]).buffer(0) for r in fgd["buildings"]]
    return roads, footprints, list(models(folder, boundary))


def matches(footprints, items):
    tree = STRtree(footprints)
    used = set()
    for p, uid, (usage, floors, height, year) in items:
        if usage not in ("411","412"):
            continue
        def iou(i):
            a = footprints[i].intersection(p).area
            return a/(footprints[i].area + p.area - a)
        candidates = [int(i) for i in tree.query(p) if i not in used]
        i = max(candidates, key=iou, default=None)
        if i is None or iou(i) < .42:
            print("unmatched", p.centroid, p.area, i, iou(i) if i is not None else 0)
            continue
        used.add(i)
        yield i, p, uid, usage, int(floors), float(height) if height else 0, year, iou(i)

def roof_sampler(folder):
    tiles = {}
    def sample(p):
        # The roof centre avoids most shadows, cars, vegetation and borders.
        inside = p.buffer(-1.25)
        x0, z0, x1, z1 = p.bounds
        samples = []
        for x in range(math.ceil(x0), math.ceil(x1)):
            for z in range(math.ceil(z0), math.ceil(z1)):
                if not inside.contains(Point(x,z)):
                    continue
                u = int(OX+(x*C-z*R)/.4357)
                v = int(OY+(x*R+z*C)/.4357)
                key = (u//256, v//256)
                if key not in tiles:
                    with Image.open(folder/f"{key[0]}-{key[1]}.jpg") as tile:
                        tiles[key] = tile.convert("RGB")
                samples.append(tiles[key].getpixel((u%256,v%256)))
        if len(samples) < 4:
            return None
        return "#" + "".join(f"{round(median(channel)):02x}" for channel in zip(*samples))
    return sample


def frontage(ring, roads):
    def cost(i):
        a, b = ring[i:i+2]
        wall = LineString([a,b])
        m = wall.centroid
        q = nearest_points(m, roads)[1]
        dx, dz = b[0]-a[0], b[1]-a[1]
        dist = m.distance(q)
        facing = ((q.x-m.x)*dz - (q.y-m.y)*dx) / max(.001, wall.length*dist)
        return dist + (1-facing)*15 - min(wall.length,10)*.45 + (25 if wall.length < 3 else 0)
    return min(range(len(ring)-1), key=cost)


def entry(ring, front, edges):
    a, b = ring[front:front+2]
    length = math.dist(a, b)
    dx, dz = (b[0]-a[0])/length, (b[1]-a[1])/length
    bays = max(1, round(length/3.25))
    def depth(bay):
        offsets = []
        for side in (-.85, 0, .85):
            u = (bay+.5)*length/bays + side
            x,z = a[0]+dx*u, a[1]+dz*u
            ray = LineString([(x,z),(x+dz*14,z-dx*14)])
            hits = [ray.intersection(edges.geometries[j]) for j in edges.query(ray)]
            offsets.append(min((Point(x,z).distance(q) for q in hits if not q.is_empty), default=0))
        return round(min(offsets), 2)
    opts = [(bay,depth(bay)) for bay in sorted({0,bays-1})]
    bay, reach = min(opts,key=lambda t:abs(t[1]-3.5))
    return [bay,bays,reach]


def generate(area, folder, photos):
    roads, footprints, items = collect(area, folder)
    sample = roof_sampler(photos)
    release = area/"releases"/read_json(area/"current.json")["release"]
    fgd = read_json(release/"fgd.json")
    edges = STRtree([LineString(line) for line in fgd["edge"] + fgd["walk"] if len(line)>1])
    records = []
    for i, p, uid, use, n, h, year, score in matches(footprints, items):
        f = orient(footprints[i])
        if f.area < 30 or h < 2.6 or h/n < 2.2 or score < .85:
            print("review", i, round(f.area), n, h)
            continue
        ring = list(f.exterior.coords)
        front = frontage(ring,roads)
        records.append(dict(index=i, id=uid, anchor=[round(v,3) for v in ring[0]],
                            usage=use, floors=n, height=h, built=year,
                            roof=sample(f), front=front, entry=entry(ring, front, edges)))
    print(len(records), Counter(r["usage"] for r in records), Counter(r["floors"] for r in records))
    if not records:
        raise ValueError("No matches, check CityGML mesh and area")
    data = dict(source="PLATEAU 01100 2020 / GSI BldA / seamlessphoto", houses=sorted(records,key=lambda r:r["index"]))
    manual = area/"housing-observations.json"
    if manual.exists():
        data["observations"] = read_json(manual)
    (area/"housing.json").write_text(json.dumps(data, separators=(",",":"))+"\n", encoding="utf8")


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("area","citygml","photos"):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    generate(args.area,args.citygml,args.photos)
