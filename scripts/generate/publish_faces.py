"""Promote a visually reviewed, browser-verified set without touching older releases."""
from pathlib import Path
import sys, tempfile, shutil, json, os
sys.path[:0]=['scripts','scripts/validate','scripts/import']
from pipeline import digest, file_hash, read, write, PRODUCTS
from surface_gate import fingerprint,check_town_ownership
from takuhoku import transform, write as compact

out=Path('survey/derived/face-candidates')
root=Path('data/areas')

def atomic(file,data):
    # Some SMB servers reject replace-existing even for writable files.
    # Retain a recoverable sibling while swapping names on those shares.
    with tempfile.TemporaryDirectory(dir=file.parent,prefix='.switch-') as name:
        tmp=Path(name)/'candidate'
        tmp.write_bytes(data)
        try:
            os.replace(tmp,file)
        except PermissionError:
            if not file.is_file():raise
            backup=Path(name)/'previous'
            os.rename(file,backup)
            try:
                os.rename(tmp,file)
            except BaseException:
                try:os.rename(backup,file)
                except OSError:file.write_bytes(backup.read_bytes())
                raise

def encode(data):
    return (json.dumps(data,ensure_ascii=False,indent=2)+'\n').encode('utf8')

def prepare(folder,checks,report):
    roads=read(folder/'roads.json')
    key=roads['code']
    fgd=read(folder/'fgd.json')
    rows=[(k,'LineString',r) for k in ('edge','walk','median') for r in fgd[k]]
    rows.extend((k,'Polygon',r) for k in ('carriageways','sidewalks','medians') for r in fgd[k])
    coords=transform([row[2] for row in rows],'geo')
    compact(folder/'comparison.geojson',dict(type='FeatureCollection',features=[
        dict(type='Feature',properties={'_layer':{'edge':'lot_border','walk':'curb','sidewalks':'walk_face','carriageways':'surface'}.get(k,k)},geometry=dict(type=t,coordinates=c))
        for (k,t,_),c in zip(rows,coords)]))
    write(folder/'validation.json',read(out/'reports/fgd.json') if key=='01102160702' else [])
    source=Path('survey/derived')/folder.name/'evidence.json'
    previous=root/folder.name/'current.json'
    parent=read(previous)['release'] if previous.exists() else None
    if parent:
        src=previous.parent/'releases'/parent/'source-provenance.json'
        if src.exists() and read(src).get('verified')==checks:parent=read(src).get('previous')
    write(folder/'source-provenance.json',dict(area=key,previous=parent,source='scraping/fgd_boundaries.geojson',
        evidence=read(source) if source.exists() else roads.get('sources'),verified=checks))
    hashes={k:file_hash(folder/k) for k in PRODUCTS}
    if any(hashes[k]!=v for k,v in checks.items()):raise ValueError('Candidate changed')
    signature=digest(hashes)
    releases=previous.parent/'releases'
    releases.mkdir(parents=True,exist_ok=True)
    target=releases/signature
    if not target.exists():
        with tempfile.TemporaryDirectory(prefix='.candidate-',dir=releases) as d:
            stage=Path(d)/'release'
            stage.mkdir()
            for name in PRODUCTS:shutil.copyfile(folder/name,stage/name)
            write(stage/'report.json',report)
            stage.rename(target)
    if any(file_hash(target/k)!=v for k,v in hashes.items()):raise ValueError('Damaged release')
    x,y=zip(*roads['boundary'])
    item=dict(id=key,name=roads.get('name') or folder.name,directory=folder.name,fgd=True,
                                   bounds=[min(x),min(y),max(x),max(y)])
    if 'railway' in fgd:item['railReplaces']=fgd['railway']['replaces']
    return previous,signature,item

def publish(activate):
    verified=read(out/'verified.json')
    if not verified or any(not name.replace('-','').replace('_','').isalnum() for name in verified):
        raise ValueError('Invalid set')
    folders=[out/name for name in verified]
    check_town_ownership(folders)
    if fingerprint(folders)!=verified:raise ValueError('Run surface_gate.py again')
    report={key:read(out/(name+'.json')) for key,name in [('surface','audit'),('editor','editor-check'),('scene','after-scene')]}
    if any(report[k].get('errors') for k in ['editor','surface']) or report['scene'].get('issues'):
        raise ValueError('Regression failures')
    index=root/'index.json'
    registry=read(index)
    updates={}
    for folder in folders:
        pointer,signature,item=prepare(folder,verified[folder.name],report)
        if report['scene']['areas'][item['id']]['mode']!='surveyed':raise ValueError('Unverified district')
        prior=next((o for o in registry if o['id']==item['id'] or o['directory']==item['directory']),None)
        if prior:
            if any(prior[k]!=item[k] for k in ('id','directory')):raise ValueError('Conflicting registry')
            if 'plateauStats' in read(folder/'fgd.json'):prior.pop('plateau',None)
            if 'railReplaces' in item:prior['railReplaces']=item['railReplaces']
            if 'bounds' in prior:prior['bounds']=item['bounds']
        else:registry.append(item)
        updates[pointer]=encode({'release':signature})
    updates[index]=encode(registry)
    old={p:p.read_bytes() if p.exists() else None for p in updates}
    if all(old[p]==v for p,v in updates.items()):
        print('Already active')
        return
    if activate:
        write(out/('rollback-'+digest(verified)+'.json'),{str(p):json.loads(b) if b else None for p,b in old.items()})
        done=[]
        try:
            for p,b in updates.items():
                atomic(p,b)
                done.append(p)
        except BaseException:
            for p in reversed(done):
                if old[p] is None:p.unlink()
                else:atomic(p,old[p])
            raise
    print(json.dumps(dict(active=activate,districts=len(folders),registry=len(registry))))
if __name__=='__main__':publish(sys.argv[1:]==['--activate'])
