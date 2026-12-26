"""Check generated residential sites against the matching live road cutout."""
from pathlib import Path
import json
import sys
import shapely as sh
from shapely.geometry import Point, LineString, Polygon, box
from shapely.affinity import rotate


def read(path):
    return json.loads(path.read_text(encoding="utf8"))


area, mask = map(Path, sys.argv[1:])
data = read(area / "residential-sites.json")
cache = mask.with_suffix(".wkb")
if cache.stat().st_mtime < mask.stat().st_mtime:
    sys.exit("Regenerate residential-sites.py with the latest mask")
yard = sh.from_wkb(cache.read_bytes())
if data["release"] != read(area / "current.json")["release"]:
    sys.exit("Residential sites and active release do not match")
footprints = read(area / "releases" / data["release"] / "fgd.json")["buildings"]
houses = sh.union_all([Polygon(footprints[h["index"]][0]) for h in read(area / "housing.json")["houses"]])
poles = [Point(p).buffer(.2) for p in data["poles"]]
garages = [
    rotate(box(x-w/2, z-d/2, x+w/2, z+d/2), a, use_radians=True)
    for x, z, w, d, a in data["garages"]
]
ports = [box(x, z, u, v) for x, z, u, v, _ in data["ports"]]
fences = [LineString([(x, z), (u, v)]).buffer(.087) for x, z, u, v, _ in data["fences"]]
plants = [Point(x, z) for x, z, _ in data["plants"]]
groups = {"poles": poles, "garages": garages, "ports": ports, "plants": plants, "fences": fences}
issues = {}
sh.prepare(yard)
sh.prepare(houses)
for key, objects in groups.items():
    issues[key + " outside"] = sum(not yard.covers(g) for g in objects)
    issues[key + " house"] = sum(houses.intersects(g) for g in objects)
    if key != "fences":
        issues[key + " fence"] = sum(g.intersects(f) for g in objects for f in fences)
issues["wire house"] = sum(
    houses.intersects(LineString([data["poles"][a], data["poles"][b]]))
    for a, b in data["spans"]
)
print({k: len(v) for k, v in groups.items()}, len(data["spans"]), "spans")
if any(issues.values()):
    sys.exit(str({k: v for k, v in issues.items() if v}))
print("Residential site clearances OK")
