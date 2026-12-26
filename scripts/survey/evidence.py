"""Local, content addressed photo observations. No automatic publication."""
from pathlib import Path
import math
import sys
import subprocess
from collections import defaultdict
from vision import read, save, digest, fingerprint, picture, ingest, rectify, extract, quality, similar
sys.path.append(str(Path(__file__).resolve().parents[1]))
from generate.housing import local

def heading(edge):
    (x,z),(u,v)=edge
    return round((math.degrees(math.atan2(z-v,x-u))+6.3)%360,1)

def candidates(meta,entries):
    if "coordinates" not in meta or meta.get("locationScope")=="clip-only":return []
    x,z=local(*reversed(meta["coordinates"]))
    possible=[]
    for bid,row in entries.items():
        for wid,wall in row["walls"].items():
            (a,b),(c,d)=wall["edge"]
            if (x-a)*(d-b)-(z-b)*(c-a)<=0:continue
            dx,dz=(a+c)/2-x,(b+d)/2-z
            distance=math.hypot(dx,dz)
            if distance>45:continue
            angle=math.degrees(math.atan2(dx,-dz))+6.3
            offset=abs((angle-meta.get("heading",angle)+180)%360-180)
            if offset<=meta.get("horizontalFov",80)/2:
                possible.append((distance+.65*offset,bid,wid))
    return [dict(id=b,wall=w) for _,b,w in sorted(possible)[:4]]

def analyze(inbox,cache,entries,selected,step):
    assigned=read(inbox/"assignments.json",{})
    results=defaultdict(list)
    log=[]
    recent={}
    vision=fingerprint(Path(__file__).with_name("vision.py"))
    for path in sorted(inbox.rglob("*")):
        if path.suffix.lower() not in (".png",".jpg",".jpeg",".webp",".tif",".tiff",".mov",".mp4",".m4v",".avi",".mkv"):continue
        name=path.relative_to(inbox).as_posix()
        tasks=assigned.get(name,[])
        if tasks and any(t.get("id") not in entries for t in tasks):
            raise ValueError("unknown assignment ID")
        if tasks and not any(t.get("id") in selected for t in tasks):continue
        try: frames=ingest(path,cache,step)
        except (ValueError,OSError,subprocess.CalledProcessError) as err:
            log.append(dict(file=name,exclude=type(err).__name__))
            continue
        for t in tasks:
            if t["id"] in selected and not 0<=t.get("frame",0)<len(frames):
                log.append(dict(file=name,id=t["id"],exclude="missing-frame"))
        for i,frame in enumerate(frames):
            source=cache/"media"/frame["key"]/frame["frame"] if frame["frame"] else path
            tasks_i=[q for q in tasks if q.get("frame",0)==i]
            for t in tasks_i or [{}]:
                if t and t["id"] not in selected:continue
                meta=dict(frame,file=name,index=i)
                meta.update(t.get("camera",{}))
                if "coordinates" in t.get("camera",{}):meta.pop("locationScope",None)
                log.append(meta)
                if meta["exclude"]:continue
                if not t:
                    meta["suggestions"]=candidates(meta,entries)
                    continue
                bid,wid=t["id"],t["wall"]
                meta.update(id=bid,wall=wid)
                wall=entries[bid]["walls"].get(wid)
                if not wall:
                    meta["exclude"]="invalid-wall"
                    continue
                if not t.get("quad"):
                    meta["exclude"]="needs-quad"
                    continue
                identity=digest([vision,frame["key"],i,t,wall["edge"],entries[bid]["height"]])
                target=cache/"features"/(identity+".json")
                view=(bid,wid,meta.get("heading"))
                prev=recent.get(view)
                recent[view]=(frame,source)
                if prev and (int(prev[0]["dhash"],16)^int(frame["dhash"],16)).bit_count()<=6:
                    pair=cache/"similar"/(digest([str(prev[1]),prev[0]["key"],identity])+".json")
                    same=read(pair)
                    if same is None:
                        same=source==prev[1] or similar(quality(picture(prev[1]))[1],quality(picture(source))[1])
                        save(pair,same)
                    if same:
                        meta["exclude"]="duplicate"
                        continue
                data=read(target)
                if data is None:
                    w=math.dist(*wall["edge"])
                    h=t.get("rise",entries[bid]["height"])
                    try:
                        im=rectify(picture(source),t["quad"],w,h)
                        data=extract(im,w,h)
                        data.update(span=w,rise=h,roofColor=entries[bid]["roofSample"],roofColorSource="existing sample")
                    except ValueError as err:
                        data={"error":str(err)}
                    save(target,data)
                item=dict(key=identity,id=bid,wall=wid,frame=i,file=name,features=data,
                          camera={k:meta[k] for k in ("coordinates","heading","modelFov","eye","pitch") if k in meta},
                          aspect=frame["size"][0]/frame["size"][1],quad=t["quad"],source=str(source))
                results[bid].append(item)
                meta["candidate"]=identity
    save(cache/"intake.json",log)
    return results,log

def approve(item,row,approval,layer):
    """Only reviewed values. Do not overwrite an accepted wall, even after reruns."""
    bid,wid=item["id"],item["wall"]
    feature=item["features"]
    if approval.get("confirmed") is not True or "error" in feature:raise ValueError("review required")
    if row["walls"][wid].get("source"):raise ValueError("edit the existing individual survey")
    key="local-"+item["key"]
    old=layer["buildings"].get(bid,{}).get("walls",{}).get(wid,{})
    if old.get("source")==key:return
    if old.get("source"):raise ValueError("already reviewed")
    indices=approval.get("objects",[])
    windows,doors=[],[]
    for i in indices:
        if not isinstance(i,int) or not 0<=i<len(feature["objects"]):raise ValueError("invalid object")
        obj=feature["objects"][i]
        if obj["kind"]=="window":windows.append(obj["local"]+[1,0,obj["frame"]])
        elif obj["kind"]=="door":doors.append(obj["local"]+[obj["frame"]])
        else:raise ValueError("unsupported component requires manual correction")
    wall=dict(edge=row["walls"][wid]["edge"],status="個別モデリング済み",source=key,
              confidence=feature["confidence"],windows=windows,doors=doors)
    if approval.get("paint"):wall["paint"]=feature["paint"]
    wall.update({k:v for k,v in approval.get("corrections",{}).items()
                 if k in ("paint","finish","frame","windows","doors","colors","vertical","balcony","vestibule")})
    if not any(wall.get(k) for k in ("paint","windows","doors","finish","colors","balcony","vestibule")):
        raise ValueError("empty approval")
    for u,y,w,h,*_ in wall["windows"]+wall["doors"]:
        if not (0<w<=2*min(u,1-u)*feature["span"] and 0<h<=2*min(y,row["height"]-y)+.01):
            raise ValueError("opening outside wall")
    profile=dict(paint="#b7bec3",frame="#888888",finish="render",plinth=.25,
                 roof=row["roofSample"],roofForm="unknown",provisional=True)
    profile.update({k:v for k,v in approval.get("profile",{}).items() if k in ("roof","roofForm","peak","plinth")})
    if profile["roofForm"]=="gable" and (len(row["outline"])!=4 or not 0<profile.get("peak",0)<row["height"]):
        raise ValueError("gable requires four sides and a valid peak")
    if profile["roofForm"] not in ("unknown","flat","gable"):raise ValueError("unsupported roof")
    last=profile["plinth"]
    for lo,hi,color in wall.get("colors",[]):
        if not last<=lo<hi<=row["height"]-profile.get("peak",0):raise ValueError("overlapping bands")
        last=hi
    record=layer["buildings"].setdefault(bid,dict(referenceRing=row["outline"],status="個別モデリング済み",
        primaryView=key,profile=profile,site={"source":[key]},
        walls={k:dict(edge=v["edge"],status="未調査") for k,v in row["walls"].items()}))
    record["walls"][wid]=wall
    layer["views"][key]=dict(type="reviewed-local",candidate=item["key"])
