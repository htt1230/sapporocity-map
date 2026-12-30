from survey.roof_estimates import *
from PIL import ImageDraw
from statistics import mean
out=ROOT/'docs/district/roof-street-2'
estimates=json.loads((ROOT/'src/generated/roof-estimates.js').read_text(encoding='utf8').split('export const estimates = ')[1])
phases=['before','trial']+[p for p in ('after','final') if (out/p/'state.json').exists()]
report={}
sheet=Image.new('RGB',(360*(1+len(phases)),2*360+24),'#152531')
street=Image.new('RGB',(2*520,4*325))
draw=ImageDraw.Draw(sheet)
for j,(uid,e) in enumerate((k,v) for k,v in estimates.items() if v.get('paired')):
    no=e['no']
    record=read_json(ROOT/('samples/housing/data/'+no+'.json'))
    assert record['id']==uid and record['profile']['aerialRoof']['token']==e['sourceToken']
    cx,cy=xy(*record['origin'])
    source=tiles.transform((360,360),Image.Transform.AFFINE,(1/9,0,cx-20,0,1/9,cy-20),Image.Resampling.BILINEAR)
    pics=[source]+[Image.open(out/p/(no+'-north.jpg')) for p in phases]
    for i,pic in enumerate(pics):
        sheet.paste(pic,(i*360,j*360))
    draw.text((6,j*360+4),'House '+no,fill='white',stroke_width=2,stroke_fill='black')
    ring=e['ring']
    a,b,c,d=ring[e['axis']:]+ring[:e['axis']]
    samples=[[],[]]
    for t in (.17,.32,.46,.54,.68,.83):
        for side,steps in enumerate((range(4,8),range(13,17))):
            for s in steps:
                x,z=xy(*mix(mix(a,d,t),mix(b,c,t),s/20))
                samples[side].append((int((x-cx+20)*9),int((z-cy+20)*9)))
    samples=[list(dict.fromkeys(xs)) for xs in samples]
    report[no]={}
    for key,pic in zip(['GSI']+phases,pics):
        mae=mean(abs(a-b) for side in samples for p in side for a,b in zip(source.getpixel(p),pic.getpixel(p)))
        report[no][key]={'rgb':[med([pic.getpixel(p) for p in side]) for side in samples],'mae':round(mae,2)}
    for i,p in enumerate(('before',phases[-1])):
        for l,v in enumerate(('', '-side')):
            street.paste(Image.open(out/p/(no+v+'.jpg')).resize((520,325)),(i*520,(2*j+l)*325))
    ImageDraw.Draw(street).text((6,j*650+4),'House '+no,fill='white',stroke_width=1,stroke_fill='black')
draw.text((6,724),'GSI Japan / seamlessphoto (processed)    |    '+'    |    '.join(phases)+'      North up, 17.428 m per frame',fill='white')
sheet.save(out/'compare.jpg',quality=95)
street.save(out/'street.jpg',quality=93)
(out/'metrics.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(report)
