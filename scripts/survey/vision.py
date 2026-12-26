"""Local-only selection, rectification and conservative proposal extraction."""
import hashlib
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import cv2 as cv
import numpy as np
from PIL import Image, ImageOps

def read(path, default=None):
    return json.loads(path.read_text(encoding="utf-8-sig")) if path.is_file() else default

def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + "\n"
    if path.exists() and path.read_text(encoding="utf8") == text:
        return
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf8")
    tmp.replace(path)

def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()

def fingerprint(path):
    with path.open("rb") as fh:
        return hashlib.file_digest(fh, "sha256").hexdigest()

def picture(path):
    with Image.open(path) as src:
        return cv.cvtColor(np.asarray(ImageOps.exif_transpose(src).convert("RGB")), cv.COLOR_RGB2BGR)

def metadata(path):
    with Image.open(path) as src:
        ex = src.getexif()
        gps = ex.get_ifd(34853)
        result = dict(date=ex.get_ifd(34665).get(36867, ex.get(306)), size=src.size)
        def degrees(key):
            a,b,c = map(float,gps[key])
            return (a+b/60+c/3600)*(-1 if gps.get(key-1) in ("S","W") else 1)
        if 2 in gps and 4 in gps:
            result["coordinates"] = [degrees(2),degrees(4)]
        if 17 in gps:
            result["headingReference"] = str(gps.get(16,"?"))
            if gps.get(16)=="T":
                result["heading"] = float(gps[17])
    return result

def movies(path, folder, interval):
    exe=shutil.which("ffmpeg")
    if not exe:
        import imageio_ffmpeg
        exe=imageio_ffmpeg.get_ffmpeg_exe()
    # Actual PTS, including variable frame rate input. Decode once, full resolution.
    step=max(.2,float(interval))
    cmd=[exe,"-nostdin","-hide_banner","-loglevel","info","-i",str(path),"-an",
         "-vf",f"setpts=PTS-STARTPTS,select='isnan(prev_selected_t)+gte(t-prev_selected_t,{step})',showinfo",
         "-fps_mode","vfr","-q:v","2","-y",str(folder/"frame-%06d.jpg")]
    out=subprocess.run(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.PIPE,check=True).stderr.decode(errors="replace")
    times=[float(n) for n in re.findall(r"\bpts_time:\s*([-+.0-9eE]+)",out)]
    meta={}
    gps=re.search(r"location[^\n]*?:\s*([+-]\d+\.\d+)([+-]\d+\.\d+)",out)
    if gps:
        meta["coordinates"]=[float(gps[1]),float(gps[2])]
        meta["locationScope"]="clip-only"
    date=re.search(r"creation_time\s*:\s*(\S+)",out)
    if date: meta["date"]=date[1]
    if not times: raise ValueError("no decoded video frames")
    for i,t in enumerate(times,1):
        p=folder/f"frame-{i:06d}.jpg"
        name=f"{path.stem}-{i:06d}-{round(t*1000):010d}ms.jpg"
        p.replace(folder/name)
        yield folder/name,dict(meta,seconds=t)

def quality(im):
    gray=cv.cvtColor(im,cv.COLOR_BGR2GRAY)
    h,w=gray.shape
    if max(w,h)>800:
        gray=cv.resize(gray,(round(w*800/max(w,h)),round(h*800/max(w,h))),interpolation=cv.INTER_AREA)
    small=cv.resize(gray,(9,8),interpolation=cv.INTER_AREA)
    sig=np.packbits(small[:,1:]>small[:,:-1]).tobytes().hex()
    sharp=float(cv.Laplacian(gray,cv.CV_64F).var())
    clipped=float(np.mean((gray<8)|(gray>248)))
    return dict(size=[w,h],dhash=sig,focus=round(sharp,2),clipped=round(clipped,3),
                exclude="blur" if sharp<18 else "exposure" if clipped>.70 else None),gray

def similar(prev,gray):
    # Reject a near-duplicate only when keypoints indicate negligible motion.
    orb=cv.ORB_create(450)
    a,x=orb.detectAndCompute(prev,None)
    b,y=orb.detectAndCompute(gray,None)
    if x is None or y is None:return False
    pairs=cv.BFMatcher(cv.NORM_HAMMING,crossCheck=True).match(x,y)
    ds=[math.dist(a[m.queryIdx].pt,b[m.trainIdx].pt) for m in pairs if m.distance<45]
    return len(ds)>=12 and np.median(ds)<3

def ingest(path,cache,step):
    key=digest([fingerprint(path),step,"media-v3"])
    folder=cache/"media"/key
    stored=read(folder/"index.json")
    if stored and all((folder/r["frame"]).exists() for r in stored if r["frame"]):
        return stored
    folder.mkdir(parents=True,exist_ok=True)
    isvideo=path.suffix.lower() in (".mov",".mp4",".m4v",".avi",".mkv")
    frames=movies(path,folder,step) if isvideo else [(path,metadata(path))]
    rows=[]
    prev=None
    for p,meta in frames:
        im=picture(p)
        info,gray=quality(im)
        if not info["exclude"] and prev is not None:
            if (int(prev[0],16)^int(info["dhash"],16)).bit_count()<=7 and (np.array_equal(prev[1],gray) or similar(prev[1],gray)):
                info["exclude"]="duplicate"
        if not info["exclude"]:prev=info["dhash"],gray
        rows.append(dict(meta,**info,key=key,frame=p.name if isvideo else None))
    save(folder/"index.json",rows)
    return rows

def rectify(image,quad,span,rise):
    # TL, TR, BR, BL as seen from outside, after EXIF correction.
    q=np.float32(quad)
    if q.shape!=(4,2) or not np.isfinite(q).all() or not cv.isContourConvex(q) or cv.contourArea(q,oriented=True)<100:
        raise ValueError("bad facade quadrilateral")
    if np.any(q<0) or np.any(q>np.float32([image.shape[1],image.shape[0]])):
        raise ValueError("quadrilateral outside image")
    scale=min(100,1600/max(rise,span))
    w,h=round(span*scale),round(rise*scale)
    if min(w,h)<40:raise ValueError("short wall")
    mat=cv.getPerspectiveTransform(q,np.float32([[0,0],[w-1,0],[w-1,h-1],[0,h-1]]))
    return cv.warpPerspective(image,mat,(w,h))

def color(rgb):
    return "#%02x%02x%02x"%tuple(int(i) for i in rgb[::-1])

def extract(im,width,height):
    h,w=im.shape[:2]
    gray=cv.cvtColor(im,cv.COLOR_BGR2GRAY)
    hsv=cv.cvtColor(im,cv.COLOR_BGR2HSV)
    veg=cv.inRange(hsv,(27,42,20),(89,255,255))
    wall=(veg==0)&(gray>=max(35,np.percentile(gray,32)))&(gray<249)
    if wall.sum()<100:raise ValueError("wall obscured")
    tone=np.median(im[wall],axis=0)
    def region(y,z):
        roi=im[y:z][wall[y:z]]
        return np.median(roi,axis=0) if len(roi) else tone
    top,bottom=region(0,h//2),region(h//2,h)
    lines=cv.HoughLinesP(cv.Canny(gray,65,150),1,np.pi/180,30,minLineLength=max(14,w//6),maxLineGap=9)
    horizontal=vertical=0
    slopes=[]
    for x,y,u,v in ([] if lines is None else lines[:,0,:]):
        if abs(y-v)<4:horizontal+=1
        if abs(x-u)<4:vertical+=1
        if max(y,v)<h*.32 and abs(u-x)>w*.16 and .16<abs((v-y)/(u-x))<2:
            slopes.append(int(np.sign((v-y)/(u-x))))
    material="horizontal siding" if horizontal>9 and horizontal>vertical*2 else "vertical siding" if vertical>10 and vertical>horizontal*2 else None
    roof="gable" if len(set(slopes))==2 else "sloped" if slopes else None
    cut=float(np.median(gray[wall]))*.72
    mask=np.uint8((gray<cut)&(veg==0))*255
    mask=cv.morphologyEx(mask,cv.MORPH_CLOSE,np.ones((5,5),np.uint8))
    proposals=[]
    for cnt in cv.findContours(mask,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)[0]:
        x,y,a,b=cv.boundingRect(cnt)
        aw,bh=a*width/w,b*height/h
        fill=cv.contourArea(cnt)/(a*b)
        if not (.27<aw<8 and .24<bh<4 and fill>.54 and x>0 and x+a<w):continue
        base=(h-y-b)*height/h
        typ="window"
        if aw>3.2 and base<.6:typ="garage/carport"
        elif aw>3 and bh<1.45:typ="balcony"
        elif base<.55 and bh>1.6 and aw<1.8:typ="door"
        elif aw>3.2 or bh>2.7:continue
        frame=np.vstack((im[max(0,y-3):y,x:x+a].reshape(-1,3),im[y:y+b,x-3 if x>=3 else 0:x].reshape(-1,3)))
        proposals.append(dict(kind=typ,local=[round(1-(x+a/2)/w,5),round(base+bh/2,3),round(aw,3),round(bh,3)],
                              frame=color(np.median(frame,axis=0)),confidence=round(.65*fill,2)))
    proposals.sort(key=lambda q:(q["local"][1],q["local"][0]))
    return dict(status="candidate",confidence=.4,paint=color(tone),finish=material,
                bands=[color(top),color(bottom)] if np.linalg.norm(top-bottom)>38 else [],
                roofHint=roof,roofColor=None,objects=proposals,
                vegetation=round(np.mean(veg>0).item(),3),occlusionReview=bool(np.mean(veg>0)>.18),
                fenceHint=bool(vertical>15),pavementHint=bool(np.mean(hsv[int(h*.9):,:,1]<40)>.75),
                windowCount=sum(q["kind"]=="window" for q in proposals))

def compare(a,b,width,height):
    f=extract(a,width,height)
    g=extract(b,width,height)
    diffs=[]
    remaining=list(g["objects"])
    for obj in f["objects"]:
        candidates=[q for q in remaining if q["kind"]==obj["kind"]]
        if not candidates:diffs.append("missing");continue
        u,y,w,h=obj["local"]
        def distance(q):
            v,z,*_=q["local"]
            return math.hypot((u-v)*width,y-z)
        q=min(candidates,key=distance)
        if distance(q)>.24 or max(abs(w-q["local"][2]),abs(h-q["local"][3]))>.25:diffs.append("layout")
        remaining.remove(q)
    if remaining:diffs.append("extra")
    if f["windowCount"]!=g["windowCount"]:diffs.append("count")
    if bool(f["bands"])!=bool(g["bands"]):diffs.append("bands")
    if f["roofHint"]!=g["roofHint"]:diffs.append("roof")
    if math.dist(bytes.fromhex(f["paint"][1:]),bytes.fromhex(g["paint"][1:]))>68:diffs.append("paint")
    # Edge-distance diagnostic in rectified wall metres, insensitive to one-pixel shifts.
    def edges(im):
        # Ignore pixels interpolated with the background at the four cut edges.
        return cv.Canny(cv.cvtColor(im,cv.COLOR_BGR2GRAY),70,160)[3:-3,3:-3]
    ea,eb=edges(a),edges(b)
    def miss(x,y):
        return np.mean(cv.distanceTransform(255-y,cv.DIST_L2,3)[x>0]*width/a.shape[1]>.14) if x.any() else 1.
    fraction=float(max(miss(ea,eb),miss(eb,ea)))
    if fraction>.45:diffs.append("contour")
    return dict(differences=sorted(set(diffs)),edgeMiss=round(fraction,3),status="要修正" if diffs else "目視確認待ち")
