import * as T from '../../../../three.module.min.js'
import {panel,profile,lathe,lens,visor,assembly} from '../components/geometry.js'
import {finishes,lensMaterial} from '../materials/optics.js'
import {suspended} from './suspended.js'

export function generate(record,spec,lod,weathering,finish){
  const {shape:s}=spec
  if(s==='suspended')return suspended(spec,lod,weathering,finish)
  const {width:w,height:h,depth:d,lens:diam,pitch,corner:r,hoodLength:length}=Object.fromEntries(Object.entries(spec.mm).map(([k,v])=>[k,v/1000]))
  const {put,rod,finish:merge,bodySurfaces}=assembly(),m=finishes(spec,weathering,finish)
  const n=[56,28,12][lod],q=[7,3,1][lod],fine=lod===0,mid=lod<2
  const ped=record.kind==='pedestrian',arrow=record.kind==='arrow',vertical=record.kind==='vertical'||ped
  const names=spec.directions??(ped?['stop','walk']:arrow?['left','straight','right']:vertical?['red','yellow','green']:['green','yellow','red'])
  const pos=names.map((_,i)=>vertical?[0,((names.length-1)*.5-i)*pitch]:[(i-(names.length-1)*.5)*pitch,0])
  const z=d/2,rad=diam/2
  const box=(mat,x,y,z,w,h,d,r=.003,k=q)=>put(mat,panel(w,h,d,r,k),x,y,z)
  const stud=(x,y,z,size=.006,dir=1)=>{
    rod(m.hardware,size*1.35,[x,y,z],[x,y,z+dir*.002],10)
    rod(m.steel,size,[x,y,z+dir*.002],[x,y,z+dir*.009],6)
    if(fine)box(m.gasket,x,y,z+dir*.009,size*.96,.0015,.0006,.0003,1)
  }
  const seam=(a,b,c,r)=>box(m.gasket,0,0,c,a,b,.004,r)
  const mount=vertical||arrow?[0,h/2,-d*.05]:[w/2,0,0]
  const anchors={top:[0,h/2,0],bottom:[0,-h/2,0],left:[-w/2,0,0],right:[w/2,0,0],arm:[0,0,-z],pole:[0,0,-z-.045],primary:mount}
  const divided=['vat','vss','vssPress','vssSmall'].includes(s)
  const deep=['vla','vlaH','vlaGrid','vac','pla'].includes(s)
  const single=['vsp','vspArrow','vspPress'].includes(s)
  const koD=s.startsWith('koD')
  const legacy=['p2','frp','sankyo','square','pArrow','nsRound','omRound','riku'].includes(s)
  const split=['ed1133','ed1176','seiwa','stl'].includes(s)
  if(ped&&s!=='pla'){
    if(s==='rice'||s==='hex'){
      const hex=s==='hex'
      put(m.paint,profile([[-z,w*(hex?.43:.32),h*.72,.032],[-z+.029,w*(hex?.57:.64),h*.83,.042],[z-.087,w-.015,h-.02,r],[z-.025,w,h,r]],hex?1:q))
    }else if(s==='bento'){
      box(m.frame,0,0,-.028,w-.019,h-.01,d-.056,r)
      box(m.paint,0,0,z-.036,w,h,.025,r)
    }else{
      const edge=s==='ed1346'?.038:.013
      box(m.frame,0,0,-.009,w-edge,h-.012,d-.021,r*.72)
      if(s==='ed1346')box(m.paint,0,0,-z,w*.82,h*.9,.007,.038)
    }
    seam(w-.008,h-.008,z-.023,r)
    box(m.paint,0,0,z-.009,w,h,.023,r)
    if(mid&&s==='ed1343')for(const k of [-1,1])for(const y of [-.32,-.18,0,.18,.32])stud(k*(w/2-.018),y,z,.005)
  }else if(s==='dzRound'){
    put(m.frame,profile([[-z,w-.105,h-.141,.13],[-z+.069,w-.021,h-.02,r],[z-.032,w,h,r]],q))
    box(m.paint,0,0,z-.02,w,h,.028,r)
    for(const [x,y] of pos){
      const hh=y? (h-pitch)*.5-.004:pitch-.003
      const cy=y?Math.sign(y)*(h-hh)*.5:0
      box(m.paint,0,cy,z-.002,w-.017,hh,.015,y?.147:.012)
      if(mid)for(const k of [-1,1])box(m.hardware,k*(w/2-.012),y,z-.062,.026,.062,.069)
    }
  }else if(s==='edV1'||s==='edV2'){
    box(m.frame,0,0,-.009,w-.014,h-.01,d-.019,r)
    box(m.paint,0,0,z-.008,w,h,.017,r)
    box(m.paint,0,0,z,w-.051,h-.057,.011,r*.66)
    if(mid&&s==='edV1')for(let j=-2;j<=2;j++)box(m.frame,0,j*h*.201,-z+.001,w*.64,.044,.014,.022)
    for(const [x,y] of pos)put(m.gasket,lathe([[rad+.009,0],[rad+.006,.022],[rad,.023]],n),x,y,z)
  }else if(s==='ed1191'||s==='ed1221'){
    const thin=s==='ed1221'
    box(m.frame,0,0,-.009,w-.017,h-.016,d-.018,r-.01)
    box(m.paint,0,0,z-.012,w,h,.02,r)
    box(m.paint,0,0,z,w-.052,h-.052,.011,r*.71)
    if(mid)for(const k of [-1,1])box(m.hardware,k*w*.29,-h/2,-.002,.036,.012,.027)
    for(const [x,y] of pos)put(thin?m.gasket:m.frame,lathe([[rad+.01,.005],[rad+.009,thin?.016:.024],[rad,thin?.016:.024]],n),x,y,z)
  }else if(s==='seiwaArrow'){
    const segment=w/names.length
    for(const [i,[x]] of pos.entries()){
      const cx=(i-(names.length-1)*.5)*segment
      box(m.frame,cx,0,-.009,segment-.004,h-.028,d-.018,.014)
      box(m.paint,cx,0,z-.008,segment-.002,h,.021,r)
      if(mid){
        put(m.frame,lathe([[.156,0],[.131,.002],[0,.006]],n),cx,0,-z, [0,Math.PI,0])
        for(const k of [-1,1])box(m.hardware,cx+k*(segment/2-.009),0,0,.018,h*.7,d*.72)
      }
    }
  }else if(s.startsWith('squareArrow')){
    box(m.paint,0,0,.034,w,h,d-.068,r)
    put(m.frame,profile([[-z,w*.44,h*.39,.004],[-z+.069,w-.014,h-.01,.008]],1))
    if(mid)for(const k of s==='squareArrow'?[1,-1]:[0])box(m.hardware,k*w*.29,-h*.44,-z+.056,.027,.063,.022)
  }else if(s==='vspOne'){
    box(m.frame,0,0,-.008,w-.008,h-.011,d-.022,r)
    box(m.paint,0,0,z-.008,w,h,.02,r)
    if(mid)for(const k of [-1,0,1])box(m.frame,0,k*h*.255,-z+.002,w*.76,.013,.015,.006)
  }else if(s==='sdSplit'){
    for(const [x,y] of pos){
      const sign=Math.sign(y),cy=y+sign*.023
      const hh=pitch-.005+Math.abs(sign)*.046
      put(m.paint,profile([[-z,w*.58,hh*.6,.1],[-z+.027,w*.78,hh*.79,.128],[z-.082,w,hh,.152],[z-.021,w,hh,.14]],q),x,cy)
      box(m.gasket,x,cy,z-.02,w-.012,hh-.008,.008,sign?r:.035)
      box(m.paint,x,cy,z-.009,w,hh,.02,sign?r:.035)
      if(mid)for(const k of [-1,1])box(m.frame,0,y+k*.136,z-.06,w-.015,.035,.058,.015)
    }
  }else if(s==='sdThin'){
    box(m.frame,0,0,z-.048,w,h,.091,r)
    for(const [x,y] of pos){
      put(m.paint,profile([[-z,.135,.105,.041],[z-.092,.263,.24,.076]],q),x,y)
      box(m.paint,0,y,z+.004,w-.052,pitch-.006,.012,.012)
      for(const k of [-1,1])box(m.paint,k*(w/2-.018),y,z+.006,.031,pitch-.006,.018,.009)
    }
  }else if(s==='sdBare'){
    box(m.frame,0,0,-.009,w-.01,h-.016,d-.018,r)
    box(m.paint,0,0,z-.009,w,h,.019,r)
    if(mid)for(const k of [-1,1])for(const [x,y] of pos)box(m.hardware,k*(w/2-.005),y,.007,.02,.069,.025,.004)
  }else if(koD){
    box(m.frame,0,0,-.012,w,h,d-.024,r)
    for(const [x,y] of pos){
      box(m.gasket,0,y,z-.023,w-.015,pitch-.003,.006,.043)
      box(m.paint,0,y,z-.011,w-.016,pitch-.009,.023,.043)
      if(mid){
        for(const k of [-1,1]){
          box(m.hardware,k*(w/2-.018),y,z-.014,.021,.072,.03)
          if(s!=='koD')for(const j of [-1,0,1]){
            rod(m.gasket,j===0?.016:.006,[k*(w/2-.012),y+j*.066,0],[k*(w/2+.001),y+j*.066,0],10)
          }
        }
      }
    }
    for(const k of [-1,1]){
      if(s!=='koD3')box(m.gasket,0,k*pitch/2,-.011,w+.0005,.003,d-.022,.001)
      if(mid)box(m.hardware,0,k*h*.405,-z-.009,.046,.129,.022)
    }
  }else if(legacy){
    const old=s==='square'||s==='riku',frp=s==='frp'
    const t=old?.032:frp?.06:s==='sankyo'?.028:.044
    const base=-z+t
    box(m.paint,0,0,(base+z)/2-.007,w,h,d-t-.014,r)
    seam(w-.006,h-.006,z-.014,r)
    box(m.paint,0,0,z-.006,w,h,.014,r)
    if(!old){
      put(m.paint,profile([[-z,w-.15,h-.118,r*.55],[-z+.014,w-.072,h-.072,r*.74],[base+.003,w-.01,h-.022,r*.95]],q))
      if(mid)for(const side of [-1,1]){
        if(['p2','frp'].includes(s))put(m.frame,profile([[z,.031,h-.016,.009],[z+.06,.014,h*.51,.005]],q),pitch*.5*side,0)
        if(s==='nsRound')box(m.frame,side*pitch/2,0,z+.007,.023,h*.94,.023)
      }
    }else{
      for(const [x,y] of pos){
        put(m.hardware,profile([[-z,.19,.178,.004],[base+.003,pitch-.016,h-.025,.008]],1),x,y)
      }
      if(mid)for(const k of [-1,1])box(m.hardware,0,k*(h/2-.01),-z,w,.024,.022)
    }
  }else if(split){
    const cut=s==='ed1133'||s==='stl',seiwa=s==='seiwa'
    const gap=seiwa?.006:.003
    for(const [i,[x]] of pos.entries()){
      const dw=(i===1?pitch:(w-pitch)/2)-gap
      const cx=(i-1)*((dw+pitch+gap)/2)
      const k=cut?1:q
      put(m.frame,profile([[-z,dw*(seiwa?.58:.7),h*.78,r*.5],[-z+(seiwa?.08:.022),dw-.01,h-.02,r],[z-.018,dw,h,r]],k),cx,0)
      box(m.gasket,cx,0,z-.017,dw-.004,h-.004,.005,r,k)
      box(m.paint,cx,0,z-.007,dw,h,.018,r,k)
      if(s==='ed1176')box(m.paint,x,0,z+.004,pitch-.019,h-.078,.012,.03)
      if(fine)for(const j of [-1,1])rod(m.hardware,.007,[x,j*h/2,0],[x,j*(h/2+.008),0],6)
    }
  }else if(deep){
    const recess=s==='pla'?.115:s==='vac'?.078:.086
    const back=-z+recess
    put(m.paint,profile([[back,w-.014,h-.017,r],[back+.008,w,h,r],[z-.034,w,h,r],[z-.02,w-.008,h-.006,r]],q))
    seam(w-.003,h-.003,z-.019,r)
    box(m.paint,0,0,z-.009,w,h,.018,r)
    if(s==='vla'||s==='vlaH'||s==='vlaGrid'){
      for(const [x,y] of pos){
        const rw=vertical?w-.044:pitch-.006,rh=vertical?pitch-.005:h-.045
        put(m.frame,profile([[-z,rw*.86,rh*.58,.038],[-z+.008,rw*.93,rh*.64,.042],[back-.01,rw,rh*.95,.031],[back+.004,rw,rh,.023]],q),x,y)
      }
    }else{
      put(m.paint,profile([[-z,w*.58,h*.62,.045],[-z+.012,w*.71,h*.71,.045],[back-.016,w*.85,h*.91,.044],[back+.004,w*.89,h*.96,.038]],q))
    }
    if(ped)box(m.paint,0,0,z+.013,w-.045,h-.064,.035,.035)
    else if(vertical&&mid){
      for(const k of [-1,1])box(m.frame,0,k*(pitch*1.5+.002),z+.009,w-.055,.006,.021,.002)
    }
  }else if(divided){
    for(const [x,y] of pos){
      const hh=y===0?pitch-.003:(h-pitch)/2-.0015
      const cy=y===0?0:Math.sign(y)*(h-hh)/2
      if(s==='vat')put(m.paint,profile([[-z,w*.88,hh*.84,r],[-z+.012,w-.008,hh-.014,r],[-z+.034,w,hh,r],[z-.02,w,hh,r]],q),x,cy)
      else box(m.frame,x,cy,-.009,w-.005,hh,d-.019,r)
      box(m.gasket,x,cy,z-.017,w-.004,hh-.002,.005,r)
      box(m.paint,x,cy,z-.007,w,hh,.016,r)
      if(mid&&spec.optics==='diamond'){
        box(m.paint,x,cy,-z+.002,w*.74,hh*.72,.011,.019)
        for(const j of [-1,0,1])box(m.frame,j*w*.22,cy,-z-.004,w*.19,hh*.63,.008,.018)
      }
    }
    if(mid)for(const k of [-1,1])box(m.hardware,0,k*(h/2+.014),0,w*.89,.028,d*.89,.009)
  }else if(single){
    box(m.frame,0,0,-.008,w-.012,h-.012,d-.023,r)
    seam(w-.01,h-.01,z-.019,r)
    box(m.paint,0,0,z-.012,w,h,.019,r)
    box(m.paint,0,0,z-.002,w-.056,h-.056,.009,r*.76)
    if(mid)for(const sign of [-1,0,1])for(const j of [-1,0,1]){
      const span=vertical?h:w
      const l=(j===0?.51:.136)*span
      const u=j*span*.342
      box(m.frame,vertical?sign*.094:u,vertical?u:sign*.094,-z+.002,vertical?.082:l,vertical?l:.082,.009,.009)
    }
  }else if(s==='cycle'){
    box(m.paint,0,0,-.01,w,h,d-.02,r,1)
    box(m.gasket,0,0,z-.021,w,h,.004,r,1)
    box(m.paint,0,0,z-.009,w,h,.018,r,1)
  }else if(s==='hoodless'){
    put(m.hardware,profile([[-z,w-.09,h-.035,.008],[z-.018,w-.055,h-.014,.01]],q))
    box(m.paint,0,0,z-.008,w,h,.016,r)
    for(const k of [-1,1])box(m.frame,0,k*(h/2-.026),-.012,w-.09,.018,d-.023)
  }else if(s==='ed1189'){
    box(m.frame,0,0,-.01,w-.16,h,d-.02,.008)
    box(m.paint,0,0,z-.01,w-.16,h,.02,.005)
    for(const k of [-1,1])box(m.paint,k*(w/2-.04),0,0,.08,h-.05,.012)
  }else{
    box(m.frame,0,0,-.006,w-.008,h-.008,d-.012,r)
    box(m.paint,0,0,z-.005,w,h,.011,r)
    if(mid&&s==='flat2')for(const x of [-pitch,0,pitch])box(m.frame,x,0,-z,w*.28,h*.78,.006,r*.62)
  }
  const lenses=[],bars=[]
  for(const [i,[x,y]] of pos.entries()){
    const rad=spec.diameters?spec.diameters[i]/2000:diam/2
    const a=rad+.01
    const offset=ped?.043:s.startsWith('edV')?.023:s==='ed1191'?.024:s==='ed1221'?.016:!length?.001:deep?.033:legacy?.042:.019
    const glass=z+offset
    if(deep&&!ped){
      const width=vertical?w-.044:pitch-.008
      const hh=vertical?pitch-.005:h-.04
      box(m.frame,x,y,z+.005,width,hh,.012,vertical?.007:.026)
      put(m.paint,profile([[z+.008,width,hh-.002,.008],[z+.018,width-.007,hh-.006,.012]],q),x,y)
    }
    if(ped){
      if(s!=='pla')box(m.paint,0,y,z+.016,w-.032,pitch-.009,.034,Math.min(r,.056))
      box(m.gasket,x,y,glass-.009,diam+.022,diam+.022,.018,.027)
      if(spec.countdown)for(let k=0;k<spec.countdown;k++){
        const nodes=[]
        const dot=s==='pvt2'
        for(const sign of [-1,1])for(let j=0;j<(dot?4:1);j++){
          const g=panel(dot?.0055:.016,dot?.0055:.01,.002,.0016,1)
          g.translate(sign*diam*.404+(dot?j%2*.009-.0045:0),y+(.5-(k+.5)/spec.countdown)*diam*.885+(dot?Math.floor(j/2)*.009-.0045:0),glass+.009)
          nodes.push(g)
        }
        bars.push({i,k,nodes})
      }
    }else{
      put(m.gasket,lathe(mid?[[rad+.005,-.009],[rad+.005,.002],[rad-.004,.003],[rad-.005,-.009]]:[[rad+.012,-offset],[rad+.012,0],[rad-.003,0]],n),x,y,glass)
      if(length&&mid)put(m.hardware,lathe([[a+.005,-offset],[a+.006,-.005],[a+.004,.004],[rad+.003,.005],[rad+.002,-.002]],n),x,y,glass)
      if(fine&&length)for(let j=0;j<8;j++){
        const t=(j+.5)*Math.PI/4
        stud(x+a*Math.cos(t),y+a*Math.sin(t),glass+.004,.0031)
      }
      if(fine&&spec.units[names[i]].source==='電球'&&!arrow){
        put(m.steel,lathe([[rad,-.004],[rad*.75,-.039],[rad*.36,-.067],[.018,-.078]],n),x,y,glass)
        put(m.steel,new T.SphereGeometry(.023,14,10),x,y,glass-.046)
      }
    }
    const geometry=ped?panel(diam,diam,.012,.024,q):lens(rad,spec.units[names[i]].style==='prism'&&spec.optics!=='prism'?.033:s==='cycle'?.021:s==='sdBare'?.016:arrow?.009:.003,n)
    geometry.translate(x,y,glass+.001)
    lenses.push({geometry,name:names[i],material:lensMaterial(spec,names[i],i)})
    if(length){
      const extent=spec.hoodLengths?.[i]/1000||length
      const [out,inside]=visor(rad+(ped?.014:.016),extent,s,lod)
      put(s==='square'?m.inside:m.paint,out,x,y,glass-.011)
      put(s==='bento'?m.paint:m.inside,inside,x,y,glass-.011)
      if(finish==='snow')box(m.snow,x,y+rad+.022,glass+extent*.42,rad*.94,.014,extent*.9,.018)
    }
    if(mid&&legacy)for(const k of [-1,1]){
      box(m.hardware,x,k*(rad+.015),z+.015,.052,.033,.033)
      rod(m.steel,.007,[x-.027,k*(rad+.015),z+.036],[x+.027,k*(rad+.015),z+.036])
    }
    if(fine&&(divided||deep||s==='cycle'||ped&&s!=='ed1343')){
      const edge=(vertical?w/2:pitch/2)-.009,sg=ped?-1:1
      for(const k of [-1,1]){
        const u=x-sg*edge,v=y+k*rad*.65
        box(m.frame,u,v,z,.026,.065,.026)
        rod(m.hardware,.012,[u,v-.035,z+.013],[u,v+.035,z+.013],12)
        rod(m.steel,.007,[u,v-.042,z+.013],[u,v+.042,z+.013],8)
      }
      box(m.frame,x+sg*edge,y,z+.009,.029,.045,.026)
      stud(x+sg*edge,y,z+.021,.009)
    }
  }
  if(mid)for(const k of [-1,1]){
    const [x,y,t]=mount
    const v=[x*k,y*k,t],b=[k*(x?x+.018:0),k*(y?y+.018:0),t]
    rod(m.hardware,Math.min(d*.42,.041),v,b,16)
    rod(m.steel,.016,b,[k*(x?x+.034:0),k*(y?y+.034:0),t],8)
    if(fine)for(const u of [-.126,-.061,.061,.126]){
      if(vertical&&Math.abs(u)>=w*.43)continue
      const p=vertical?[u,y*k,0]:[x*k,u,0]
      const e=vertical?[u,(y+.005)*k,0]:[(x+.005)*k,u,0]
      rod(m.hardware,.006,p,e,6)
    }
  }
  if(fine){
    const a=s==='flatV2'?-w*.31:vertical?w*.31:w*.13,b=s==='flatV2'?h*.19:vertical?-h*.19:-h*.25
    const rear=(x,y)=>{
      const cast=new T.Raycaster(new T.Vector3(x,y,-1),new T.Vector3(0,0,1))
      const hit=cast.intersectObjects(backing,false)[0]
      return hit?.point.z??null
    }
    const backing=bodySurfaces()
    const pz=rear(a,b)??0
    rod(m.gasket,.018,[a,b,pz+.025],[a,b,pz-.026],12)
    rod(m.hardware,.023,[a,b,pz+.021],[a,b,pz-.004],8)
    const x=vertical?0:-w*.14,y=vertical?-h*.25:-h*.25
    const f=rear(x,y)??-z
    box(m.plate,x,y,f-.003,.089,.037,.007,.002)
    for(let i=0;i<5;i++)box(m.steel,x,y+.012-i*.006,f-.007,i===0?.069:.056,.001,.001,.0003,1)
    for(const i of [-1,1])for(const j of [-1,1])stud(x+i*.04,y+j*.014,f-.005,.0018,-1)
    if(!divided&&!ped&&!arrow)for(const k of [-1,1])for(let i=-3;i<=3;i++){
      const u=i*(vertical?h:w)*.13
      const sx=vertical?k*(w/2-.018):u,sy=vertical?u:k*(h/2-.018)
      const surface=rear(sx,sy)
      if(surface!==null)stud(sx,sy,surface,.004,-1)
    }
    if(single)for(const k of [-1,1])for(const i of [-4,-3,-1,1,3,4]){
      const start=vertical?[k*(w/2-.01),i*.109,0]:[i*.109,k*(h/2-.01),0]
      const end=vertical?[k*w/2,i*.109,0]:[i*.109,k*h/2,0]
      rod(m.gasket,.009,start,end,12)
    }
  }
  if(finish==='snow')box(m.snow,0,h/2+.005,0,w-.03,.018,d*.9,.02)
  const parts=merge()
  for(const mat of Object.values(m))if(!parts.some(p=>p.material===mat)){mat.bumpMap?.dispose();mat.dispose()}
  return {parts,lenses,anchors,bars}
}
