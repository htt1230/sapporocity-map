"""Validate the actual Three.js triangles and write the review overlay."""
import json
import ijson
from pathlib import Path
from subprocess import run, PIPE
from tempfile import TemporaryDirectory, NamedTemporaryFile
import numpy as np
import shapely as sh
from shapely.geometry import Polygon, mapping, Point, LineString

def verify(area,transform,*,update=True,report_path=None):
    fgd=json.loads((area/'fgd.json').read_text())
    directory=TemporaryDirectory()
    tmp=Path(directory.name)
    command=['node','scripts/validate/fgd.mjs',str(area),str(tmp)]
    # Validate the same boundary-driven meshes as main.js. Never bake
    # differences against one version of the renderer into a later release.
    if update:
        fgd.pop('walkFill',None)
        fgd.pop('roadCut',None)
    run(command,check=True,stdout=None if update else PIPE)
    surfaces=json.loads((tmp/'surfaces').read_text())
    zone=Polygon(transform(json.loads((area/'roads.json').read_text())['boundary'],'local'))
    window=zone.buffer(18).envelope
    def mesh(name):
        triangles=sh.polygons(np.asarray(json.loads((tmp/name).read_text())).reshape(-1,3,2))
        return sh.union_all(triangles[sh.intersects(triangles,window)]).intersection(window)
    old,new=mesh('old'),mesh('new')
    slabs=sh.polygons(np.asarray(surfaces['floor']).reshape(-1,3,2))
    tree=sh.STRtree(slabs[sh.area(slabs)>1e-9])
    walk=sh.union_all(slabs[sh.area(slabs)>1e-9])
    report=list(surfaces['issues'])
    axes=json.loads((area/'roads.json').read_text())['roads']
    axis_lines=[LineString(p) for p in transform([r['points'] for r in axes],'local')]
    road_index=sh.STRtree(axis_lines)
    def issue(code,p,**fields):
        i=road_index.nearest(p)
        report.append(dict(code=code,x=round(p.x,4),z=round(p.y,4),
                           roadId=axes[i]['id'] if i is not None else None,**fields))
    for road,line in zip(axes,axis_lines):
        p=line.interpolate(.5,normalized=True)
        if not line.is_simple or not line.is_valid:
            issue('road-axis-invalid',p,id=road['id'])
        width=road.get('width')
        if not isinstance(width,(int,float)) or not np.isfinite(width) or width<=0:
            issue('road-width-invalid',p,id=road['id'])
        for a,b in road.get('centerExclusions',[]):
            if not (0<a<b<line.length):
                issue('center-exclusion-invalid',p,id=road['id'])
    def array(name):
        return sh.polygons(np.asarray(surfaces[name]).reshape(-1,3,2))
    grass=sh.union_all(array('meadow'))
    if update: print('meadow vs sidewalk m²',round(grass.intersection(walk).area,6))
    def overlap(faces, union, code):
        if float(sh.area(faces).sum())-union.area <= .01:
            return
        a,b=sh.STRtree(faces).query(faces,predicate='intersects')
        unique=a<b
        overlap=sh.intersection(faces[a[unique]],faces[b[unique]])
        areas=sh.area(overlap)
        if areas.size and areas.max()>0:
            issue(code,overlap[areas.argmax()].representative_point(),area=round(float(areas.sum()),6))

    raw,paint=[sh.union_all(array(k)) for k in ['rawPaint','line']]
    overlap(array('line'),paint,'paint-overlap')
    if 'districtRoad' in surfaces:
        district_faces=array('districtRoad')
        district=sh.union_all(district_faces)
        overlap(district_faces,district,'road-self-overlap')
        outside=district.difference(zone.buffer(22))
        for polygon in sh.get_parts(outside):
            if polygon.area>.01:
                issue('district-pavement-outside',polygon.representative_point(),area=round(polygon.area,6))
    if update: print('paint vs sidewalk m²',*[round(p.intersection(walk).area,6) for p in [raw,paint]])
    all_road=sh.union_all(sh.polygons(np.asarray(json.loads((tmp/'new').read_text())).reshape(-1,3,2)))
    for code,geometry in (
        ('meadow-over-walk',grass.intersection(walk)),
        ('paint-over-walk',paint.intersection(walk)),
        ('paint-outside-road',paint.difference(all_road)),
    ):
        for polygon in sh.get_parts(geometry):
            if polygon.area>.0001: issue(code,polygon.representative_point(),area=round(polygon.area,6))
    for i,rings in enumerate(fgd.get('sidewalks',[])):
        planned=Polygon(rings[0],rings[1:])
        if not planned.is_valid:
            issue('invalid-walk',planned.representative_point(),id=f'walk-{i}')
            continue
        # Road overlaps identify the areas that require a new seam or road footprint.
        missing=planned.intersection(zone.buffer(5)).difference(walk.buffer(.015))
        for p in sh.get_parts(missing):
            if p.area>.025: issue('walk-missing',p.representative_point(),id=f'walk-{i}',area=round(p.area,4))
    for o in surfaces['items']:
        if o['kind']!='pole': continue
        foot=Point(o['xz']).buffer((.137 if o['modelId']=='steel' else .183)*o['scale'])
        if new.intersection(foot).area>1e-8:
            issue('pole-on-road',foot.centroid,id=o['id'])
        if not walk.buffer(.005).covers(foot):
            issue('pole-outside-walk',foot.centroid,id=o['id'])
    kept=[]
    for i,rings in enumerate(fgd['buildings']):
        p=Polygon(rings[0],rings[1:])
        if p.disjoint(new) and not len(tree.query(p,predicate='intersects')):
            kept.append(rings)
        else:
            issue('building-over-pavement',p.representative_point(),id=f'building-{i}')
    if update: print('building exclusions',len(fgd['buildings'])-len(kept))
    fgd['buildings']=kept
    if update: (area/'fgd.json').write_text(json.dumps(fgd,separators=(',',':')))
    def index(lines):
        return sh.STRtree([sh.LineString(l) for l in lines])
    def errors(idx,points):
        return idx.query_nearest(points,all_matches=False,return_distance=True)[1]
    edges,walk_index=index(fgd['edge']),index(fgd['walk'])
    for key,rows in surfaces['wide'][0].items():
        a,b=[np.asarray(m[key]) for m in surfaces['wide']]
        for j,idx in enumerate([walk_index,edges]):
            take=lambda data:sh.points(data[:,2*j:2*j+2].reshape(-1,2))
            mask=sh.distance(take(a),take(b))>.001
            if update and mask.any():
                print(key,j,mask.sum(),'before/after m',*[round(errors(idx,take(x)[mask]).mean(),4) for x in (a,b)])
    # Same source stations for both meshes. A curb absent from the old mesh
    # is measured against the nearest carriageway boundary.
    curb=sh.line_merge(sh.multilinestrings(sh.linestrings(np.asarray(surfaces['curb']).reshape(-1,2,2)))).intersection(window)
    stations=[]
    for l in sh.get_parts(sh.multilinestrings([sh.LineString(p) for p in fgd['walk']]).intersection(zone)):
        stations.extend(sh.line_interpolate_point(l,np.arange(.25,l.length,.5)))
    for surface in (old,new):
        idx=sh.STRtree(sh.get_parts(surface.boundary))
        d=errors(idx,stations)
        if update: print('district sidewalk n, mean, p95, max m',len(d),*[round(x,4) for x in (d.mean(),np.percentile(d,95),d.max())])
    from collections import Counter
    by_type = dict(Counter(o['code'] for o in report))
    if not update:
        if report_path is None:
            with NamedTemporaryFile(prefix=area.name+'-fgd-',suffix='.json',delete=False) as file:
                report_path=Path(file.name)
        report_path.write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({"area":area.name,"roads":len(axes),"sidewalks":len(fgd.get('sidewalks',[])),
                          "facilities":len(surfaces['items']),"findings":len(report),
                          "byType":by_type,"report":str(report_path.resolve())},ensure_ascii=False))
        return
    print('issues',by_type)
    (area/'validation.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
    directory.cleanup()
    with (area/'comparison.geojson').open('rb') as src:
        output={'type':'FeatureCollection','features':[
            f for f in ijson.items(src,'features.item',use_float=True)
            if f['properties']['_layer'] not in ('surface','rim','walk_mesh','check')]}
    rows=[(k,mapping(p)) for k,g in [('surface',new),('rim',curb),('walk_mesh',walk)]
          for p in sh.get_parts(g.simplify(.01)) if p.length>.03]
    rows.extend(('check',mapping(Point(o['x'],o['z']))) for o in report)
    coords=transform([p['coordinates'] for k,p in rows],'geo')
    details=iter(report)
    output['features'].extend(dict(type='Feature',properties={'_layer':k,**(next(details) if k=='check' else {})},geometry=dict(p,coordinates=c))
                              for (k,p),c in zip(rows,coords))
    (area/'comparison.geojson').write_text(json.dumps(output,separators=(',',':')))
