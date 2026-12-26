import { Layer } from '../../model.js'
import { polygonTriangles, surface } from './ground.js'

// Offline verification subtracts the original road, kerbs and ramps.
// Only holes in that combined pavement are passed here.
export function completeWalks(ground,faces,curb,mats){
  if(!faces?.length) return
  const walking=surface(ground,n=>/(^|-)(walk|concrete|joint)$/.test(n))
  const road=surface(ground,n=>/(^|-)road$/.test(n))
  const walk=new Layer(), rim=new Layer()
  function height(x,z){
    const existing=walking.at(x,z)
    return existing!=null&&existing>.001?existing:curb.walk
  }
  for(const face of faces){
    for(const triangle of polygonTriangles(face)){
      const top=triangle.map(([x,z])=>[x,height(x,z),z])
      walk.triangle(...top)
    }
    for(const ring of face){
      for(let i=1;i<ring.length;i++){
        const [x,z]=ring[i-1], [u,v]=ring[i]
        const length=Math.hypot(u-x,v-z)
        const steps=Math.ceil(length/.25)
        for(let j=0;j<steps;j++){
          const a=j/steps,b=(j+1)/steps,t=(a+b)/2
          const px=x+(u-x)*t,pz=z+(v-z)*t
          const nx=-(v-z)*.06/length,nz=(u-x)*.06/length
          if(walking.at(px,pz)!=null) continue
          const beside=road.at(px+nx,pz+nz)??road.at(px-nx,pz-nz)
          if(beside==null) continue
          const ax=x+(u-x)*a,az=z+(v-z)*a,bx=x+(u-x)*b,bz=z+(v-z)*b
          rim.quad([ax,beside,az],[bx,beside,bz],[bx,height(bx,bz),bz],[ax,height(ax,az),az])
        }
      }
    }
  }
  if(walk.positions.length) ground.add(walk.mesh('survey-walk',mats.walk))
  if(rim.positions.length) ground.add(rim.mesh('survey-concrete',mats.concrete))
}

