"""Extract the local road network and building candidates without network I/O."""
import argparse
from collections import Counter
import json
from pathlib import Path
from subprocess import run

import ijson
import shapely as sh
from shapely.geometry import shape, Polygon, LineString, mapping
from verify_fgd import verify
from walk_faces import district_faces,select_road,registered_axes

def transform(data, op):
    script = """
    import {local,geo} from './src/geo.js'
    import fs from 'node:fs'
    const convert = p => typeof p[0]==='number' ? %s(p) : p.map(convert)
    process.stdout.write(JSON.stringify(convert(JSON.parse(fs.readFileSync(0,'utf8')))))
    """ % op
    return json.loads(run(['node','--input-type=module','-e',script],input=json.dumps(data),
                          text=True,capture_output=True,check=True).stdout)


parser = argparse.ArgumentParser()
parser.add_argument('--area', type=Path, default=Path('data/areas/takuhoku-7-2'))
parser.add_argument('--validate', action='store_true', help='check existing generated files without importing raw data')
parser.add_argument('--report', type=Path, help='detail JSON output for --validate')
parser.add_argument('--source', type=Path, default=Path('scraping'))
parser.add_argument('--patch', type=Path, help='defaults to AREA/walk-edits.geojson when present')
args = parser.parse_args()
area = args.area
if args.validate:
    verify(area,transform,update=False,report_path=args.report)
    raise SystemExit(0)
base = json.loads((area/'roads.json').read_text())
zone = Polygon(base['boundary'])
scope = zone.buffer(.00036)
counts = Counter()
features = []
raw_lines=[]
source_ids = {}
garden_paths=[]
# Include the already-rendered approaches, without extending the district.
vectors = json.loads(Path('survey/vector.json').read_text())

existing=[vectors[k] for k in ('north','west','east')]+vectors['arms'][1:]
routes = transform(existing, 'geo')
coverage = scope.union(sh.union_all([LineString(r) for r in routes]).buffer(.00065))
for file in ['fgd_boundaries', 'kita_ward_merged']:
    with (args.source/(file+'.geojson')).open('rb') as src:
        for f in ijson.items(src,'features.item',use_float=True):
            p, g = f['properties'], f['geometry']
            kind = p.get('_fgd_type',p.get('_layer'))
            counts[file,kind,p.get('type') if kind in ('RdEdg','RdCompt') else '',g['type']]+=1
            if kind not in ('RdEdg','RdCompt','BldA','rdcl'): continue
            coords = g['coordinates']
            if not coords: continue
            pt = coords
            while isinstance(pt[0],list): pt=pt[0]
            if kind=='BldA':
                if not scope.envelope.covers(sh.Point(pt)): continue
                rings = [coords] if g['type']=='LineString' else coords if g['type']=='Polygon' else [
                    ring for poly in coords for ring in poly]
                if not all(len(r)>=4 and r[0]==r[-1] for r in rings): continue
                if g['type']=='LineString': g=dict(type='Polygon',coordinates=rings)
                geom=shape(g)
                if geom.is_valid and zone.covers(geom): features.append(('bldg',g))
            elif kind=='RdEdg' and p.get('type')=='庭園路等':
                if coverage.intersects(shape(g)):
                    garden_paths.extend((p.get('fid'),list(line.coords)) for line in sh.get_parts(shape(g))
                                        if line.geom_type=='LineString')
            elif kind=='rdcl' or p.get('type') in ('真幅道路','歩道','分離帯'):
                geom=shape(g)
                if coverage.intersects(geom):
                    layer={'真幅道路':'lot_border','歩道':'curb','分離帯':'median'}.get(p.get('type'),'rdcl')
                    source_ids.setdefault(layer,[]).append(p.get('fid'))
                    if layer!='rdcl':raw_lines.append((layer,g['coordinates']))
                    features.append((layer if kind!='rdcl' else 'rdcl',g))
print(counts)
patch=args.patch or area/'walk-edits.geojson'
manual=[]
if patch.is_file():
    with patch.open('rb') as stream:
        for f in ijson.items(stream,'features.item',use_float=True):
            k=f['properties']['_layer']
            if k in ('curb','lot_border') and f['geometry']['type']=='LineString':
                manual.append((k,f['geometry']))
features.extend(manual)
coords=transform([base['boundary']]+[g['coordinates'] for k,g in features],'local')
zone=Polygon(coords[0])
window=zone.buffer(24).envelope
layers={k:[] for k in ['lot_border','curb','median','rdcl','bldg']}
for (k,g),c in zip(features,coords[1:]):
    geom=shape(dict(g,coordinates=c))
    layers[k].extend(sh.get_parts(geom))
manual_coords=coords[len(coords)-len(manual):] if manual else []
edited={k:[c for (layer,_),c in zip(manual,manual_coords) if layer==k]
        for k in ('lot_border','curb')}
def original(k):
    # Keep the accepted baseline available if a patch is not topologically
    # valid. adjustFaces applies each explicit correction exactly once.
    return sh.union_all(layers[k][:-len(edited[k])] if edited[k] else layers[k])
outer=original('lot_border')
walk=original('curb')
axes=sh.union_all([LineString(r) for r in transform([r['points'] for r in base['roads']],'local')])
# Keep the connected road face threaded by the district graph, not the lots.
road,cuts,dangles,invalid,gaps=select_road(outer.intersection(window),window,axes)
insufficient=road.area>window.area*.75 or road.intersection(axes).length<.6*axes.length
def paths(g):
    return [list(l.coords) for l in sh.get_parts(sh.line_merge(g)) if l.length>.05]
corridor=sh.union_all([LineString(r) for r in existing]).buffer(31).union(window)
# Within the district use only the perimeter of the selected road face.
# Outside it the existing network constrains corresponding sections.
perimeter=road.boundary.difference(window.boundary.buffer(.00002))
edge=sh.union_all([perimeter,outer.intersection(corridor).difference(window)])
output={'edge':paths(edge), 'walk':paths(walk.intersection(corridor)),
        'height':6,'buildings':[], 'manualEdge':edited['lot_border'], 'manualWalk':edited['curb']}
tags={'curb':'walk','lot_border':'edge','median':'median'}
output['sourceIds']={tags[k]:ids for k,ids in source_ids.items() if k in tags}
output['raw']={k:[] for k in tags.values()}
for (name,_),points in zip(raw_lines,transform([p for _,p in raw_lines],'local')):
    output['raw'][tags[name]].append(points)
walks,unresolved=district_faces(output,road,outer,walk,sh.union_all(layers['median']),window,registered_axes(base))
from walk_faces import classify_gaps
garden_local=transform([pts for _,pts in garden_paths],'local') if garden_paths else []
classify_gaps(output,gaps,[(fid,line) for (fid,_),line in zip(garden_paths,garden_local)])
output['unresolved']['edge']=paths(sh.union_all([cuts,dangles,invalid]))
print('sidewalk polygons',len(walks),'m²',round(sum(p.area for p in walks),2),
      'unclosed curb m',round(unresolved.length,2))
review=[]
def add(k,g):
    if not g.is_empty:
        review.append((k,mapping(g)))
for k in ['lot_border','curb','median','rdcl']:
    for line in layers[k]:
        for part in sh.get_parts(line.intersection(window)):
            if part.length: add(k,part)
for line in sh.get_parts(axes): add('axis',line)
for face in walks: add('walk_face',face)
for line in sh.get_parts(unresolved): add('issue',line)
for g in (cuts,dangles,invalid):
    for line in sh.get_parts(g): add('issue',line)
for poly in layers['bldg']:
    add('bldg',poly)
    if base.get('fgdBuildings',False) and poly.disjoint(road): output['buildings'].append(mapping(poly)['coordinates'])
print('blocks',len(road.interiors),'buildings',len(output['buildings']),'unresolved',dangles.length)
def save(name,obj):
    (area/name).write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':')))

save('comparison.geojson',{'type':'FeatureCollection','features':[
    dict(type='Feature',properties={'_layer':k},geometry=dict(g,coordinates=c))
    for (k,g),c in zip(review,transform([g['coordinates'] for k,g in review],'geo'))]})

if insufficient:
    raise ValueError('Review open boundaries in comparison.geojson before replacing fgd.json')
save('fgd.json',output)
verify(area,transform)
