"""Extract individual railways from RailCL and attach surveyed facility records."""
from pathlib import Path
from xml.etree import ElementTree as ET
import json,sys
from shapely.geometry import Polygon, LineString, Point, box
import shapely as sh
from takuhoku import transform,read,write

def generate(folder,config):
    roads=read(folder/'roads.json')
    zone=Polygon(roads['boundary'])
    window=zone.envelope.buffer(.00055)
    members=[]
    for mesh in config['meshes']:
        for file in Path('scraping/fgd_xml').glob('*-'+mesh+'-RailCL-*.xml'):
            for _,o in ET.iterparse(file):
                if not o.tag.endswith('}RailCL'):continue
                if o.findtext('{*}type')==config['railType']:
                    for seq in o.findall('.//{*}posList'):
                        v=list(map(float,seq.text.split()))
                        line=list(zip(v[1::2],v[::2]))
                        if len(line)>1 and window.intersects(LineString(line)):members.append((o.findtext('{*}fid'),line))
                o.clear()
    limits=box(*config['clip'])
    originals=transform([l for _,l in members],'local')
    lines=sh.line_merge(sh.union_all([LineString(l) for l in originals])).intersection(limits)
    tracks=sorted(sh.get_parts(lines),key=lambda l:l.interpolate(.5,normalized=True).y)
    if len(tracks)!=config['count']:raise ValueError('Ambiguous RailCL, review parallel paths and turnouts')
    tracks=[l if l.coords[0]<l.coords[-1] else sh.reverse(l) for l in tracks]
    features=[]
    def add(kind,key,pts,status='estimated',**values):
        features.append(dict(kind=kind,id=config['id']+'-'+key,points=pts,status=status,**values))
    for i,line in enumerate(tracks):
        add('track','track-'+str(i),list(line.coords),'surveyed',sources=[k for (k,_),p in zip(members,originals)
             if LineString(p).intersection(line).length>.01])
    # Vector tiles identify the route, not the two alignments. Keep each
    # clipped fragment with its source ID, including any missing tile limits.
    import ijson
    pieces=[]
    for tile in config['tiles']:
        file=Path('scraping/geojson_tiles')/(tile+'.geojson')
        if not file.exists():continue
        with file.open('rb') as stream:
            for row in ijson.items(stream,'features.item',use_float=True):
                p=row['properties']
                if p.get('rtCode')==config['route'] and window.intersects(LineString(row['geometry']['coordinates'])):
                    pieces.append((p,row['geometry']['coordinates']))
    for i,(l,(p,_)) in enumerate(zip(transform([l for _,l in pieces],'local'),pieces)):
        for j,part in enumerate(sh.get_parts(LineString(l).intersection(limits))):
            if part.length:add('route','route-%d-%d'%(i,j),list(part.coords),'surveyed',source=p['rID'],type=p['snglDbl'])
    for item in config['features']:features.append(dict(item,id=config['id']+'-'+item['id']))
    def at(x):
        points=[l.intersection(LineString([(x,-10000),(x,10000)])) for l in tracks]
        if any(p.geom_type!='Point' or p.is_empty for p in points):raise ValueError('Support requires a unique track section')
        return [x,sum(p.y for p in points)/len(points)]
    for i,x in enumerate(config['supports']):
        add('mast','support-'+str(i),[at(x)],height=7.7,type='portal')
    for item in features:
        if 'section' in item:
            item['points']=[at(x) for x in item.pop('section')]
    fgd=read(folder/'fgd.json')
    # Project each station facade onto its nearest public road edge.
    from stage_faces import prior_coverage
    import math
    road=sh.union_all([prior_coverage(roads['code'])]+[Polygon(r[0],r[1:]) for k in ('carriageways','sidewalks') for r in fgd[k]])
    for o in features:
        if o['kind']!='station':continue
        x,z=o['points'][0]
        side=-1 if o['type']=='north' else 1
        ang=-math.radians(o.get('rotation',0))
        if 'rotation' not in o:
            t=tracks[-1]
            s=t.project(Point(x,z))
            a,b=t.interpolate(s-1),t.interpolate(s+1)
            ang=math.atan2(b.y-a.y,b.x-a.x)
            o['rotation']=-math.degrees(ang)
            x,z=x-7.22*math.sin(ang),z+7.22*math.cos(ang)
            o['points']=[[x,z]]
        front=side*(4.65 if side<0 else 2.25)
        def point(u,v):return x+u*math.cos(ang)-v*math.sin(ang),z+u*math.sin(ang)+v*math.cos(ang)
        samples=[]
        for j in range(41):
            u=(j/40-.5)*o['width']
            start=point(u,front)
            ray=LineString([start,point(u,front+side*15)])
            hits=ray.intersection(road)
            if hits.is_empty:break
            samples.append([u,front+side*Point(start).distance(hits)])
        if len(samples)==41:o['apron']=samples
    for o in features[:]:
        if o['kind']!='crossing':continue
        x,z=o['points'][0]
        t=tracks[0]
        s=t.project(Point(x,z))
        a,b=t.interpolate(s-1),t.interpolate(s+1)
        ang=math.atan2(b.y-a.y,b.x-a.x)
        o['rotation']=-math.degrees(ang)
        def mount(u,v):return [[x+u*math.cos(ang)-v*math.sin(ang),z+u*math.sin(ang)+v*math.cos(ang)]]
        for side in (-1,1):
            attrs=dict(side=side,parent=o['id'],source=o['source'],rotation=o['rotation'],status='estimated')
            u=side*(o['width']/2+.15)
            gated=o['type']=='gated'
            features.append(dict(attrs,kind='warning',id=o['id']+'-lamp-'+str(side),height=4.2 if gated else 3.95,
                type='direction' if gated else 'plain',points=mount(u if gated else -u,side*(6.45 if gated else 4.9))))
            if gated:features.append(dict(attrs,kind='arm',id=o['id']+'-arm-'+str(side),height=.99,width=o['width']*.55,points=mount(u,side*6.07)))
    fgd['railway']={**{k:config[k] for k in ('id','name','gauge','heightProfile','sources','unknown','replaces')},'features':features}
    write(folder/'fgd.json',fgd)
    print('rail tracks',len(tracks),'metres',[round(l.length,1) for l in tracks],'features',len(features))

if __name__=='__main__':generate(Path(sys.argv[1]),read(Path(sys.argv[2])))
