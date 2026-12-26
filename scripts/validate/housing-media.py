"""Synthetic calibration fixtures only. Never writes to the production survey."""
from pathlib import Path
from tempfile import TemporaryDirectory
import math
import subprocess
import sys
import cv2 as cv
import numpy as np
import imageio_ffmpeg
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"survey"))
from evidence import analyze, approve, candidates
from vision import save, picture, rectify, extract, compare, ingest, read
from pipeline import generate

def test(root):
    src=root/"input"
    cache=root/"cache"
    src.mkdir()
    image=np.full((480,800,3),175,np.uint8)
    for x,y,w,h in [(100,95,120,95),(470,95,140,110),(280,265,90,200)]:
        cv.rectangle(image,(x,y),(x+w,y+h),(47,48,50),-1)
    for x in range(20,800,40):
        cv.circle(image,(x,26),5,(125,125,125),-1)
    def store(name,img):
        (src/name).write_bytes(cv.imencode(".png",img)[1].tobytes())
    store("front.png",image)
    store("blur.png",cv.GaussianBlur(image,(61,61),20))
    assert ingest(src/"blur.png",cache,.5)[0]["exclude"]=="blur"
    full=[[0,0],[799,0],[799,479],[0,479]]
    quad=[[70,44],[755,5],[718,465],[45,422]]
    warp=cv.getPerspectiveTransform(np.float32(full),np.float32(quad))
    oblique=cv.warpPerspective(image,warp,(800,480))
    rect=rectify(oblique,quad,8,4.8)
    result=extract(rect,8,4.8)
    assert result["windowCount"]==2
    assert any(o["kind"]=="window" and abs(o["local"][0]-.8)<.01 for o in result["objects"])
    assert any(o["kind"]=="door" for o in result["objects"])
    assert compare(image,rect,8,4.8)["differences"]==[],compare(image,rect,8,4.8)
    missing=image.copy()
    missing[70:210,80:235]=175
    assert "count" in compare(image,missing,8,4.8)["differences"]
    video=src/"clip.mp4"
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),"-loglevel","error","-loop","1","-i",str(src/"front.png"),
                    "-t","1.3","-r","8","-pix_fmt","yuv420p",str(video)],check=True)
    frames=ingest(video,cache,.5)
    assert len(frames)>=2 and any(r["exclude"]=="duplicate" for r in frames)
    assert ingest(video,cache,.5)==frames
    folder=Path("data/areas/takuhoku-7-2")
    entries=read(folder/"housing-progress.json")["entries"]
    bid=next(k for k,r in entries.items() if r["status"]=="未調査" and 7<math.dist(*r["walls"]["W0"]["edge"])<10)
    task=dict(id=bid,wall="W0",quad=full,rise=4.8)
    save(src/"assignments.json",{"front.png":[task]})
    items,log=analyze(src,cache,entries,{bid},.5)
    item=items[bid][0]
    feature=cache/"features"/(item["key"]+".json")
    stamp=feature.stat().st_mtime_ns
    assert analyze(src,cache,entries,{bid},.5)[0]==items
    assert stamp==feature.stat().st_mtime_ns
    layer=dict(views={},buildings={})
    review=dict(confirmed=True,objects=[0,1,2],paint=True,corrections={"finish":"brick"})
    approve(item,entries[bid],review,layer)
    before=repr(layer)
    approve(item,entries[bid],dict(confirmed=True,objects=[]),layer)
    assert before==repr(layer)
    built=generate(folder,cache,[bid],layer)[bid]
    assert built["detailed"] and built["count"]==2
    assert not generate(folder,cache,[bid],dict(views={},buildings={}))[bid]["detailed"]
    print("Synthetic photo, perspective, blur, video, duplicate rejection, comparison, cache, review and geometry OK")

with TemporaryDirectory() as name:test(Path(name))
