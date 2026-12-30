"""Isolated regression from unused, parallel survey traces in the cache."""
import json,sys,subprocess
from pathlib import Path
import shapely as sh
from shapely.geometry import LineString, Polygon
sys.path.insert(0,'scripts/generate')
from takuhoku import transform,read,extract,towns
from walk_faces import district_faces

def sample():
    raw=extract(towns())
    lines={k:sh.union_all([LineString(l) for l in transform([g['coordinates'] for _,g in raw[k]],'local')]) for k in ['walk','edge']}
    used=[]
    for r in read(Path('data/areas/index.json')):
        base=Path('data/areas')/r['directory']
        roads=read(base/'releases'/read(base/'current.json')['release']/'roads.json')
        used.extend(LineString(p) for p in transform([x['points'] for x in roads['roads']],'local'))
    vectors=read(Path('survey/vector.json'))
    used.extend(LineString(vectors[k]) for k in ['north','east','west'])
    exclusion=sh.union_all(used).buffer(14)
    sh.prepare(exclusion)
    for part in sh.get_parts(lines['walk'].difference(exclusion)):
        if part.length<12:continue
        for i in range(6,int(part.length)-5,4):
            a=part.interpolate(i-5);b=part.interpolate(i+5)
            if a.distance(b)<9.995:continue
            dx,dz=(b.x-a.x)/10,(b.y-a.y)/10
            p=part.interpolate(i)
            def xy(t,s):return p.x+t*dx-s*dz,p.y+t*dz+s*dx
            def hit(k,t):
                ray=LineString([xy(t,-18),xy(t,18)])
                return sorted(ray.project(g)-ray.length/2 for g in sh.get_parts(ray.intersection(lines[k])) if g.geom_type=='Point')
            curbs=hit('walk',0);lots=hit('edge',0)
            if len(curbs)!=2 or len(lots)!=2:continue
            u,v=lots
            if not (u+.6<curbs[0]<curbs[1]-4 and curbs[1]+.6<v):continue
            if any(len(hit(k,t))!=2 for t in [-5,5] for k in lines):continue
            window=Polygon([xy(t,s) for t,s in [(-5,u-1),(5,u-1),(5,v+1),(-5,v+1)]])
            if exclusion.intersects(window):continue
            axes=LineString([xy(t,sum(curbs)/2) for t in [-5,5]])
            outer=lines['edge'].intersection(window)
            net=sh.union_all([outer,window.boundary],grid_size=.00001)
            faces=sh.polygonize([net])
            road=max(sh.get_parts(faces),key=lambda f:f.intersection(axes).length)
            if road.area>window.area*.96:continue
            f={'edge':[],'walk':[]}
            for k in lines:f[k]=[list(l.coords) for l in sh.get_parts(lines[k].intersection(window)) if l.length]
            district_faces(f,road,outer,lines['walk'].intersection(window),sh.MultiLineString(),window,axes)
            if len(f['sidewalks'])!=2:continue
            return dict(fgd=f,regulations=[],roads=[dict(id='test',width=curbs[1]-curbs[0],left=curbs[0]-u,right=v-curbs[1],points=transform(list(axes.coords),'geo'))])
    raise ValueError('No unregistered complete street in cached extracts')
if __name__=='__main__':
    case=sample()
    subprocess.run(['node','--input-type=module','-e',"""
        import fs from 'node:fs'
        import assert from 'node:assert/strict'
        import {buildRoads} from './src/generators/roads.js'
        import {boundaries} from './src/generators/fgd.js'
        import {surface} from './src/generators/ground.js'
        import {local} from './src/geo.js'
        const d=JSON.parse(fs.readFileSync(0,'utf8'))
        const m=buildRoads(d,{}, {boundaries:boundaries(d.fgd)})
        assert.equal(m.userData.surfaceMode,'surveyed')
        for(const type of ['walk','road','concrete'])assert.ok(m.getObjectByName(type)?.geometry.attributes.position.count)
        const road=surface(m,n=>n==='road'),walk=surface(m,n=>n==='walk'),curb=surface(m,n=>n==='concrete')
        const [a,b]=d.roads[0].points.map(local)
        for(let i=1;i<10;i++)assert.equal(road.at(...a.map((x,j)=>x+(b[j]-x)*i/10)),0)
        for(const f of d.fgd.sidewalks){
          const p=f[0].slice(1),c=[0,1].map(k=>p.reduce((s,q)=>s+q[k],0)/p.length)
          assert.ok(walk.at(...c)>.15&&road.at(...c)==null)
        }
        for(const l of d.fgd.walk){
          const a=l[0],b=l.at(-1)
          const len=Math.hypot(a[0]-b[0],a[1]-b[1])
          const x=(a[0]+b[0])/2,z=(a[1]+b[1])/2
          const ys=[1,-1].map(s=>curb.at(x+s*.12*(b[1]-a[1])/len,z-s*.12*(b[0]-a[0])/len))
          assert.ok(ys.some(y=>Math.abs(y-.18)<.001))
        }
        console.log(JSON.stringify({unregistered:1,walks:d.fgd.sidewalks.length,errors:0}))
    """],input=json.dumps(case),text=True,check=True)
