"""Compare only candidate issue windows with the locally available FGD XML."""
from pathlib import Path
from xml.etree import ElementTree as ET
import sys,ijson
sys.path.insert(0,'scripts/generate')
from takuhoku import transform,write,read
import shapely as sh
from shapely.geometry import LineString

out=Path('survey/derived/face-candidates')
def extract():
    rows=[]
    for folder in out.glob('*/review.geojson'):
        with folder.open('rb') as file:
            for item in ijson.items(file,'features.item',use_float=True):
                if item['geometry']['type']=='LineString':
                    rows.append((folder.parent.name,item['properties']['reason'],item['geometry']['coordinates']))
    if not rows:return
    ref=sh.union_all([LineString(l) for _,_,l in rows]).buffer(.00015)
    sh.prepare(ref)
    matches=[]
    for layer in ['RdEdg','RdCompt']:
        for path in Path('scraping/fgd_xml').glob('*64415*-'+layer+'-*.xml'):
            for _,obj in ET.iterparse(path):
                if not obj.tag.endswith('}'+layer):continue
                for seq in obj.findall('.//{*}posList'):
                    v=list(map(float,seq.text.split()))
                    pts=list(zip(v[1::2],v[::2]))
                    if len(pts)>1 and ref.intersects(LineString(pts)):
                        matches.append([layer,obj.findtext('{*}type'),obj.findtext('{*}fid'),pts])
                obj.clear()
    for row,line in zip(matches,transform([o[-1] for o in matches],'local')):row[-1]=line
    cache=out/'issue-xml.json'
    existing=read(cache) if cache.exists() else []
    write(cache,list({(r[0],r[2]):r for r in existing+matches}.values()))
    print('review',len(rows),'xml',len(matches))
if __name__=='__main__':extract()
