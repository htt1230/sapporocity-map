"""Check freestanding garages against final road triangles and walking solids."""
import argparse
import json
import math
from pathlib import Path
import shapely as sh
import numpy as np
from shapely.affinity import rotate, translate


def plan(row, shell=True):
    _,_,x,z,w,d,a,*style=row
    c,s=math.cos(a),math.sin(a)
    # Include projecting roof and door trim. Use a conservative envelope.
    half=w/2+(.085 if shell else 0)
    back=d/2+(.105 if shell else 0)
    front=-d/2-(.22 if shell else 0)
    return sh.Polygon([(x+c*u-s*v,z+s*u+c*v) for u,v in
                       [(-half,front),(-half,back),(half,back),(half,front)]])


def check(file, propose=False):
    data=json.loads(file.read_text())
    garages=data['garages']
    raw=[plan(row,False) for row in garages]
    obstacles=[]
    found=set()
    centers={(round(g.centroid.x,3),round(g.centroid.y,3)):i for i,g in enumerate(raw)}
    for ring in data['footprints']:
        p=sh.Polygon(ring)
        if p.area<1e-8:
            continue
        own=centers.get((round(p.centroid.x,3),round(p.centroid.y,3)))
        if own is not None and p.hausdorff_distance(raw[own])>.001:
            own=None
        if own is not None:
            found.add(own)
        else:
            obstacles.append(p.buffer(0))
    if len(found)!=len(raw):
        raise ValueError("Rendered garage footprints do not match survey")
    roads=[sh.Polygon(pts) for kind,*pts in data['triangles']]
    tree=sh.STRtree(roads)
    index=sh.STRtree(obstacles)
    changes=[]
    errors=[]
    for i,row in enumerate(garages):
        g=plan(row)
        street=sh.union_all([roads[k] for k in tree.query(g.buffer(4)) if roads[k].area>1e-9])
        if street.is_empty:
            raise ValueError(f"Missing road geometry near {row[0]}")
        blocking=sh.union_all([p for p in [obstacles[k] for k in index.query(g.buffer(4))]+[plan(o) for j,o in enumerate(garages) if i!=j] if p.distance(g)<4])
        if not (street.intersects(g) or blocking.intersects(g)):
            continue
        print(row[0],round(street.intersection(g).area,3),round(blocking.intersection(g).area,3))
        errors.append(row)
        if not propose:
            continue
        n,j,x,z,w,d,a,*style=row
        block=rotate(translate(sh.union_all([street,blocking]),-x,-z),-a,origin=(0,0),use_radians=True).buffer(.025)
        sh.prepare(block)
        u,v=np.meshgrid(np.arange(-2.,2.01,.05),np.arange(-.55,2.61,.05))
        u,v=u.ravel(),v.ravel()
        cost=(1.5*u)**2+v*v
        score=float("inf")
        best=None
        minimum=max(d*.68,4.01 if d>4 else .9)
        for length in np.arange(d,minimum-.0001,-.05):
            penalty=(0 if length==d else 1.8+((d-length)*2.5)**2)
            mask=cost+penalty<score
            if not mask.any():
                break
            dx,dz=u[mask],v[mask]
            rects=sh.box(dx-w/2-.085,dz-length/2-.22,dx+w/2+.085,dz+length/2+.105)
            good=np.where(~sh.intersects(block,rects))[0]
            if not len(good):
                continue
            k=good[np.argmin(cost[mask][good])]
            score=cost[mask][k]+penalty
            c,s=math.cos(a),math.sin(a)
            best=[round(x+c*dx[k]-s*dz[k],3),round(z+s*dx[k]+c*dz[k],3),w,round(length,3),a,*style]
        if best:
            changes.append([n,j,row[2:],best])
            garages[i]=[n,j,*best]
            print('  delta',round(best[0]-x,2),round(best[1]-z,2),round(best[3]-d,2))
        else:
            print('  unresolved',n)
    print('checked',len(garages),'conflicts',len(errors),'proposed',len(changes))
    if propose:
        file.with_name('proposals.json').write_text(json.dumps(changes))
    elif errors:
        raise SystemExit(1)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('file',type=Path)
    parser.add_argument('--propose',action='store_true')
    opts=parser.parse_args()
    check(opts.file,opts.propose)
