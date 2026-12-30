"""Derive local ground reflectance and potential vegetation from cached GSI tiles."""
import argparse
import hashlib
import json
import os
from pathlib import Path

import cv2
import numpy as np
from housing import C, R, OX, OY, read_json


def build(area, cache):
    release = read_json(area / 'current.json')['release']
    fgd = read_json(area / 'releases' / release / 'fgd.json')
    aerial = read_json(area / 'housing-roofs.json')
    hints = read_json(area / 'frontages.json')
    assert aerial['zoom'] == 18
    # Same projected metre frame as geo.js. Sample cell centres, not corners.
    vertices = np.vstack([poly[0] for poly in fgd['carriageways']+fgd['buildings']])
    x0, z0 = np.floor(vertices.min(axis=0) - 6)
    x1, z1 = np.ceil(vertices.max(axis=0) + 6)
    scale = .4
    rows, cols = np.ceil([(z1-z0)/scale, (x1-x0)/scale]).astype(int)
    z, x = (np.indices((rows, cols), dtype=np.float32)+.5)*scale
    x += x0
    z += z0
    px, py = (x*C-z*R)/.4357, (x*R+z*C)/.4357
    left, upper = int((px.min()+OX)//256), int((py.min()+OY)//256)
    right, lower = int((px.max()+OX)//256), int((py.max()+OY)//256)
    source = np.zeros(((lower-upper+1)*256, (right-left+1)*256, 3), np.uint8)
    used = {}
    for j in range(upper, lower+1):
        for i in range(left, right+1):
            name = f'{i}-{j}'
            file = cache / (name+'.jpg')
            if not file.exists():
                continue
            raw = file.read_bytes()
            sha = hashlib.sha256(raw).hexdigest()
            if name in aerial['tiles'] and aerial['tiles'][name] != sha:
                raise ValueError(f'Changed tile {name}')
            used[name] = sha
            u, v = (i-left)*256, (j-upper)*256
            source[v:v+256, u:u+256] = cv2.imdecode(np.frombuffer(raw,np.uint8),1)
    raster = cv2.remap(source, px+np.float32(OX-left*256-.5), py+np.float32(OY-upper*256-.5), cv2.INTER_LINEAR)
    b,g,r = cv2.split(raster.astype(np.float32))
    light = .25*r+.59*g+.16*b

    def mask(polys):
        out = np.zeros((rows,cols),np.uint8)
        for poly in polys:
            rings = [np.rint((np.asarray(ring)-[x0,z0])/scale-.5).astype('int32') for ring in poly]
            cv2.fillPoly(out,rings,1)
        return out.astype(bool)

    road = mask(fgd['carriageways']+fgd['sidewalks']+fgd['medians'])
    built = mask(fgd['buildings'])
    clear = cv2.distanceTransform((~built).astype('uint8'),cv2.DIST_L2,5)*scale
    # Do not bake roof colours, parked cars, or aerial shadows into the PBR lighting.
    def blur(v, sigma):
        return cv2.GaussianBlur(v.astype('float32'),(0,0),sigma)
    chroma = np.maximum.reduce([r,g,b])-np.minimum.reduce([r,g,b])
    green = np.minimum(g-r, (g-b)*.82+1)
    leafy = (green>4.7)&(g>59)&(r>39)
    valid = (~road)&(clear>.82)&(light>76)&(light<192)&((chroma<26)|leafy)&(b-r<15)&((r-b<19)|leafy)
    if valid.mean()<.035:
        raise ValueError('Insufficient ground samples')
    # Infill uncertain cells from nearby accepted samples. Keep greens at their
    # observed edges instead of extending tree colour across entire driveways.
    rgb = raster[:,:,::-1].astype('float32')
    fill = np.full_like(rgb,[133,129,120])
    for sigma in [10,3.5,1.1]:
        weight = blur(valid,sigma)[:,:,None]
        mean = blur(rgb*valid[:,:,None],sigma)/np.maximum(.001,weight)
        fill = np.where(weight>.19,mean,fill)
    # Robust local colour instead of details of objects above the ground.
    mixed = np.where(valid[:,:,None],.24*rgb+.76*fill,fill)
    mixed = cv2.medianBlur(mixed.astype(np.uint8),5).astype('float32')
    neutral = mixed.mean(axis=2,keepdims=True)
    tone = (neutral-137)*.68+113
    # Suppress the blue cast of shaded pavement. Keep warm soil colours.
    residual = (mixed-neutral).clip(-13,13)
    residual[:,:,2] = np.minimum(1,residual[:,:,2])
    color = tone+.83*residual+[3,0,-7]
    density = blur(leafy & valid,.93)
    color += density[:,:,None]*[-7,0,-22]
    color = np.clip(color,42,194).astype('uint8')
    # Encode data separately from surface geometry. No raw imagery is shipped.
    path = area/'ground-colour.png'
    assert cv2.imwrite(str(path),color[:,:,::-1])

    # Find local canopy maxima in textured green, not uniform, open lawns.
    excluded = road | (clear<.86)
    for a,c,d,e in hints.get('clearPlanting',[]):
        excluded |= (x>=a)&(x<=d)&(z>=c)&(z<=e)
    turf = (density>.42)&~excluded
    distance = cv2.distanceTransform(turf.astype('uint8'),cv2.DIST_L2,5)*scale
    variation = blur(np.abs(light-blur(light,1.8)),2.2)
    # A broad grass patch alone is not evidence of a crown. Contrast must
    # occur within green pixels, not exclusively along a building edge.
    nearby = blur(turf,2.6)
    avg = blur(light*turf,2.6)/np.maximum(.001,nearby)
    spread = np.sqrt(np.maximum(0,blur(light*light*turf,2.6)/np.maximum(.001,nearby)-avg*avg))
    score = blur(density,1.6)*np.minimum(variation,16)*np.minimum(distance,2.7)
    maxima = (score==cv2.dilate(score,np.ones((7,7),np.uint8))) & (score>2.1)
    plants = []
    for j,i in sorted(zip(*np.where(maxima)),key=lambda pt:-score[pt]):
        if spread[j,i]<7.5 or variation[j,i]<4.2:
            continue
        width = distance[j,i]
        tree = width>=1.13 and variation[j,i]>6.9 and score[j,i]>6.8
        h = np.clip(1.98*width+.5,2.75,6.7) if tree else np.clip(width*.91,.52,1.54)
        if any((a-x[j,i])**2+(c-z[j,i])**2<(.44*(k+h)+.7)**2 for a,c,k,_ in plants):
            continue
        tint = np.clip(color[j,i].astype(float)*[.81,.93,.69],31,137).astype(int)
        plants.append([round(float(x[j,i]),2),round(float(z[j,i]),2),round(float(h),2),'#%02x%02x%02x'%tuple(tint)])
    # One representative clump per small patch, denser on unmown margins.
    herbs = []
    for j in range(1,rows-1,3):
        for i in range(1,cols-1,3):
            patch = density[j-1:j+2,i-1:i+2]*turf[j-1:j+2,i-1:i+2]
            a,c = np.unravel_index(patch.argmax(),patch.shape)
            k,l = j+a-1,i+c-1
            if patch[a,c]<.51 or not leafy[k,l] or (variation[k,l]<3.8 and distance[k,l]>1.5):
                continue
            height = np.clip(.089+.012*variation[k,l]+.08*(1-density[k,l]),.09,.32)
            herbs.append([round(float(x[k,l]),2),round(float(z[k,l]),2),round(float(height),2)])
    meta = dict(release=release, source=aerial['source'], captureDate=aerial['captureDate'],
                tiles=used, zoom=18, frame=[x0,z0,cols*scale,rows*scale],
                raster=path.name, pixelMetres=scale, groundSamples=int(valid.sum()),
                status='地表色は写真標本と周辺補間。樹木・低木・草丈は緑域の推定。樹種・本数は未確認。',
                frontage=hints['plantings'], plants=plants, herbs=herbs)
    (area/'land-cover.json').write_text(json.dumps(meta,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
    print(dict(frame=meta['frame'],tiles=len(used),pixels=int(valid.sum()),green=int(turf.sum()),
               tree=sum(h>2 for _,_,h,_ in plants),woody=len(plants),herbs=len(herbs)))

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('area',type=Path)
    parser.add_argument('--cache',type=Path,default=Path(os.environ.get('TEMP','/tmp'))/'takuhoku-ortho')
    args = parser.parse_args()
    build(args.area,args.cache)
