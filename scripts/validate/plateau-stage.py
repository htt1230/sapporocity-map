"""Prove that a sidecar and an unpublished expansion produce the same records."""
from pathlib import Path
import json, sys, tempfile, shutil
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'import'))
from match_buildings import AREAS, match, read_json, ROOT
from extract_plateau import local, geo

def validate():
    target=ROOT/'survey/derived'
    target.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target) as tmp:
        pending={}
        for d in read_json(AREAS/'index.json'):
            if not d.get('plateau'):continue
            key=d['directory']
            area=AREAS/key
            release=read_json(area/'current.json')['release']
            folder=Path(tmp)/key
            folder.mkdir()
            for name in ('fgd.json','roads.json'):
                shutil.copyfile(area/'releases'/release/name,folder/name)
            pending[key]=folder
        if not pending:raise ValueError('No sidecars found')
        match(staging=pending)
        count=0
        for key,folder in pending.items():
            area=AREAS/key
            published=read_json(area/'plateau.json')
            original=read_json(area/'releases'/published['release']/'fgd.json')
            data=read_json(folder/'fgd.json')
            assert data['buildings']==original['buildings']
            assert data['carriageways']==original['carriageways']
            assert data['sidewalks']==original['sidewalks']
            staged={r['fid']:r['plateau'] for r in data['buildingInfo'] if 'plateau' in r}
            assert staged==published['models'],key
            for m in staged.values():
                for ring in m.get('rings',[]):
                    for p in ring:
                        q=local(*geo(*p))
                        assert max(abs(x-y) for x,y in zip(p,q))<.00001
            count+=len(staged)
        print(dict(areas=len(pending),matches=count,errors=0))

if __name__=='__main__':validate()
