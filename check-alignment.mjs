import fs from 'node:fs'
import {arterialLayout} from './arterial.js'
import {northAlignment} from './north-extension.js'
import {dist} from './alignment.js'
const load=f=>JSON.parse(fs.readFileSync(f+'.json'))
const data=load('junction')
data.northExtension={...load('north-extension'),bearing:data.bearing}
data.vectors=load('survey/vector')
data.eastArterial=load('survey/sapporo/kita-ku/ainosato/barato-fukui-east-sections')
data.westArterial=load('survey/sapporo/kita-ku/barato/barato-fukui-west-sections')
import {armAxis} from './model.js'
import {normalize,profile,stripes,mix2} from './alignment.js'
import assert from 'node:assert/strict'
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
assert.deepEqual(normalize([[0,0],[0,0],[3,0],[4,25],[5,0],[NaN,1],[10,0]]),[[0,0],[10,0]])
assert.deepEqual([...stripes(3,21,5,5,0,[[11,13]])],[[3,5],[10,11],[13,15],[20,21]])
assert.throws(()=>profile([3],[[5,10,[6]]]))
assert.deepEqual(profile([3,4],[[15,65,[6,4]]])(40),[4.5,4])
const vectors=data.vectors
const raw=[vectors.west,vectors.east,vectors.north,...vectors.arms.slice(1)]
const fitted=[]
function sample(fn,a,b,step=2) {
  const points=[]
  for(let s=a;s<b;s+=step) points.push(fn(s))
  return [...points,fn(b)]
}
function checkStraight(points) {
  const worst=Math.max(...points.map((p,i)=>dist(p,mix2(points[0],points.at(-1),i/(points.length-1)))))
  near(worst,0)
  return worst
}
for(const west of [true,false]) {
  const {axis,edges,width,length,join,branches,sign}=arterialLayout(data,west)
  fitted.push(sample(axis.point,0,length))
  for(let i=0;i<4;i++) near(dist(edges(0)[i],join[i]),0)
  const until=west?1200:330
  for(const i of [0,1,2,3]) checkStraight(sample(s=>edges(s)[i],70,until,1))
  for(const {a,b,side,tips} of branches) {
    assert.ok(a>=0 && b>a && b<=length)
    const [x,z]=edges((a+b)/2)[side]
    const [dx,dz]=axis.frame((a+b)/2).tangent
    for(const [u,v] of tips) assert.ok(((v-z)*dx-(u-x)*dz)*sign*(side?1:-1)>1.9)
  }
  let maxTurn=0, maxRate=0
  for(let s=1;s<length;s++) {
    const e=edges(s), prev=edges(s-1)
    for(const side of [0,1]) {
      assert.ok(dist(e[side],e[side+2])>2)
      if(s>65) near(dist(e[side],axis.point(s)),width(s)[side])
      maxRate=Math.max(maxRate,Math.abs(dist(e[side],axis.point(s))-dist(prev[side],axis.point(s-1))))
    }
    maxTurn=Math.max(maxTurn,dist(axis.frame(s).tangent,axis.frame(s-1).tangent)*180/Math.PI)
  }
  assert.ok(maxTurn<1 && maxRate<0.1)
  console.log("Vector mouths",branches.filter(b=>b.branch).length,"/",branches.length)
  console.log(west?'west':'east',{length,until,maxTurn,maxRate})
}
const north=northAlignment(data)
fitted.push(sample(d=>[north.center(d),-d],data.arms[0].end,north.end))
for(let i=0;i<4;i++) {
  near(north.section(data.arms[0].end)[i],[...data.arms[0].edges,...data.arms[0].back][i])
  checkStraight(sample(d=>north.section(d).map(x=>[x,-d])[i],90,230,1))
}
for(let i=1;i<=3;i++) {
  const axis=armAxis(data,i)
  fitted.push(sample(axis.point,0,100))
  checkStraight(sample(axis.point,55,100,1))
}
console.log('All alignment checks passed.')
if(process.argv.includes('--svg')) {
  const panels=[
    ['01    地理院地図Vector　道路縁等と道路中心線',raw,'#334c65'],
    ['02    経路抽出後の座標列　● は平滑化前の点',raw,'#be5623'],
    ['03    生成中心線　交差点内部は別処理',fitted,'#00786e']
  ]
  for(const [name,cx,cz,width] of [['network',-890,-104,2900],['curve',-1660,-75,600],['plan',-150,-313,320]]) {
    const scale=1280/width
    const px=([x,z])=>[(640+(x-cx)*scale).toFixed(2),(320+(z-cz)*scale).toFixed(2)]
    const poly=(line,c,w)=>'<polyline fill="none" stroke="'+c+'" stroke-width="'+w+'" points="'+line.map(px).join(' ')+'"/>'
    let svg='<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="2140" font-family="sans-serif" fill="#16334a"><rect width="100%" height="100%" fill="#f6f8fb"/>'
    for(const [i,[title,lines,color]] of panels.entries()) {
      svg+='<text x="20" y="'+(i*695+34)+'" font-size="22">'+title+'　／　表示幅 '+width+' m</text><svg x="0" y="'+(i*695+48)+'" width="1280" height="640" overflow="hidden">'
      for(const line of vectors.background) svg+=poly(line,i?'#cbd5df':'#879ab0',1.3)
      if(i===2) for(const line of raw) svg+=poly(line,'#ebad86',1.5)
      for(const line of lines) {
        svg+=poly(line,color,2.5)
        if(i===1) for(const p of line) {
          const [x,y]=px(p)
          svg+='<circle cx="'+x+'" cy="'+y+'" r="3.5" fill="'+color+'"/>'
        }
      }
      svg+='</svg>'
    }
    svg+='<text x="20" y="2120" font-size="18">国土地理院 地理院地図Vector（試験公開）を加工して作成　｜　モデル −Z が上　｜　橙色の細線は補正前</text></svg>'
    fs.writeFileSync('docs/alignment/'+name+'.svg',svg)
  }
}


import {build} from './model.js'
import * as T from './three.module.min.js'
const mats=Object.fromEntries('road walk concrete line zinc iron cover slab joint grass void rust'.split(' ').map(k=>[k,new T.MeshBasicMaterial()]))
if(process.argv.includes("--mesh")) for(const ext of [100,0]) {
data.extension.meters=ext
let triangles=0
const g=build(data,mats)
for(const m of g.children){
  for(const a of Object.values(m.geometry.attributes)) if(!a.array.every(Number.isFinite)) throw Error(m.name)
  triangles+=m.geometry.attributes.position.count/3
}
console.log(ext,g.children.length,triangles)
}
