"""Run from repository root. Never publish raw photos, GPS or candidate features."""
import argparse
from collections import Counter
from pathlib import Path
import json
import os
import subprocess
from evidence import analyze, approve, heading
from vision import read, save, digest, fingerprint, compare, rectify, picture

ROOT=Path(__file__).resolve().parents[2]
HERE=Path(__file__).resolve().parent
STATES=["未調査","資料不足","外観解析済み","生成済み","比較検証済み","要修正"]

def generate(directory,cache,ids,layer):
    if not ids:return {}
    plan=cache/"batch.json"
    save(plan,dict(ids=ids,approved=layer))
    raw=subprocess.check_output(["node",str(HERE/"generate.mjs"),str(directory),str(plan)],cwd=ROOT)
    return json.loads(raw)

def render(cache,rows,items,version):
    jobs=[]
    for item in items:
        bid,wid=item["id"],item["wall"]
        camera=item["camera"]
        if "error" in item["features"] or not rows[bid]["detailed"]:continue
        if not all(k in camera for k in ("coordinates","heading","modelFov","eye","pitch")):continue
        key=digest([item["key"],version[bid]])
        item["comparisonKey"]=key
        if (cache/"renders"/(key+".json")).exists():continue
        jobs.append(dict(key=key,id=bid,wall=wid,camera=camera,aspect=item["aspect"],rise=item["features"]["rise"]))
    if jobs:
        folder=cache/"renders"
        save(folder/"jobs.json",jobs)
        subprocess.run(["node","scripts/validate/housing-browser.cjs"],cwd=ROOT,check=True,
              env=dict(os.environ,HOUSING_JOBS=str(folder/"jobs.json"),SHOTS=str(folder)))
    for item in items:
        if not item.get("comparisonKey"):continue
        key=item["comparisonKey"]
        path=cache/"renders"/(key+".json")
        result=read(path)
        if not result:raise ValueError("no comparison output")
        if "status" not in result:
            f=item["features"]
            w,h=f["span"],f["rise"]
            try:
                a=rectify(picture(item["source"]),item["quad"],w,h)
                b=rectify(picture(path.with_suffix(".jpg")),result["quad"],w,h)
                result.update(compare(a,b,w,h))
            except ValueError:
                result.update(status="要修正",differences=["registration"])
            save(path,result)
        item["comparison"]=result

def summarize(row,items,errors):
    walls={}
    for wid,wall in row["walls"].items():
        candidates=[o for o in items if o["wall"]==wid]
        status=wall["status"]
        if status=="個別モデリング済み":status="生成済み"
        if status=="未調査":status="外観解析済み" if candidates else "資料不足"
        if any("error" in o["features"] or o.get("comparison",{}).get("differences") for o in candidates):
            status="要修正"
        walls[wid]=dict(status=status,heading=heading(wall["edge"]),views=len(candidates))
    needs=[w for w,v in walls.items() if v["status"]!="比較検証済み"]
    status="資料不足"
    if row["detailed"]:status="生成済み"
    elif items:status="外観解析済み"
    if errors or any(w["status"]=="要修正" for w in walls.values()):status="要修正"
    elif not needs and row["status"]=="比較検証済み" and row.get("complete"):status="比較検証済み"
    return dict(status=status,detailed=row["detailed"],openings=row["count"],walls=walls,
                missing=needs,siteReview=status!="比較検証済み",original=row["status"])

def report(folder,cache,ledger,metrics):
    rows=ledger["buildings"]
    counts=Counter(r["status"] for r in rows.values())
    summary=dict(total=len(rows),processed=sum(r["status"]!="未調査" for r in rows.values()),
                 detailed=sum(r["detailed"] for r in rows.values()),openings=sum(r["openings"] for r in rows.values()),
                 walls=sum(len(r["walls"]) for r in rows.values()),needsEvidence=sum(bool(r["missing"] or r["siteReview"]) for r in rows.values()),
                 states={k:counts[k] for k in STATES})
    ledger["summary"]=summary
    save(folder/"housing-work.json",ledger)
    lines=["# 住宅の不足資料", "",
           "方位は対象壁を正面に見る方向の目安（真北0°、時計回り）。道路から安全に撮れる範囲のみ。各面の外壁・開口・玄関と、棟単位で屋根・外構・全体照合の記録を確認する。生成済みには部分反映を含む。","","|建物ID|状態|未照合の壁面と撮影方位|屋根・外構等の再確認|","|---|---|---|---|"]
    for bid,r in rows.items():
        if not r["missing"] and not r["siteReview"]:continue
        shots=" ".join(f'{w} {r["walls"][w]["heading"]}°' for w in r["missing"])
        lines.append(f'|{bid}|{r["status"]}|{shots}|{"要" if r["siteReview"] else "済"}|')
    text="\n".join(lines)+"\n"
    path=folder/"housing-needed.md"
    if not path.exists() or path.read_text(encoding="utf8")!=text:path.write_text(text,encoding="utf8")
    print(json.dumps(dict(summary,**metrics),ensure_ascii=False))

def run(args):
    folder=ROOT/"data"/"areas"/args.area
    cache=ROOT/"survey"/"derived"/args.area
    inbox=ROOT/"survey"/"inbox"/args.area
    progress=read(folder/"housing-progress.json")["entries"]
    survey=read(folder/"housing-survey.json")
    approved=read(folder/"housing-approved.json",dict(views={},buildings={}))
    houses={h["id"]:h for h in read(folder/"housing.json")["houses"]}
    if houses.keys()!=progress.keys():raise ValueError("refresh housing-progress first")
    ledger=read(folder/"housing-work.json",dict(buildings={}))
    rows=ledger["buildings"]
    for bid,row in progress.items():
        rows.setdefault(bid,dict(status="未調査",original=row["status"],detailed=False,openings=0,
              walls={w:dict(status="未調査",heading=heading(v["edge"])) for w,v in row["walls"].items()},
              missing=list(row["walls"]),siteReview=True))
    if rows.keys()!=houses.keys():raise ValueError("check removed IDs before changing the ledger")
    ids=list(progress)
    if args.id:
        ids=list(dict.fromkeys(k for group in args.id for k in group.split(",")))
        if not set(ids)<=houses.keys():raise ValueError("unknown ID")
    elif args.pilot:ids=list(survey["buildings"])[:5]
    elif args.exceptions:ids=[i for i in ids if rows[i]["status"]=="要修正"]
    elif args.unresearched:ids=[i for i in ids if rows[i]["status"] in ("未調査","資料不足") and progress[i]["status"]=="未調査"]
    if args.inspect:
        if not args.id or len(ids)!=1:raise ValueError("specify one --id")
        print(json.dumps(read(cache/"records"/(ids[0]+".json"),rows[ids[0]]),ensure_ascii=False))
        return
    if not ids:
        print(json.dumps({"selected":0,"generated":0,"cached":0}))
        return
    results,log=analyze(inbox,cache,progress,set(ids),args.step)
    approvals=read(inbox/"review.json",{})
    errors={i:[] for i in ids}
    items=[item for i in ids for item in results[i]]
    for item in items:
        key,bid=item["key"],item["id"]
        if key not in approvals:continue
        try:approve(item,progress[bid],approvals[key],approved)
        except ValueError as err:errors[bid].append(str(err))
    for meta in log:
        if meta.get("id") and meta.get("exclude") in ("needs-quad","invalid-wall","missing-frame"):
            errors[meta["id"]].append(meta["exclude"])
    code=[fingerprint(p) for p in sorted(HERE.glob("*.py"))+[
         HERE/"generate.mjs",ROOT/"src"/"generators"/"site-terrain.js",ROOT/"src"/"generators"/"housing.js",ROOT/"src"/"generators"/"housing-survey.js",
         ROOT/"scripts"/"validate"/"housing-browser.cjs", ROOT/"src"/"generators"/"yards.js",ROOT/"src"/"generators"/"gardens.js",folder/"current.json"]]
    versions={}
    built={}
    changed=[]
    for bid in ids:
        versions[bid]=digest([code,progress[bid],houses[bid],survey["buildings"].get(bid),
                              approved["buildings"].get(bid)])
        prior=read(cache/"records"/(bid+".json"),{})
        if not args.force and prior.get("version")==versions[bid]:built[bid]=prior["geometry"]
        else:changed.append(bid)
    batches=[changed[i:i+24] for i in range(0,len(changed),24)]
    def persist(bid):
        row=built[bid]
        summary=summarize(row,results[bid],errors[bid])
        save(cache/"records"/(bid+".json"),dict(version=versions[bid],geometry=row,summary=summary,
             sources=results[bid],issues=errors[bid],manual=survey["buildings"].get(bid),
             reviewed=approved["buildings"].get(bid)))
        rows[bid]=summary
    for batch in batches:
        built.update(generate(folder,cache,batch,approved))
        for bid in batch:persist(bid)
    # Publish only after the generator accepted the directed edges and geometry.
    save(folder/"housing-approved.json",approved)
    if args.render:render(cache,built,items,versions)
    for item in items:
        if "comparison" not in item:
            key=digest([item["key"],versions[item["id"]]])
            result=read(cache/"renders"/(key+".json"))
            if result and result.get("status"):item["comparison"]=result
    for bid in ids:persist(bid)
    report(folder,cache,ledger,dict(selected=len(ids),generated=len(changed),cached=len(ids)-len(changed),
           proposals=len(items),excluded=dict(Counter(m["exclude"] for m in log if m["exclude"])),
           unassigned=sum("suggestions" in m for m in log),compared=sum("comparison" in item for item in items)))

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--area",default="takuhoku-7-2")
    scope=parser.add_mutually_exclusive_group()
    scope.add_argument("--id",action="append")
    for name in ("all","pilot","exceptions","unresearched"):scope.add_argument("--"+name,action="store_true")
    for name in ("force","inspect","render"):parser.add_argument("--"+name,action="store_true")
    parser.add_argument("--step",type=float,default=.75)
    run(parser.parse_args())
