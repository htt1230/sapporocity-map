"""Offline regression for the supplied district. Run from any working directory."""
import json
from pathlib import Path
from subprocess import run
import numpy as np
from shapely import area, get_parts, polygons, union_all

ROOT = Path(__file__).resolve().parents[2]
TEST = """
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {buildRoads,clipRoads} from './src/generators/roads.js'
import {local,geo} from './src/geo.js'
const read=k=>JSON.parse(fs.readFileSync('data/areas/takuhoku-7-2/'+k+'.json'))
const boundary=[[0,0],[100,0],[100,50],[70,50],[70,20],[30,20],[30,50],[0,50]].map(geo)
const line=(id,y)=>({id,points:[[-50,y],[150,y]].map(geo),width:6,left:1,right:1})
const split=clipRoads({boundary,roads:[line('split',30),line('opposite',-3),line('outside',-5)]})
assert.deepEqual(split.map(r=>r.id),['split','split~1','opposite'])
for(const [i,r] of split.entries()){
  assert.equal(r.cutStart,true)
  assert.equal(r.cutEnd,true)
  const expected=[[0,30],[70,100],[0,100]][i]
  assert.deepEqual(r.points.map(p=>Math.round(local(p)[0])+0),expected)
}

const data=read('roads')
data.regulations=read('traffic').regulations
const original=JSON.stringify(data)
data.curb=JSON.parse(fs.readFileSync('junction.json')).curb
const roads=clipRoads(data)
assert.equal(roads.length,46)
assert.equal(roads.filter(r=>r.connector).length,2)
assert.equal(new Set(roads.map(r=>r.id)).size,46)
assert.ok(roads.every(r=>r.edgeWidth>0))
const group=buildRoads({...data,roads},{})
const result={}
for(const mesh of group.children){
  for(const attr of Object.values(mesh.geometry.attributes))assert.ok(attr.array.every(Number.isFinite))
  result[mesh.name]=[...mesh.geometry.attributes.position.array]
}
delete data.curb
assert.equal(JSON.stringify(data),original)
process.stdout.write(JSON.stringify(result))
"""

def check():
    proc=run(['node','--input-type=module'],cwd=ROOT,input=TEST,text=True,stdout=-1,check=True)
    arrays=json.loads(proc.stdout)
    footprints={}
    for name,coords in arrays.items():
        if name=='slab':
            continue
        vertices=np.asarray(coords).reshape(-1,3,3)
        triangles=polygons(vertices[:,:,[0,2]])
        shape=union_all(triangles)
        overlap=float(area(triangles).sum()-shape.area)
        print(name,len(triangles),'triangles, projected overlap m2',round(overlap,7))
        assert overlap < 1e-4
        footprints[name]=shape
    # At Float32 world coordinates a seam may leave micron-sized fragments.
    road=footprints['road']
    components=[p for p in get_parts(road.buffer(0)) if p.area>.001]
    assert len(components)==1
    holes=[polygons(h.coords).area for h in components[0].interiors]
    assert sum(a>1 for a in holes)==13 and all(a<.001 or a>100 for a in holes)
    assert footprints['line'].difference(road).area < 1e-4
    assert road.intersection(footprints['walk']).area < 1e-4
    assert road.intersection(footprints['concrete']).area < .001
    print('46 segments, one connected carriageway, 13 blocks')


if __name__=='__main__':
    check()
