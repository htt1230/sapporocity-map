"""Create a local, searchable field sheet. Never embed external photographs."""
import csv,json
from pathlib import Path
from roof_review import ROOT,C,R,read_json
from extract_plateau import local

folder=ROOT/'docs/district/housing-roofs'
area=ROOT/'data/areas/takuhoku-7-2'
routes=read_json(area/'housing-shots.json')['routes']
views=read_json(folder/'views.json')
roofs=read_json(area/'housing-roofs.json')['buildings']
reasons={'mixed-tones':'屋根色保留・色むら','aerial-colour-only':'屋根色反映','sample-disagreement':'屋根色保留・標本差',
         'no-core':'内側の面積不足','insufficient-pixels':'標本不足','no-prior-sample':'既存色なし','manual':'個別外観を維持'}
with (folder/'shots.csv').open('w',encoding='utf-8-sig',newline='') as f:
    out=csv.writer(f)
    out.writerow(['路線','道路ID','家屋','建物ID','壁面','家屋緯度','家屋経度','歩道候補緯度','歩道候補経度','撮影方位°','推奨水平画角°','距離m','位置判定','屋根調査'])
    for r,v in zip(routes,views,strict=True):
        assert r['street']==v['street'] and [b['no'] for b in r['group']]==v['ids']
        r['key']=v['key']
        for b in r['group']:
            roof=roofs.get(b['id'],{'use':False,'reason':'manual'})
            x,z=local(b['lon'],b['lat'])
            dx,dz=x-v['x'],z-v['z']
            b.update(u=round(50+100*(C*dx-R*dz)/v['width'],2),v=round(50+150*(R*dx+C*dz)/v['width'],2),
                     use=roof['use'],color=roof.get('sample'),status=reasons[roof['reason']])
            assert 0<b['u']<100 and 0<b['v']<100
            for k,w in b['walls'].items():
                out.writerow([v['key'],v['street'],'家屋'+b['no'],b['id'],k,b['lat'],b['lon'],w.get('lat'),w.get('lon'),w['heading'],
                              w.get('horizontalFov'),w.get('distance'),'歩道上の候補' if 'lat' in w else '要現地確認',b['status']])
template=Path(__file__).with_name('housing_shots.html').read_text(encoding='utf-8')
payload=json.dumps(routes,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
(folder/'index.html').write_text(template.replace('__DATA__',payload),encoding='utf-8')
print({'routes':len(routes),'houses':sum(len(g['group']) for g in routes)})
