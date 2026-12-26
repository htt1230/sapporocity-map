"""Offline tests of the four shared sections between the two road datasets."""
import argparse
import json
import os
import sys
import tempfile
import traceback
from collections import Counter
from pathlib import Path
from subprocess import CalledProcessError, run

ROOT = Path(__file__).resolve().parents[2]
TEST = """
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as T from './three.module.min.js'
import {build} from './model.js'
import {clipRoads,buildRoads} from './src/generators/roads.js'
import {prepareConnections} from './src/generators/connections.js'
const read=k=>JSON.parse(fs.readFileSync(k+'.json'))
const data=read('junction')
data.northExtension={...read('north-extension'),bearing:data.bearing}
data.vectors=read('survey/vector')
const dir=resolve(process.env.VALIDATION_AREA_DIR || 'data/areas/takuhoku-7-2')
const area=read(dir+'/roads')
area.roads=clipRoads(area)
area.regulations=read(dir+'/traffic').regulations
const source=JSON.stringify(area)
const {boundaries}=await import('./src/generators/fgd.js')
data.boundaries=boundaries(read(dir+'/fgd'))
const mats=Object.fromEntries('road walk concrete line zinc iron cover slab joint grass void rust'
  .split(' ').map(k=>[k,new T.MeshBasicMaterial()]))
const results=[]
for(const extension of [100,0]){
  data.extension.meters=extension
  const before=JSON.stringify(data)
  assert.equal(prepareConnections(area,data).size,6)
  const old=build(data,mats), district=buildRoads(area,mats,data)
  assert.equal(JSON.stringify(area),source)
  assert.equal(JSON.stringify(data),before)
  const {branches,arms}=data.connections
  assert.equal(branches.size,3)
  assert.equal(arms.size,1)
  const arm=arms.get(3)
  const seams=[arm.left.inner,...arm.face,arm.right.inner]
  for(const {left,right,profile,axis} of branches.values()){
    seams.push(left,right)
    const L=axis.length
    assert.ok(Math.abs(profile(0)[0]-profile(L)[0])<=L/10)
  }
  const output={}
  const vertices=(group,label)=>{
    const keys=new Set(), tris=[]
    for(const mesh of group.children){
      const attrs=mesh.geometry.attributes
      for(const a of Object.values(attrs)) assert.ok(a.array.every(Number.isFinite),mesh.name)
      if(!['north-road','road','center-line','walk','concrete'].includes(mesh.name)) continue
      const road=mesh.name.endsWith('road')
      for(let i=0;i<attrs.position.count;i++){
        const x=attrs.position.getX(i), y=attrs.position.getY(i), z=attrs.position.getZ(i)
        if(road) tris.push(x,z)
        if(road||Math.abs(x-arm.center[0])<.5){
          const name=road?'road':mesh.name
          keys.add([name,x,y,z,attrs.uv.getX(i),attrs.uv.getY(i)].join())
        }
      }
    }
    output[label]=tris
    return keys
  }
  const a=vertices(old,'old'), b=vertices(district,'district')
  for(const [x,z] of seams){
    const key=['road',...[x,0,z,x/4,-z/4].map(Math.fround)].join()
    assert.ok(a.has(key)&&b.has(key),key)
  }
  // Both pavements and the two edges of the centre stripe share 3D and UV.
  for(const [kind,min] of [['walk',12],['concrete',14],['center-line',2]])
    assert.ok([...a].filter(k=>k.startsWith(kind+',')&&b.has(k)).length>=min,kind)
  results.push({extension,...output})
}
process.stdout.write(JSON.stringify(results))
"""


def check(generated, metrics):
    import numpy as np
    from shapely import area, get_parts, polygons, union_all

    proc = run(["node", "--input-type=module"], cwd=ROOT, input=TEST,
               text=True, capture_output=True, check=True)
    for result in json.loads(proc.stdout):
        old = union_all(polygons(np.asarray(result["old"]).reshape(-1, 3, 2)))
        faces = polygons(np.asarray(result["district"]).reshape(-1, 3, 2))
        district = union_all(faces)
        assert area(faces).sum() - district.area < 1e-5
        overlap = old.intersection(district).area
        assert overlap < 1e-5
        components = [p for p in get_parts(old.union(district).buffer(0)) if p.area > .001]
        assert len(components) == 1
        holes = [polygons(h.coords).area for h in components[0].interiors]
        assert sum(a > 100 for a in holes) == 13
        assert sum(.001 < a <= 100 for a in holes) == 4  # Existing drain openings
        generated["cases"] = generated.get("cases", 0) + 1
        generated["seamsPerCase"] = 4
        generated["blocksPerCase"] = sum(a > 100 for a in holes)
        generated["drainOpeningsPerCase"] = sum(.001 < a <= 100 for a in holes)
        metrics[str(result["extension"])] = {"overlapM2": overlap}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inspect-error", metavar="ID", help="print one issue from the latest report")
    args = parser.parse_args()
    area, validator = "takuhoku-7-2", "check_connections"
    directory = Path(os.environ.get("VALIDATION_REPORT_DIR") or Path(tempfile.gettempdir()) / "sapporocity-map-validation")
    report_path = directory.resolve() / f"{area}.{validator}.json"
    if args.inspect_error is not None:
        try:
            report = json.loads(report_path.read_text(encoding="utf-8"))
            issue = next(item for item in report["issues"] if item["id"] == args.inspect_error)
        except (OSError, ValueError, KeyError, StopIteration):
            parser.exit(1, f"Could not inspect {args.inspect_error} in {report_path}\n")
        print(json.dumps(issue, ensure_ascii=False, indent=2))
        return 0

    generated, metrics, issues = {}, {}, []
    try:
        check(generated, metrics)
    except Exception as error:
        is_node_assertion = isinstance(error, CalledProcessError) and "ERR_ASSERTION" in (error.stderr or "")
        kind = "assertion" if isinstance(error, AssertionError) or is_node_assertion else "execution"
        details = {"message": str(error), "stack": traceback.format_exc()}
        if isinstance(error, CalledProcessError):
            details["stderr"] = error.stderr
        issues.append({"id": "error-001", "severity": "error", "type": kind, "details": details})
    summary = {"area": area, "validator": validator, "generated": generated, "errors": len(issues), "warnings": 0,
               "byType": {"error": dict(Counter(i["type"] for i in issues)), "warning": {}}, "report": str(report_path)}
    try:
        report_path.parent.mkdir(parents=True, exist_ok=True)
        temporary = report_path.with_suffix(f".{os.getpid()}.tmp")
        temporary.write_text(json.dumps({**summary, "metrics": metrics, "issues": issues},
                                        ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.replace(report_path)
    except OSError as error:
        print(f"Could not save validation report ({error.errno})", file=sys.stderr)
        summary["report"] = None
        summary["errors"] += 1
        summary["byType"]["error"]["report-write"] = 1
    print(json.dumps(summary, ensure_ascii=False))
    return int(summary["errors"] > 0)


if __name__ == "__main__":
    raise SystemExit(main())
