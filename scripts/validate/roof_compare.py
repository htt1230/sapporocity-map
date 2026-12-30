"""Compare the trial GLBs and original library to cached GSI, in north-up projection."""
from survey.roof_estimates import ROOT, tiles, xy, db, med, mix, math, read_json
from PIL import Image, ImageDraw
import json
from statistics import mean
estimates=json.loads((ROOT/'src/generated/roof-estimates.js').read_text(encoding='utf8').split('export const estimates = ')[1])
target=ROOT/'docs/district/roof-pilot'
sheet=Image.new('RGB',(3*256,6*256))
roads=Image.new('RGB',(2*416,7*260))
report={}
i=0
for j,shot in enumerate(read_json(target/'framed-before/shots.json')['shots']):
    no=shot['no']
    for col,stage in enumerate(('before','after')):
        road=Image.open(target/('framed-'+stage)/(no+'.jpg')).resize((416,260))
        roads.paste(road,(416*col,j*260))
    record=read_json(ROOT/('samples/housing/data/'+no+'.json'))
    assert record['id']==shot['id']
    if no=='102': continue
    cx,cy=xy(*record['origin'])
    photo=tiles.transform((256,256),Image.Transform.AFFINE,(40/256,0,cx-20,0,40/256,cy-20),Image.Resampling.BILINEAR)
    ref,model=[Image.open(target/'nadir'/(no+'-'+str(k)+'.png')).convert('RGB') for k in range(2)]
    entry=estimates[record['id']]
    assert entry['sourceToken']==db['buildings'][record['id']]['token']
    for k,pic in enumerate((photo,ref,model)):
        sheet.paste(pic,(k*256,i*256))
    a,b,c,d=[entry['ring'][(k+entry['axis'])%4] for k in range(4)]
    samples=[[],[],[]]
    for t in (.23,.4,.6,.77):
        p,q=mix(a,d,t),mix(b,c,t)
        for s in range(18,83,2):
            if abs(s/100-entry['split'])<.08: continue
            u,v=xy(*mix(p,q,s/100))
            for arr,pic in zip(samples,(photo,ref,model)):
                arr.append(pic.getpixel((int((u-cx+20)*6.4),int((v-cy+20)*6.4))))
    mae=lambda other:round(mean(abs(a-b) for left,right in zip(samples[0],other) for a,b in zip(left,right)),2)
    report[no]=dict(before=mae(samples[1]),after=mae(samples[2]),sampleCount=len(samples[0]))
    i+=1
for pic,h in [(sheet,256),(roads,260)]:
    draw=ImageDraw.Draw(pic)
    order=list(report) if h==256 else [x['no'] for x in read_json(target/'framed-before/shots.json')['shots']]
    for k,n in enumerate(order):
        draw.rectangle((0,k*h,38,k*h+20),fill='#1d242c')
        draw.text((8,k*h+3),n,fill='white')
ImageDraw.Draw(sheet).text((4,6*256-17),'GSI Japan / seamlessphoto (processed)',fill='white',stroke_width=1,stroke_fill='black')
sheet.save(target/'gsi-before-after.jpg',quality=95)
roads.save(target/'street-before-after.jpg',quality=93)
(target/'colour.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print({s:round(mean(t[s] for t in report.values()),2) for s in ('before','after')},[no for no,t in report.items() if t['before']<=t['after']])
