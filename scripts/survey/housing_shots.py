"""Write a route sheet without deriving facade details from street images."""
from collections import Counter
import math,sys
from pathlib import Path
from shapely import STRtree
from shapely.geometry import Point,Polygon,LineString
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'import'))
from fetch_plateau import ROOT,save
from extract_plateau import local,geo
from generate.housing import read_json

def bearing(p,t):
    return round((math.degrees(math.atan2(t[0]-p[0],p[1]-t[1]))+366.3)%360,1)%360

def fraction(a,b,w):
    return tuple(x*(1-w)+y*w for x,y in zip(a,b))

def run(key):
    folder=ROOT/'data/areas'/key
    plan=read_json(folder/'housing-resume.json')
    walls=read_json(folder/'housing-progress.json')['entries']
    active=folder/'releases'/plan['release']
    fgd=read_json(active/'fgd.json')
    paths=read_json(active/'roads.json')['roads']
    streets={r['id']:LineString([local(*p) for p in r['points']]) for r in paths}
    outlines=[Polygon(p[0],p[1:]) for p in fgd['buildings']]
    footprints=STRtree(outlines+[Polygon(walls[b['id']]['outline']) for b in plan['buildings'].values()])
    spots={}
    # Only points within surveyed sidewalks, never stand on a road centre line.
    for parts in fgd['sidewalks']:
        walk=Polygon(parts[0],parts[1:]).buffer(-.45)
        if walk.is_empty:continue
        x,y,u,v=walk.bounds
        for i in range(math.floor(x),math.ceil(u)):
            for j in range(math.floor(y),math.ceil(v)):
                if walk.contains(Point(i,j)):spots[(i,j)]=None
    pts=list(spots)
    tree=STRtree([Point(p) for p in pts])
    def sight(a,b):
        mid=fraction(a,b,.5)
        facing=bearing((0,0),(a[1]-b[1],b[0]-a[0]))
        options=[]
        for k in tree.query(Point(mid),predicate='dwithin',distance=29):
            p=pts[k]
            d=math.dist(p,mid)
            heading=bearing(p,mid)
            oblique=abs((heading-facing+180)%360-180)
            if oblique>52 or d<4:continue
            fov=max(abs((bearing(p,c)-heading+180)%360-180) for c in (a,b))*2
            if fov>85:continue
            score=oblique+1.7*abs(d-12)
            options.append((score,p,heading,d,fov))
        for _,p,angle,d,fov in sorted(options):
            if any(len(footprints.query(LineString([p,fraction(fraction(a,b,t),p,.015)]),predicate='intersects')) for t in (.05,.5,.95)):continue
            lon,lat=geo(*p)
            return dict(lat=round(lat,7),lon=round(lon,7),heading=angle,distance=round(d,1),
                        horizontalFov=min(100,max(60,math.ceil(fov+10))))
        return dict(heading=facing)
    routes=[]
    count=Counter()
    for name,group in sorted(plan['streetQueue'].items()):
        line=streets[name]
        entries=[]
        for h in group:
            b=plan['buildings'][h['no']]
            rec=walls[b['id']]
            center=Polygon(rec['outline']).centroid
            lon,lat=geo(center.x,center.y)
            todo={}
            for w in h['priority']:
                wid=w['wall']
                choice=sight(*rec['walls'][wid]['edge'])
                todo[wid]=choice
                count['walls']+=1
                count['spots']+=int('lat' in choice)
            count['houses']+=1
            count['withSpot']+=any('lat' in s for s in todo.values())
            entries.append(dict(no=h['no'],id=b['id'],lat=round(lat,7),lon=round(lon,7),walls=todo))
        routes.append(dict(street=name,group=entries,ends=[list(geo(*c)) for c in (line.coords[0],line.coords[-1])]))
    assert count['houses']==len(plan['streetQueue'])+sum(len(r)-1 for r in plan['streetQueue'].values())
    assert count['walls']==plan['counts']['missingWalls']
    save(folder/'housing-shots.json',dict(release=plan['release'],counts=count,routes=routes))
    print(dict(count))
if __name__=='__main__':run('takuhoku-7-2')
