"""Read only already cached GSI tiles and fixed-view browser output."""
from survey.roof_estimates import ROOT, tiles, xy, read_json
from PIL import Image, ImageDraw, ImageChops
folder=ROOT/'docs/district/street-context'
before,after=[read_json(folder/stage/'shots.json') for stage in ('before','after')]
assert len(before['shots'])==len(after['shots'])==15
for sheet in ('north','street'):
    w,h=(200,200) if sheet=='north' else (320,200)
    result=Image.new('RGB',(w*6,h*5+22),'#172134')
    for k,(left,right) in enumerate(zip(before['shots'],after['shots'])):
        assert left=={key:right[key] for key in left}
        no=left['no']
        if sheet=='north':
            camera=right['nadir']
            cx,cy=xy(camera['x'],camera['z'])
            pic=tiles.transform((260,260),Image.Transform.AFFINE,(.2,0,cx-26,0,.2,cy-26),Image.Resampling.BILINEAR)
            pair=[pic,Image.open(folder/'after'/(no+'-nadir.png'))]
        else:
            pair=[Image.open(folder/stage/(no+'.jpg')) for stage in ('before','after')]
            assert ImageChops.difference(*pair).getbbox(),no
        for col,img in enumerate(pair):
            tile=img.convert('RGB').resize((w,h),Image.Resampling.LANCZOS)
            draw=ImageDraw.Draw(tile)
            if col==0:
                draw.rectangle((0,0,38,20),fill='#172134')
                draw.text((6,2),no,fill='white')
            draw.line((w-1,0,w-1,h),fill='#172134',width=3 if col else 1)
            result.paste(tile,((2*(k%3)+col)*w,k//3*h))
    ImageDraw.Draw(result).text((5,h*5+3),'GSI Japan / seamlessphoto (processed)  |  3D model, north up, 22.6564 m' if sheet=='north' else 'Before  |  After     -     3D renders, same camera per pair',fill='white')
    result.save(folder/(sheet+'.jpg'),quality=95)
print('15 pairs per sheet')
