"""Cross-check administrative coverage against original road faces and legacy 3D owners."""
import sys,json,subprocess
sys.path.insert(0,'scripts/generate')
from stage_faces import prior_coverage,registered_axes,active
import shapely as sh
from shapely.geometry import LineString,Polygon,Point
from takuhoku import read,Path,transform
from walk_faces import select_road,extraction_window
d=Path(sys.argv[1])
f=read(d/'fgd.json');r=read(d/'roads.json')
root=Path('data/areas')
prior=prior_coverage(r['code'])
zone=Polygon(transform(r['boundary'],'local'))
admin=read(Path('survey/derived')/d.name/'towns.json')
prev=sh.union_all([Polygon(transform(read(active(root/item['directory'])/'roads.json')['boundary'],'local')) for item in read(root/'index.json') if item.get('fgd') and item['id']!=r['code']])
axes=registered_axes(r)
outer=sh.union_all([LineString(p) for p in f['edge']],grid_size=.00001)
window=extraction_window(zone,outer.intersection(zone.buffer(32).envelope))
road,*_=select_road(outer.intersection(window),window,axes)
new=sh.union_all([Polygon(p[0],p[1:]) for k in ('carriageways','sidewalks','medians') for p in f[k]])
missing=road.intersection(zone).difference(sh.union_all([prior,new]).buffer(.05))


script=r"""import {candidateData} from './scripts/validate/candidate-routes.mjs'
import {inspectWorld} from './src/generators/inspect-world.js'
import fs from 'node:fs'
import {triangles} from './src/generators/ground.js'

const {registry,overrides}=candidateData([process.argv[1]])
globalThis.localStorage={getItem:()=>null}
globalThis.fetch=async url=>({ok:true,status:200,json:async()=>{
 const src=String(url)
 if(src.endsWith('data/areas/index.json'))return registry
 const [,dir,file]=src.match(/\/areas\/([^/]+)\/(?:releases\/\w+\/)?([^/]+)$/)??[]
 if(overrides.has(dir)){
   if(file==='current.json')return {release:'0'.repeat(64)}
   if(['roads.json','traffic.json','fgd.json'].includes(file))return JSON.parse(fs.readFileSync(overrides.get(dir)+'/'+file))
 }
 return JSON.parse(fs.readFileSync(url))
}})
const {network}=await inspectWorld()

const groups={}
const test=JSON.parse(fs.readFileSync(0,'utf8'))
network.traverse(o=>{
 if(!o.isMesh||!/(^|-)(road|walk|concrete|joint|void)$/.test(o.name))return
 triangles(o,t=>{
 const x=t.map(v=>v[0]),z=t.map(v=>v[1])
 if(test.some(([a,b,c,d])=>Math.min(...x)<=c&&Math.max(...x)>=a&&Math.min(...z)<=d&&Math.max(...z)>=b))
 (groups[o.name]??=[]).push(t.map(([x,z])=>[x,z]))
 })
})
console.log(JSON.stringify(groups))
"""
data=subprocess.run(['node','--input-type=module','-e',script,str(d)],input=json.dumps([p.bounds for p in sh.get_parts(missing)]),text=True,capture_output=True)
data.check_returncode()
# drain.js emits void exactly under the frame at the open sump bottom.
for v in json.loads(data.stdout).values():
 surface=sh.union_all([Polygon(t) for t in v],grid_size=.0001)
 missing=missing.difference(surface.buffer(.05))

uncovered={}
for key in r['towns']:
    p=Polygon(transform(admin[key],'local'))
    gap=p.difference(prev.union(zone)).area
    if gap>.0001:uncovered[key]=gap
anomalies=[]
for p in sh.get_parts(missing):
    if p.area<1e-5:continue
    # An exterior setback is a position difference. Internal holes and
    # interrupted lanes cannot be explained by a lot boundary.
    border=p.boundary.intersection(outer.buffer(.015)).length
    anomalies.append(dict(area=round(p.area,4),bounds=[round(x,3) for x in p.bounds],
                          edge=round(border,2),axis=round(p.distance(axes),3)))
failed=[p for p in anomalies if not p['edge'] or p['axis']==0]
report=dict(towns=len(r['towns']),uncovered=uncovered,caps=len(f.get('retainedCaps',[])),
            residual_m2=round(missing.area,3),errors=failed,differences=anomalies)
(d/'coverage.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print({**report,'differences':len(anomalies),'errors':failed[:4]})
if uncovered or failed:sys.exit(1)
