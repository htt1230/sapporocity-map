"""Offline tests of the four shared sections between the two road datasets."""
import json
from pathlib import Path
from subprocess import run

import numpy as np
from shapely import area, get_parts, polygons, union_all

ROOT = Path(__file__).resolve().parents[2]
TEST = """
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
const area=read('data/areas/takuhoku-7-2/roads')
area.roads=clipRoads(area)
area.regulations=read('data/areas/takuhoku-7-2/traffic').regulations
const source=JSON.stringify(area)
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
      if(!['north-road','road','line','walk','concrete'].includes(mesh.name)) continue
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
  for(const [kind,min] of [['walk',12],['concrete',14],['line',2]])
    assert.ok([...a].filter(k=>k.startsWith(kind+',')&&b.has(k)).length>=min,kind)
  results.push({extension,...output})
}
process.stdout.write(JSON.stringify(results))
"""


def check():
    proc = run(["node", "--input-type=module"], cwd=ROOT, input=TEST,
               text=True, stdout=-1, check=True)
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
        print(result["extension"], "m: four seams, 13 blocks, overlap m2", overlap)


if __name__ == "__main__":
    check()
