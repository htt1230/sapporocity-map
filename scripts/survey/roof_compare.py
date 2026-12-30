"""Measure median RGB deviation on inset roof pixels in the real map."""
from roof_review import C,R,ROOT,read_json,Image,Polygon,Point,med,rgb,math,median,sys,save
folder=ROOT/'docs/district/housing-roofs'
area=ROOT/'data/areas/takuhoku-7-2'
houses=read_json(area/'housing-progress.json')['entries']
roofs=read_json(area/'housing-roofs.json')['buildings']
by_no={a['no']:(uid,a) for uid,a in roofs.items() if a['use']}
version=sys.argv[1]
results={}
for view in read_json(folder/'views.json'):
    paths=[folder/k/(view['key']+'.jpg') for k in ('before',version)]
    if version=='trial' and not paths[1].exists():continue
    images=[Image.open(path) for path in paths]
    w,h=images[0].size
    assert images[1].size==(w,h)
    scale=min(w,h*1.5)/view['width']
    for no in view['ids']:
        if no not in by_no:continue
        uid,rec=by_no[no]
        def screen(x,z):
            dx=x-view['x']
            dz=z-view['z']
            return w/2+w*(C*dx-R*dz)/view['width'],h/2+1.5*h*(R*dx+C*dz)/view['width']
        core=Polygon([screen(*p) for p in houses[uid]['outline']]).buffer(-1.25*scale)
        x,y,u,v=map(int,core.bounds)
        step=max(1,int(.45*scale))
        pts=[(i,j) for i in range(x,u,step) for j in range(y,v,step) if core.contains(Point(i,j))]
        assert len(pts)>12
        colors=[med([im.getpixel(p) for p in pts]) for im in images]
        delta=[round(math.dist(rgb(rec['median']),x),2) for x in colors]
        results[no]=dict(street=view['key'],source=rec['median'],rgb=colors,difference=delta)
    for im in images:im.close()
if version=='after':assert len(results)==len(by_no)
if not results:raise ValueError('No rendered views to compare')
save(folder/version/'comparison.json',results)
print(dict(n=len(results),median=[round(median(x['difference'][j] for x in results.values()),2) for j in (0,1)],exceptions=[k for k,x in results.items() if x['difference'][0]<=x['difference'][1]]))
