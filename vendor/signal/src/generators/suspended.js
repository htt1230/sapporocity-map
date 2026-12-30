import * as T from '../../../../three.module.min.js'
import {assembly,lathe,lens,visor,panel} from '../components/geometry.js'
import {finishes,lensMaterial} from '../materials/optics.js'

// NX1-X23. Four side walls surround an open shaft. Walk indications face down
// and in towards the centre, visible across the opening from the far side.
export function suspended(spec,lod,weathering,finish){
  const m=finishes(spec,weathering,finish)
  const {put,rod,finish:merge}=assembly()
  const w=spec.mm.width/1000,h=spec.mm.height/1000,z=w/2
  const n=[48,24,12][lod],q=[5,3,1][lod],lenses=[]
  for(let face=0;face<4;face++){
    const rot=face*Math.PI/2
    const place=(g,x,y,b)=>g.translate(x,y,b).rotateY(rot)
    const wall=(mat,x,y,b,W,H,D,r=.004)=>put(mat,place(panel(W,H,D,r,q),x,y,b))
    wall(m.frame,0,.002,z-.051,w-.018,h-.005,.101)
    wall(m.paint,0,.087,z+.004,w-.098,.347,.019)
    wall(m.paint,0,-.175,z+.004,w-.098,.165,.017)
    wall(m.paint,-z+.026,0,z-.022,.052,h,.055)
    wall(m.paint,.005,.25,z-.106,w,.029,.215)
    if(lod===0)for(let j=-2;j<=2;j++)wall(m.hardware,j*.205,-.091,z+.014,.013,.01,.011)
    for(const [i,name] of ['green','yellow','red'].entries()){
      const x=(i-1)*spec.mm.pitch/1000,y=.09
      put(m.hardware,place(lathe([[.14,0],[.14,.017],[.125,.021]],n),x,y,z+.011))
      const [out,inside]=visor(.14,spec.mm.hoodLength/1000,'suspended',lod)
      put(m.paint,place(out,x,y,z+.021));put(m.inside,place(inside,x,y,z+.021))
      lenses.push({name,face,geometry:place(lens(.125,.021,n),x,y,z+.028),material:lensMaterial(spec,name,i)})
    }
    // Tilt each window so the bottom edge approaches the outside lip.
    const tilt=Math.PI*.72
    const incline=g=>g.rotateX(tilt)
    put(m.inside,place(incline(panel(.565,.307,.028,.01,q)),0,-.159,z-.184))
    for(const [i,name] of ['stop','walk'].entries()){
      const x=(i-.5)*.26,y=-.177,b=z-.207
      put(m.gasket,place(incline(panel(.246,.232,.019,.026,q)),x,y,b))
      const g=panel(.216,.208,.009,.026,q).rotateY(Math.PI).rotateX(tilt-Math.PI)
      lenses.push({name,face,ped:true,geometry:place(g,x,y-.011,b-.008),material:lensMaterial(spec,name,i)})
    }
  }
  if(lod<2){
    rod(m.hardware,.033,[-z,h/2+.03,0],[z,h/2+.03,0],12)
    rod(m.hardware,.045,[0,h/2+.03,0],[0,h/2+.124,0],12)
    put(m.hardware,panel(.133,.073,.116,.009,q),0,h/2+.062,0)
  }
  const parts=merge()
  for(const mat of Object.values(m))if(!parts.some(p=>p.material===mat))mat.dispose()
  return {parts,lenses,bars:[],anchors:{primary:[0,h/2+.124,0],arm:[0,h/2+.124,0],pole:null,top:[0,h/2,0],bottom:[0,-h/2,0]}}
}
