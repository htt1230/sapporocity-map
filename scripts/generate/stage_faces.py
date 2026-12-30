"""Stage new faces from already extracted data, preserving traffic and BldA."""
from pathlib import Path
import sys
import shapely as sh
from shapely.geometry import Polygon, LineString
from walk_faces import district_faces,registered_axes
from takuhoku import transform,read,write,extract,towns
def active(folder):
    return folder/'releases'/read(folder/'current.json')['release']

def prior_coverage(code):
    parts=[]
    root=Path('data/areas')
    for record in read(root/'index.json'):
        if record['id']==code:break
        if not record.get('fgd'):continue
        f=read(active(root/record['directory'])/'fgd.json')
        parts.extend(Polygon(p[0],p[1:]) for k in ('carriageways','sidewalks','medians') for p in f.get(k,[]))
    return sh.union_all(parts) if parts else None

def restore_stops(base,traffic):
    sys.path.insert(0,'scripts/import')
    from import_traffic import add_sign,Network,Projection
    west,south,east,north=Polygon(base['boundary']).bounds
    projection=Projection(((west+east)/2,(south+north)/2))
    network=Network(base['roads'],projection)
    signs=traffic['signs']
    for rule in traffic['regulations']:
        if rule['type']!='stop':continue
        direction=rule.get('direction')
        if direction not in (-1,1):
            rule['signReview']='direction-unknown'
            continue
        road=rule['roadId']
        if any(s['modelId']=='stop' and s.get('sourceId')==rule.get('sourceId') and s['roadId']==road for s in signs):continue
        axis=LineString([projection.xy(p) for p in network.roads[road]['points']])
        station=axis.project(sh.Point(projection.xy(rule['points'][0])))
        add_sign(signs,network,projection,[],dict(rule,id=rule['sourceId']),road,station,direction,'stop','stop')
    print('stop signs',sum(s['modelId']=='stop' for s in signs))

def review(dest,base,traffic,fgd):
    # Category counts can overlap. Keep geometry and the original reason,
    # not just a total that could be mistaken for distinct defect sites.
    rows=[(k,line) for k,lines in fgd['unresolved'].items() for line in lines]
    tracks=transform([line for _,line in rows],'geo') if rows else []
    features=[dict(type='Feature',properties={'reason':reason,'lengthM':round(LineString(line).length,3)},
                   geometry=dict(type='LineString',coordinates=points))
              for (reason,line),points in zip(rows,tracks)]
    for rule in traffic['regulations']:
        if rule['type']=='stop' and not rule.get('direction') and rule.get('points'):
            features.append(dict(type='Feature',properties={'reason':'stopDirection',
                'roadId':rule['roadId'],'sourceId':rule.get('sourceId')},
                geometry=dict(type='Point',coordinates=rule['points'][0])))
    write(dest/'review.geojson',dict(type='FeatureCollection',name=base['code'],features=features))

def stage(base,traffic,fgd,dest,raw=None,previous=None):
    dest.mkdir(parents=True,exist_ok=True)
    axes=registered_axes(base)
    # The measurements of a phased release can continue to the next node
    # outside the town. Reuse the same survey extent when restaging.
    source_boundary=base['boundary']
    if base.get('roadsOnly') and base.get('source',{}).get('parent'):
        extent=Path('survey/derived')/base['code']/'survey-boundary.json'
        source_boundary=read(extent)
    survey=Polygon(transform(source_boundary,'local'))
    window=survey.buffer(32).envelope
    if raw:
        fgd['sourceIds']={}
        fgd['raw']={}
        for k in ('edge','walk','median'):
            fgd[k]=transform([g['coordinates'] for _,g in raw[k]],'local') if raw[k] else []
            fgd['raw'][k]=fgd[k]
            fgd['sourceIds'][k]=[p['fid'] for p,_ in raw[k]]
    def network(k):
        return sh.union_all([LineString(p) for p in fgd.get(k,[])],grid_size=.00001).intersection(window)
    from walk_faces import extraction_window
    window=extraction_window(survey,network('edge'))
    outer,walk,median=map(network,('edge','walk','median'))
    from walk_faces import select_road
    road,cuts,dangles,bad,gaps=select_road(outer,window,axes)
    if road.area>window.area*.75 or not bad.is_empty:raise ValueError('Invalid road network')
    district_faces(fgd,road,outer,walk,median,window,axes,previous,Polygon(transform(base['boundary'],'local')))
    from walk_faces import classify_gaps
    xml=Path('survey/derived/face-candidates/issue-xml.json')
    paths=[(fid,line) for _,kind,fid,line in read(xml) if kind=='庭園路等'] if xml.exists() else []
    classify_gaps(fgd,gaps,paths)
    restore_stops(base,traffic)
    fgd['unresolved']['edge']=[list(l.coords) for l in sh.get_parts(sh.line_merge(sh.union_all([cuts,dangles])))]
    for key,obj in [('fgd',fgd),('roads',base),('traffic',traffic)]:write(dest/(key+'.json'),obj)
    review(dest,base,traffic,fgd)
    print(base['code'],[len(fgd[k]) for k in ('carriageways','sidewalks','medians')],{k:len(l) for k,l in fgd['unresolved'].items()})

if __name__=='__main__':
    previous=None
    for code in sys.argv[1:]:
        folder=Path('data/areas')/code
        source=active(folder) if (folder/'current.json').exists() else Path('survey/derived/face-candidates')/code
        base,traffic,fgd=[read(source/(k+'.json')) for k in ('roads','traffic','fgd')]
        # Retain the surveyed lots when the existing BldA & road records
        # are copied verbatim. Do not promote sites from an unrelated build.
        if (folder/'residential-sites.json').exists():
            sites=read(folder/'residential-sites.json')
            if sites['release']==source.name:fgd['siteSourceRelease']=source.name
        target=Path('survey/derived/face-candidates')/code
        cache=Path('survey/derived')/code/'features.json'
        if cache.exists():raw=read(cache)
        elif code in ('takuhoku-7-2','takuhoku-7-8'):raw=extract(towns())
        else:
            # Never use another town's geometry as the default dataset.
            original=fgd.get('raw',{})
            if not original.get('edge') or 'walk' not in original:
                raise ValueError('Missing extracted boundaries for '+code)
            for k in ('edge','walk','median'):fgd[k]=original.get(k,[])
            raw=None
        if previous is None:previous=prior_coverage(base['code'])
        stage(base,traffic,fgd,target,raw,previous)
        coverage=sh.union_all([Polygon(r[0],r[1:]) for k in ('carriageways','sidewalks','medians') for r in fgd[k]])
        previous=coverage if previous is None else previous.union(coverage)
