import * as T from '../../three.module.min.js'
const graphics=new Map()
const font="'Yu Gothic','Hiragino Kaku Gothic ProN','Noto Sans CJK JP',sans-serif"
function board(w,h,body){
  const src='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><g text-anchor="middle" font-family="'+font+'" font-weight="900">'+body+'</g></svg>'
  if(!graphics.has(src)){
    let ready,fail
    const wait=new Promise((resolve,reject)=>{ready=resolve;fail=reject})
    const map=new T.TextureLoader().load('data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(src),ready,undefined,fail)
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=8
    const material=new T.MeshStandardMaterial({map,alphaTest:.4,roughness:.73})
    material.userData={wait}
    graphics.set(src,material)
  }
  return graphics.get(src)
}
export const signsReady=()=>Promise.all([...graphics.values()].map(o=>o.userData.wait))
export function sign(ctx,kind,x,y,z,w,h,side,label='',info={}){
  const text=(s,u,v,size,c='#27292d',space=0)=>'<text x="'+u+'" y="'+v+'" font-size="'+size+'" fill="'+c+'" letter-spacing="'+space+'">'+String(s).replace(/[<>&]/g,'')+'</text>'
  const rect=(color,width=960,height=280,u=0,v=0)=>'<rect x="'+u+'" y="'+v+'" width="'+width+'" height="'+height+'" fill="'+color+'"/>'
  const safe=label.replace(/[<>&]/g,'')
  let material
  switch(kind){
    case 'notice':
      material=board(920,126,rect('#d99232',920,126)+text('一旦停止・踏切注意',460,98,89,'#39261b',7))
      break
    case 'emergency':
      material=board(176,392,rect('#aa3230',176,392)+[...'非常ボタン'].map((v,i)=>text(v,88,72+69*i,63,'#fff4da')).join(''))
      break
    case 'limit':
      material=board(1080,205,rect('#902838',1080,205)+
        '<rect x="6" y="6" width="1068" height="193" fill="none" stroke="#e2d5ad" stroke-width="5"/>'+
        text('制限高',253,155,139,'#fffdf3',7)+text(safe,778,164,160,'#fffdf3',9))
      break
    case 'letter':
      material=board(184,213,rect('#f2a51c',184,213)+text(safe,92,168,151,'#1b1b18'))
      break
    case 'caution':
      material=board(208,848,rect('#24633a',208,848)+[...'踏切注意'].map((c,i)=>text(c,104,166+203*i,171,'#f2f1dd')).join(''))
      break
    case 'danger':
      material=board(362,663,rect('#ec601f',362,663)+text('危険',181,156,127)+text('高電圧電線',181,242,55)+text('制限高',181,374,85)+text('4.5M',181,556,127))
      break
    case 'cycle':
      material=board(440,673,rect('#efde87',440,673)+text('あぶない!!',220,91,68,'#b63d30')+text('自転車に乗ったまま',220,169,40)+text('渡ってはいけません',220,231,40)+
        '<g stroke="#393737" stroke-width="12" fill="none"><circle cx="125" cy="497" r="66"/><circle cx="314" cy="497" r="66"/><path d="M125 497L171 402H278L314 497H214L171 402L150 375H189M215 497L278 402L265 358H295"/></g><path d="M81 319L362 595M362 319L81 595" stroke="#c94235" stroke-width="23"/>'+text('JR北海道',317,649,31,'#267347'))
      break
    case 'alarmNote':
      material=board(316,381,rect('#fff7de',316,381)+'<rect x="6" y="6" width="304" height="369" fill="none" stroke="#bc3732" stroke-dasharray="34 26" stroke-width="13"/><path d="M86 59L225 188M86 188L225 59M154 110V220" stroke="#e7ad22" stroke-width="33"/><circle cx="109" cy="177" r="20" fill="#bc2430"/><circle cx="199" cy="177" r="20" fill="#bc2430"/>'+text('なったら',158,275,41,'#a61c25')+text('入らないで！',158,332,43,'#a61c25'))
      break
    case 'stop':
      material=board(480,462,'<path d="M34 16H446Q474 16 456 53L258 438Q240 461 222 438L24 53Q6 16 34 16" fill="#e5eb19" stroke="#202126" stroke-width="15"/>'+
        '<path d="M60 100H420L370 204H110Z" fill="#171824"/>'+text('ふみきり注意',240,82,54)+text('とまれ',240,182,79,'white')+text('!',240,335,146))
      break
    case 'platform':{
      // The sign looking out to +Z has the -X end on its left.
      const [left,right]=side>0?[info.west,info.east]:[info.east,info.west]
      const adjacent=(label,x)=>text(label[0],x,607,label[0].length>7?31:53)+text(label[1],x,666,34)
      material=board(896,720,rect('#f4f2eb',896,720)+rect('#235546',896,102)+text(info.line,448,76,69,'#edc440',9)+
        rect('#233f6c',60,64,817,106)+text(info.zone,847,152,41,'white')+
        text(info.kana,407,248,128,'#272631',15)+text(info.station,422,353,77)+
        '<circle cx="771" cy="300" r="68" fill="none" stroke="#328260" stroke-width="8"/>'+text(info.prefix,771,290,54)+text(info.number,771,348,58)+
        '<path d="M26 446L86 389H810L870 446L810 498H86Z" fill="#3f9660"/><g fill="#fafaf6"><circle cx="143" cy="444" r="24"/><circle cx="755" cy="444" r="24"/></g>'+
        text(info.latin,448,473,79,'white')+adjacent(left,210)+adjacent(right,676))
      break
    }
    case 'station':{
      const north=side<0,len=north?985:1410
      material=board(len,246,'<path fill="#399747" d="M12 136H80V154Q80 180 119 180T158 148V27H222V154Q222 230 121 230Q12 230 12 154ZM238 27H363Q446 27 446 96Q446 139 393 148L463 222H382L285 113H354Q388 113 388 86Q388 67 355 67H238Z" transform="scale(.75 1)"/>'+
        text(safe,north?668:886,201,177,north?'#d53c44':'#385997',18))
      break
    }
    case 'vertical':
      material=board(144,780,rect('#162751',144,780)+[...safe].map((s,i)=>text(s,72,138+i*164,111,'white')).join('')+text(info.zone,72,740,54,'white'))
      break
    case 'south':
      material=board(960,456,rect('#f4f5ed',960,456)+rect('#111729',960,170,0,286)+
        '<path fill="#28973c" d="M55 136H92Q92 163 122 163T152 135V56H244Q290 56 290 97Q290 125 258 130L307 190H258L198 105H244Q266 105 254 86H188V143Q188 195 123 195T55 136"/>'+
        text('JR北海道',166,244,41,'#258942')+text(safe,625,161,123,'#141721',34)+text(info.latin+' STATION',625,242,52,'#141721')+
        text('南 口',289,410,109,'white')+text('South Entrance',665,401,54,'white'))
      break
    case 'direction':
      material=board(810,234,rect('#16386d',810,234)+text(safe,101,192,182,'white')+rect('white',5,198,201,16)+text(info.destination,505,151,info.destination.length>8?54:82,'white'))
      break
    case 'number':
      material=board(210,245,rect('#ece8d5',210,245)+text(safe,105,202,211))
      break
    case 'button':
      material=board(340,508,rect('#d6c7a8',340,508)+text(safe,170,52,42)+
        ['非常の際は','非常ボタン','つよく押す','ください'].map((line,i)=>[...line].map((c,j)=>text(c,287-i*78,128+j*59, i===1||i===2?57:43,i===1?'#aa2222':'#292329')).join('')).join('')+
        text('JR北海道',160,466,31,'#296852'))
      break
    default:
      material=board(640,200,rect(kind==='hazard'?'#ff731e':'#f5c03d',640,200)+text(safe,320,146,104))
  }
  const mesh=new T.Mesh(new T.PlaneGeometry(w,h),material)
  mesh.position.copy(ctx.pos(x,y,z));mesh.quaternion.copy(ctx.q)
  if(side<0)mesh.rotateY(Math.PI)
  ctx.group.add(mesh)
}
