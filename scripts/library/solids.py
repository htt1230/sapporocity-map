"""Archive only the district's existing PLATEAU solids and check their footprint.
The result is a geometric cross-check, never a photograph verification."""
from pathlib import Path
from xml.etree.ElementTree import iterparse
import argparse
import sys
import json
import shapely
from shapely.geometry import Polygon

sys.path.append(str(Path(__file__).resolve().parents[1]))
from generate.housing import local

parser=argparse.ArgumentParser()
parser.add_argument("citygml",type=Path)
parser.add_argument("--area",default="takuhoku-7-2")
args=parser.parse_args()
folder=Path("data/areas")/args.area
entries=json.loads((folder/"housing-progress.json").read_text(encoding="utf8"))["entries"]
solids={}
for file in sorted(args.citygml.glob("*_bldg_6697_op.gml")):
    for _,node in iterparse(file):
        if not node.tag.endswith("}cityObjectMember"):continue
        b=node.find("{*}Building")
        if b is not None:
            key=b.get("{http://www.opengis.net/gml}id")
            if key in entries:
                faces=[]
                polys=[]
                for seq in b.findall(".//{*}lod1Solid//{*}posList"):
                    xyz=list(map(float,seq.text.split()))
                    face=[]
                    for lat,lon,height in zip(xyz[::3],xyz[1::3],xyz[2::3]):
                        x,z=local(lon,lat)
                        face.append([round(x,4),height,round(z,4)])
                    if len(face)<4:continue
                    faces.append(face)
                    poly=Polygon([(x,z) for x,y,z in face])
                    if poly.is_valid and poly.area>.01:polys.append(poly)
                if faces and polys:
                    ys=[v[1] for face in faces for v in face]
                    height=round(max(ys)-min(ys),4)
                    footprint=shapely.union_all(polys)
                    ring=Polygon(entries[key]["outline"])
                    iou=footprint.intersection(ring).area/footprint.union(ring).area
                    solids[key]=dict(file=file.name,geometry="lod1Solid",axes="local X, source elevation, local Z",
                                     faces=faces,height=height,footprintIoU=round(iou,5))
        node.clear()
if len(solids)!=len(entries):raise ValueError(f"matched {len(solids)} of {len(entries)}")
out=folder/"housing-lod1.json"
data=json.dumps(solids,sort_keys=True,separators=(",",":"))+"\n"
if not out.exists() or out.read_text(encoding="utf8")!=data:out.write_text(data,encoding="utf8")
print(dict(solids=len(solids),iouAbove85=sum(o["footprintIoU"]>=.85 for o in solids.values())))
