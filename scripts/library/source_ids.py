"""Recover GSI source IDs once by matching complete footprints, never nearest addresses."""
from pathlib import Path
from xml.etree.ElementTree import iterparse
import argparse
import sys
import json
from shapely.geometry import Polygon
from shapely import STRtree
sys.path.append(str(Path(__file__).resolve().parents[1]))
from generate.housing import local

parser=argparse.ArgumentParser()
parser.add_argument("--area", default="takuhoku-7-2")
parser.add_argument("tiles", nargs="+")
args=parser.parse_args()
folder=Path("data/areas")/args.area
rows=json.loads((folder/"housing-progress.json").read_text(encoding="utf8"))["entries"]
ids=list(rows)
shapes=[Polygon(r["outline"]) for r in rows.values()]
tree=STRtree(shapes)
hits={}
for tile in args.tiles:
    for file in sorted(Path("scraping/fgd_xml").glob("FG-GML-"+tile+"-BldA-*.xml")):
        for _,node in iterparse(file):
            if not node.tag.endswith("}BldA"):continue
            seq=node.find(".//{*}posList")
            if seq is not None:
                ll=list(map(float,seq.text.split()))
                pts=[local(lon,lat) for lat,lon in zip(ll[::2],ll[1::2])]
                if len(pts)>3:
                    p=Polygon(pts)
                    for i in tree.query(p):
                        err=p.exterior.hausdorff_distance(shapes[i].exterior)
                        if err>.02 or abs(p.area-shapes[i].area)>.2:continue
                        info=dict(fid=node.findtext("{*}fid"),gmlId=node.get("{http://www.opengis.net/gml/3.2}id"),
                                  file=file.name,maxDeviationM=round(err,6))
                        hits.setdefault(ids[i],[]).append(info)
            node.clear()
out={i:hits[i][0] for i in ids if len(hits.get(i,[]))==1}
print(dict(total=len(ids),matched=len(out),ambiguous=sum(len(v)>1 for v in hits.values())))
if len(out)!=len(ids) or len({v["fid"] for v in out.values()})!=len(ids):raise SystemExit(1)
(folder/"housing-gsi.json").write_text(json.dumps(out,indent=2)+"\n",encoding="utf8")
