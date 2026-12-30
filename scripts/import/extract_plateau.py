"""Read EPSG:6697 CityGML one member at a time. Cache source faces as JSONL."""
from math import atan, sinh, pi, degrees, floor
import json, sys
from xml.etree import ElementTree as ET
from fetch_plateau import ROOT, STORE, acquire
sys.path.insert(0,str(ROOT/'scripts'))
from generate.housing import local, S, OX, OY, C, R
from shapely.geometry import Polygon


def geo(x,z):
    u=(OX+(x*C-z*R)/.4357)/S
    v=(OY+(x*R+z*C)/.4357)/S
    return (u-.5)*360, degrees(atan(sinh(pi*(1-2*v))))


def mesh(lon,lat):
    m,n=floor(lat*120),floor((lon-100)*80)
    return f'{m//80}{n//80}{m%80//10}{n%80//10}{m%10}{n%10}'


def coords(node):
    values = list(map(float,node.text.split()))
    if len(values)%3:
        raise ValueError('Expected 3D coordinates')
    for lat, lon, elev in zip(values[::3],values[1::3],values[2::3]):
        x,z=local(lon,lat)
        yield [round(x,4),elev,round(z,4)]


def features(path):
    for _, obj in ET.iterparse(path):
        if obj.tag.endswith('}Envelope') and not obj.get('srsName','').endswith('6697'):
            raise ValueError('Expected EPSG:6697')
        if not obj.tag.endswith('}cityObjectMember'):
            continue
        b=obj.find('{*}Building')
        if b is not None:
            attrs={k:b.findtext('{*}'+k) or None for k in
                   ('measuredHeight','usage','yearOfConstruction','storeysAboveGround','storeysBelowGround','roofType')}
            for k in ('measuredHeight','storeysAboveGround','storeysBelowGround'):
                if attrs[k] is not None:
                    attrs[k]=float(attrs[k])
            def faces(key):
                return [[list(coords(n)) for n in f.findall('.//{*}posList')]
                        for f in b.findall('.//{*}'+key+'//{*}Polygon') if f.find('.//{*}posList') is not None]
            lod1=faces('lod1Solid')
            lod2=faces('lod2Solid') or faces('lod2MultiSurface')
            z=[p[1] for face in lod1 for ring in face for p in ring]
            base=min(z,default=None)
            floor_faces=[face for face in lod1 if all(abs(p[1]-base)<.001 for p in face[0])]
            footprint=floor_faces or faces('lod0FootPrint') or faces('lod0RoofEdge')
            rings=[[[[x,t] for x,_,t in ring] for ring in face] for face in footprint]
            polygons=[Polygon(f[0],f[1:]).buffer(0) for f in rings]
            p=max(polygons,key=lambda p:p.area,default=None)
            yield dict(attrs,id=b.get('{http://www.opengis.net/gml}id'),sheet=path.name[:8],
                geo=geo(p.centroid.x,p.centroid.y) if p and not p.is_empty else None,
                footprint=rings,area=sum(a.area for a in polygons) or None,ground=base,
                lod1Top=max(z,default=None),lod1=lod1 or None,lod2=lod2 or None,
                texture=[n.text for n in b.findall('.//{*}imageURI')] or None,
                year=2020,source=path.name)
        obj.clear()


def extract(meshes,offline):
    for path,sha in acquire(meshes,offline):
        out=STORE/'cache'/f'{path.name[:8]}-{sha}-v1.jsonl'
        if not out.exists():
            tmp=out.with_suffix('.part')
            with tmp.open('w',encoding='utf8') as f:
                for item in features(path):
                    f.write(json.dumps(item,separators=(',',':'),allow_nan=False)+'\n')
            tmp.replace(out)
        with out.open(encoding='utf8') as f:
            for line in f:
                yield json.loads(line)


if __name__=='__main__':
    from collections import Counter
    print(Counter((bool(b['footprint']),bool(b['lod1']),bool(b['lod2'])) for b in extract(sys.argv[1:],True)))
