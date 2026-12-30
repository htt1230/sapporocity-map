"""Extract a reusable narrow validation strip. No HTTP, no replacement corridors."""
import json,sys,ijson,subprocess
from pathlib import Path
import shapely as sh
from shapely.geometry import LineString,shape
sys.path.insert(0,'scripts/generate')
from takuhoku import transform
dest=Path('data/barato-fgd.json')
if not dest.exists():
    js="""
import fs from 'node:fs'
import {loadNetwork} from './src/world.js'
import {arterialLayout} from './arterial.js'
import {geo} from './src/geo.js'
globalThis.fetch=async url=>new Response(fs.readFileSync(url))
const data=await loadNetwork({corridor:false})
console.log(JSON.stringify([false,true].map(west=>{
 const {axis,length}=arterialLayout(data,west)
 return Array.from({length:Math.ceil(length/5)+1},(_,i)=>geo(axis.point(Math.min(i*5,length))))
})))"""
    corridors=json.loads(subprocess.check_output(['node','--input-type=module','-e',js]))
    zone=sh.union_all([LineString(path).buffer(.00045) for path in corridors])
    sh.prepare(zone)
    rows={'walk':[],'edge':[],'median':[]}
    with Path('scraping/fgd_boundaries.geojson').open('rb') as src:
        for f in ijson.items(src,'features.item',use_float=True):
            p=f['properties']
            if p.get('_fgd_type') not in ('RdEdg','RdCompt'):continue
            k={'歩道':'walk','真幅道路':'edge','分離帯':'median'}.get(p.get('type'))
            if not k or not f['geometry']:continue
            line=shape(f['geometry'])
            if not zone.intersects(line):continue
            for l in sh.get_parts(line.intersection(zone)):
                if l.geom_type=='LineString':rows[k].append([p['fid'],list(l.coords)])
    data={'sourceIds':{k:[fid for fid,l in v] for k,v in rows.items()}}
    for k,v in rows.items():data[k]=transform([l for fid,l in v],'local') if v else []
    if not data['edge']:raise ValueError('Missing FGD')
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_text(json.dumps(data,separators=(',',':')),encoding='utf8')
print({k:len(v) for k,v in json.loads(dest.read_text('utf8'))['sourceIds'].items()})
