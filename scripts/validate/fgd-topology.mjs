import assert from 'node:assert/strict'
import fs from 'node:fs'
import {boundaries,trace} from '../../src/generators/fgd.js'
import {local,distance} from '../../src/geo.js'

const cache='survey/derived/takuhoku-extension/features.json'
const tests=[]
let count=0
function test(name,fn){count++;try{fn()}catch(e){tests.push([name,e.message.slice(0,130)])}}
function follow(lines){
  const q=boundaries({edge:[[[0,4],[10,4]]],walk:lines})
  return trace(...[1,9].map(x=>q({p:[x,0],tangent:[1,0]},1,4,2).inner))
}
const first=[[0,2],[5,2]],last=[[10,2],[5,2]]
test('reverse + duplicate',()=>assert.ok(follow([first,last,last.toReversed()])))
test('snap',()=>assert.ok(follow([first,[[5.01,2],[10,2]]])))
test('branch',()=>assert.ok(!follow([first,last,[[5,2],[7,3]]])))
test('separate',()=>assert.ok(!follow([first,[[5.03,2],[10,2]]])))
const data=JSON.parse(fs.readFileSync(cache))
const walk=data.walk.map(([,g])=>g.coordinates.map(local))
const q=boundaries({walk,edge:data.edge.map(([,g])=>g.coordinates.map(local))})
for(const ids of [[27295,27746],[28131,27202]])test(ids.join('→'),()=>{
  const lines=ids.map(id=>walk[data.walk.findIndex(([p])=>p.fid.endsWith('-'+id))])
  const hits=lines.map((line,i)=>{
    const p=lines[1-i],shared=a=>[p[0],p.at(-1)].some(b=>distance(a,b)<1e-5)
    const join=lines[0][0]
    const l=distance(join,line[0])<1e-5?line:line.toReversed()
    assert.ok(shared(l[0]))
    const [a,b]=l, len=distance(a,b), tangent=b.map((x,j)=>(x-a[j])/len)
    const mid=a.map((x,j)=>x+(b[j]-x)*Math.min(.5,1/len))
    for(const side of [1,-1]){
      const frame={tangent,p:[mid[0]+side*3*tangent[1],mid[1]-side*3*tangent[0]]}
      const hit=q(frame,side,5,2)
      if(hit&&Math.abs(hit.inner.d-3)<.001)return hit.inner
    }
    throw Error('no section')
  })
  const curve=trace(...hits)
  assert.ok(curve?.knots.length)
})
import {buildRoads} from '../../src/generators/roads.js'
import {curbDistance,surface} from '../../src/generators/ground.js'
import {geo} from '../../src/geo.js'
const face=[[[0,2],[10,2],[10,6],[6,6],[6,5],[0,5],[0,2]],[[2,3],[2,4],[3,4],[3,3],[2,3]]]
const fgd={surfaceVersion:1,sidewalks:[face],curbEdges:[[[1,0,0,0,0,0],[0,0,0,0]]],
   carriageways:[[[[0,-2],[10,-2],[10,2],[0,2],[0,-2]]]],medians:[],medianEdges:[]}
const road={id:'spec',points:[[0,0],[10,0]].map(geo),width:4,left:0,right:3,driveways:[[1,4,6]]}
const g=buildRoads({roads:[road],fgd},{}),top=surface(g,n=>n==='walk'),curb=surface(g,n=>n==='concrete')
test('concave and hole',()=>{
  assert.equal(top.at(2.5,3.5),undefined)
  assert.equal(top.at(4,5.5),undefined)
  assert.ok(top.at(8,5.5)>.16)
})
test('continuous ramp and curb',()=>{
  let previous
  for(let x=.1;x<9.99;x+=.05){
    const walk=top.at(x,2.261),back=curb.at(x,2.259)
    assert.ok(walk!=null&&back!=null&&Math.abs(walk-back)<.003)
    if(previous!=null)assert.ok(Math.abs(previous-walk)<.012)
    previous=walk
  }
  assert.ok(Math.abs(top.at(5,2.261)-.04)<.001&&top.at(1,2.261)>.16)
})
test('crosswalk uses pedestrian drop',()=>{
  const h=buildRoads({roads:[{...road,driveways:[]}],fgd,regulations:[
    {type:'crossing',roadId:road.id,points:[geo([5,0])]}
  ]},{})
  assert.ok(Math.abs(surface(h,n=>n==='walk').at(5,2.261)-.02)<.001)
})
test('missing faces must fail',()=>assert.throws(()=>buildRoads({roads:[road],fgd:{...fgd,sidewalks:null}},{})))
test('acute return keeps the toe and the inset on the same side',()=>{
  const path=[[0,0],[3,.01],[6,0],[0,2],[0,0]]
  const m=buildRoads({roads:[{...road,driveways:[]}],fgd:{...fgd,sidewalks:[[path]],curbEdges:[[[1,1,1,0]]]}},{})
  const toe=curbDistance(m)
  for(const p of path.slice(0,4))assert.ok(toe(p)<.001)
  const paving=surface(m,k=>k==='walk')
  assert.ok(paving.at(1,1)>.16)
})
test('a straight varying-height edge preserves every station',()=>{
  for(let x=3;x<=7;x+=.25){
    const expected=curb.at(x,2.25999)
    assert.ok(Math.abs(top.at(x,2.26001)-expected)<.001)
  }
})
console.log(JSON.stringify({tests:count,errors:tests}))
if(tests.length)process.exitCode=1
