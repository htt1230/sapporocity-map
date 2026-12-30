import {local} from '../geo.js'
import {cross} from './ground.js'
import {dist} from '../../alignment.js'

// A front and a back tagged as kerbs on the same narrow strip can
// separate two carriageways. Require a through route AND an opening
// between two lots. Never cut an island on the strength of an axis alone.
export function resolveMouths(f,roads){
  if(!f?.surfaceVersion||f.openings)return f
  const axes=roads.flatMap(r=>{
    const line=r.points.map(p=>local(p))
    return line.slice(1).map((b,i)=>[line[i],b])
  })
  const cuts=(a,b,c,d)=>cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0
  const openings=[],sidewalks=[],curbEdges=[]
  function emit(ring,flags){
    for(let i=0;i<flags.length;i++){
      const a=ring[i],b=ring[i+1],len=dist(a,b)
      if(!flags[i]||len<3||len>18)continue
      for(let j=i+2;j<flags.length;j++){
        const c=ring[j],d=ring[j+1]
        if(!flags[j]||Math.min(j-i,flags.length-j+i)<3)continue
        const width=dist(a,d)
        if(width<1||width>7||Math.abs(width-dist(b,c))>.15||Math.abs(len-dist(c,d))>.2)continue
        if(Math.abs(cross(a,b,d))/len<width*.99||cross(a,b,d)*cross(a,b,c)<=0)continue
        if(!axes.some(([s,t])=>cuts(s,t,a,b)&&cuts(s,t,c,d)))continue
        // Only edits at this mouth take precedence. An unrelated
        // correction must not resurrect closures across the district.
        const corners=[a,b,c,d],near=(p,q)=>corners.some((v,k)=>cuts(p,q,v,corners[(k+1)%4]))
        const edited=[...(f.acceptedTraces??[]),...(f.manualWalk??[]),...(f.manualEdge??[])].some(line=>line.some((p,k)=>
          corners.some(v=>dist(p,v)<.05)||(k&&near(line[k-1],p))||
          corners.every((v,n)=>cross(v,corners[(n+1)%4],p)*cross(a,b,c)>=0)))
        if(edited)continue
        const sides=[[a,b],[c,d]]
        const backing=sides.filter(([p,q])=>f.edge.some(line=>line.some(v=>dist(p,v)<.03))&&
          f.edge.some(line=>line.some(v=>dist(q,v)<.03)))
        if(backing.length!==1)continue
        const [p,q]=backing[0]
        if(f.edge.some(line=>line.some((v,k)=>k&&Math.abs(cross(line[k-1],v,p))<.03*dist(v,line[k-1])&&
          Math.abs(cross(line[k-1],v,q))<.03*dist(v,line[k-1])&&
          dist(v,p)+dist(line[k-1],p)+dist(v,q)+dist(line[k-1],q)<=2*dist(v,line[k-1])+.06)))continue
        // A flared street entrance has two returns narrowing toward the
        // branch. Leave unflared footpaths and ambiguous service cuts intact.
        const returns=[p,q].map((v,k)=>f.edge.some(line=>line.some((t,n)=>{
          if(dist(t,v)>.03)return false
          return [line[n-1],line[n+1]].some(u=>u&&dist(u,v)>.5&&
            dist(u,k?p:q)<len-.3&&Math.abs(cross(p,q,u))>.4*len)
        })))
        if(!returns.every(Boolean))continue
        openings.push([a,b,c,d,a])
        emit([...ring.slice(i+1,j+1),b],[...flags.slice(i+1,j),1])
        emit([...ring.slice(j+1),...ring.slice(1,i+1),d],[...flags.slice(j+1),...flags.slice(0,i),1])
        return
      }
    }
    sidewalks.push([ring])
    curbEdges.push([flags])
  }
  f.sidewalks.forEach((rings,i)=>{
    if(rings.length===1)emit(rings[0],f.curbEdges[i][0])
    else {sidewalks.push(rings);curbEdges.push(f.curbEdges[i])}
  })
  return {...f,openings,sidewalks,curbEdges,carriageways:[...f.carriageways,...openings.map(r=>[r])]}
}
