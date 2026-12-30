"""Independent GSI roof evidence. Process only held rectangular footprints."""
import os, json, math
from hashlib import sha256
from statistics import median
from pathlib import Path
from shapely.geometry import Polygon
from survey.roof_review import ROOT, OX, OY, C, R, read_json, med
from PIL import Image
folder=Path(os.environ['TEMP'])/'takuhoku-ortho'
area=ROOT/'data/areas/takuhoku-7-2'
db=read_json(area/'housing-roofs.json')
progress=read_json(area/'housing-progress.json')['entries']
tiles=Image.new('RGB',(1024,768))
for k,digest in db['tiles'].items():
 a,b=map(int,k.split('-'))
 f=folder/(k+'.jpg')
 assert sha256(f.read_bytes()).hexdigest()==digest
 tiles.paste(Image.open(f),((a-234019)*256,(b-96166)*256))
def xy(x,z):
 return OX-234019*256+(x*C-z*R)/.4357,OY-96166*256+(x*R+z*C)/.4357
def mix(a,b,t): return tuple(x+(y-x)*t for x,y in zip(a,b))
def detect(ring,axis):
    a,b,c,d=ring[axis:]+ring[:axis]
    size=math.dist(a,b)
    # independent transects across the putative ridge, omitting roof margins
    bands=[]
    for t in [.20,.35,.5,.65,.80]:
        p,q=mix(a,d,t),mix(b,c,t)
        pixels=[tiles.getpixel(tuple(map(math.floor,xy(*mix(p,q,k/40))))) for k in range(6,35)]
        best=None
        for k in range(5,len(pixels)-4):
            l,h=pixels[:k],pixels[k:]
            x,y=med(l),med(h)
            residual=sum(math.dist(x,v) for v in l)+sum(math.dist(y,v) for v in h)
            candidate=(residual/len(pixels),(k+5.5)/40,math.dist(x,y),x,y)
            if best is None or candidate<best:best=candidate
        bands.append(best)
    delta,steps,dist,first,last=zip(*bands)
    contrast=math.dist(med(first),med(last))
    return dict(axis=axis,span=round(size,2),breaks=steps,contrast=round(contrast,2),error=round(median(delta),2),first=med(first),last=med(last))

def paired(ring,axis):
    # Use interleaved strips. Exclude any pixel sampled by the five fit lines.
    a,b,c,d=ring[axis:]+ring[:axis]
    def pix(p,q,r):return tuple(map(math.floor,xy(*mix(p,q,r))))
    fit={pix(mix(a,d,t),mix(b,c,t),k/40) for t in [.2,.35,.5,.65,.8] for k in range(6,35)}
    rows=[]
    for t in [.125,.275,.425,.575,.725,.875]:
        p,q=mix(a,d,t),mix(b,c,t)
        left,right=[{pix(p,q,k/20) for k in ks}-fit for ks in (range(4,8),range(13,17))]
        if min(len(left),len(right))<2:return []
        x,y=[med([tiles.getpixel(v) for v in side]) for side in (left,right)]
        rows.append(round(sum(x)-sum(y)))
    return rows

def select(audit=None):
    resume=read_json(area/'housing-resume.json')
    archive=read_json(area/'housing.json')['observations']
    candidates={}
    order=[v['no'] for homes in resume['streetQueue'].values() for v in homes]
    assert len(order)==len(set(order))==len(resume['buildings'])
    for no in order:
        entry=resume['buildings'][no]
        uid=entry['id']
        e=db['buildings'].get(uid)
        item={'status':'protected-or-no-sample'}
        if audit is not None:audit[no]=item
        if not e or entry['individual'] or entry['verified'] or uid in archive:continue
        item['status']=e['reason']
        reviewed=e['use'] and e['reason']=='aerial-colour-only'
        if not reviewed and (e['use'] or e['reason']!='mixed-tones'):
            continue
        row=progress[uid]
        ring=row['outline']
        assert entry['id']==uid and row['roofSample']==e['sample'] and ring[0]==e['anchor']
        item['status']='outline-incompatible'
        g=Polygon(ring)
        box=g.minimum_rotated_rectangle
        if not g.is_valid or g.area/box.area<.98:continue
        frame=ring
        if len(ring)!=4:
            if g.hausdorff_distance(box)>.025:continue
            frame=list(box.exterior.coords)[:4]
        opts=[detect(frame,i) for i in (0,1)]
        best=max(opts,key=lambda x:x['contrast']/(1+x['error']))
        splits=best['breaks']
        item.update(status='tone-break-unstable',axis=best['axis'],breaks=splits,
                    contrast=best['contrast'],error=best['error'])
        if min(splits)<.4 or max(splits)>.62 or max(splits)-min(splits)>.08 or best['error']>11:
            continue
        if reviewed:
            # Only for independent, previously accepted colour swatches.
            # Require >8:1 contrast/residual and consistent side across all
            # six unused strips (>=20 mean RGB levels at every pair).
            checks=paired(frame,best['axis'])
            item.update(status='paired-strips-inconclusive',paired=checks)
            if not checks or best['contrast']<8*max(1,best['error']) or best['error']>8:continue
            sign=1 if sum(best['first'])>sum(best['last']) else -1
            if min(sign*c for c in checks)<60 or abs(median(splits)-.5)>.045:continue
            if abs(median(splits)-.5)*best['span']>.4357:continue
        elif best['contrast']<55:
            item['status']='weak-contrast'
            continue
        # Observed colour break only. Neither a pitch measurement nor an eave survey.
        span=best['span']
        height=row['height']
        # Bound the speculative rise. LOD1 solid height is NOT an eaves measurement.
        rise=min(span*.22, height*.24, max(0,height-entry['lod1Height']))
        if rise<.45:
            item['status']='height-inconclusive'
            continue
        item['status']='estimated'
        candidates[uid]=dict(no=e['no'],fid=entry['fid'],ring=ring,sourceToken=e['token'],
            tiles=e['tiles'],sample=e['sample'],height=height,**best,
            color='#%02x%02x%02x'%tuple(max((best['first'],best['last']),key=sum)),
            overhang=.14,split=median(splits),rise=round(rise,3),status='estimated')
        if reviewed:
            candidates[uid].update(paired=checks,color=e['sample'],lod1Height=entry['lod1Height'])
        if frame is not ring:
            candidates[uid]['frame']=frame
    return candidates

if __name__=='__main__':
    items=select()
    target=ROOT/'src/generated/roof-estimates.js'
    body='// Generated by scripts/survey/roof_estimates.py. GSI seamlessphoto + BldA / PLATEAU Sapporo. Unverified.\n'
    body+='export const estimates = '+json.dumps(items,indent=2,sort_keys=True)+'\n'
    target.write_text(body,encoding='utf8')
    print('Provisional roofs:',len(items))
