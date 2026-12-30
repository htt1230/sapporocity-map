import {dist,mix2} from '../../alignment.js'
import {polygonTriangles,faceIndex,cross} from './ground.js'

// Only the clipped legacy side is adjustable. Match long paired survey
// traces, rejecting oblique corner returns. Interpolate across missing
// observations, never through the centre of a junction.
export function surveyProfile(frontages,sample,length,lead=10,allowNarrowing=false){
  if(!frontages?.length)return
  const rows=[]
  for(let i=0;i<=Math.ceil(length);i++){
    const {frame,points}=sample(Math.min(i,length))
    const row=[0,1].map(j=>{
      const [a,b]=[points[j],points[j+2]]
      const side=Math.sign(cross(frame.p,frame.p.map((x,k)=>x+frame.tangent[k]),a))
      for(const {query} of frontages){
        const h=query(frame,side,dist(frame.p,b),dist(a,b)+1) ??
          query(frame,side,dist(frame.p,b)+2,dist(a,b)+3)
        if(!h||h.inner===h.outer||Math.min(h.inner.parallel,h.outer.parallel)<.96)continue
        const pair=[h.inner,h.outer].map(({d},k)=>frame.offset(side*d).map((x,n)=>x-[a,b][k][n]))
        // A wide surveyed pavement can extend well beyond a narrow
        // legacy strip. Its outer portion already belongs to the FGD face.
        if(h.outer.d-h.inner.d>dist(a,b)&&Math.hypot(...pair[1])>=2.4)pair[1]=pair[0]
        const narrowing=dist(a,b)-(h.outer.d-h.inner.d)
        if(allowNarrowing&&narrowing>0&&narrowing<1&&Math.hypot(...pair[0])<2.4)return pair
        if(pair.every(d=>Math.hypot(...d)<2.4))return pair
      }
    })
    rows.push(row)
  }
  for(const j of [0,1]){
    let last=-1
    for(let i=0;i<rows.length;){
      const start=i
      if(!rows[i][j]){i++;continue}
      while(++i<rows.length&&rows[i][j]?.every((p,k)=>dist(p,rows[i-1][j][k])<.32)){}
      if(i-start<4){
        for(let n=start;n<i;n++)rows[n][j]=undefined
        continue
      }
      const gap=start-last
      if(last>=0&&gap<=18){
        for(let n=1;n<gap;n++)rows[last+n][j]=rows[last][j].map((p,k)=>mix2(p,rows[start][j][k],n/gap))
      }else{
        for(let n=1;n<=8;n++){
          const scale=r=>r.map(p=>p.map(x=>x*(1-n/9)))
          if(start-n>=0)rows[start-n][j]=scale(rows[start][j])
          if(last>=0)rows[last+n][j]=scale(rows[last][j])
        }
      }
      last=i-1
    }
    if(last>=0)for(let n=1;n<=8&&last+n<rows.length;n++)rows[last+n][j]=rows[last][j].map(p=>p.map(x=>x*(1-n/9)))
  }
  const apply=(s,points)=>{
    const i=Math.floor(s),w=lead?Math.min(1,Math.max(0,s/lead)):1
    return points.map((p,n)=>{
      const at=k=>rows[k]?.[n%2]?.[n>>1]??[0,0]
      const d=mix2(at(i),at(i+1),s-i)
      return p.map((x,k)=>x+w*d[k])
    })
  }
  // Taper the crossfall at both ends of each surveyed run, including
  // between mesh strips. A binary per-strip flag introduces a transverse step.
  const weights=rows.map((r,i)=>r.map((pair,j)=>{
    if(!pair)return 0
    for(let n=1;n<=8;n++)if(i>=n&&!rows[i-n][j]||!rows[i+n]?.[j])return (n-1)/8
    return 1
  }))
  apply.shared=(s,j)=>{
    const i=Math.floor(s),t=s-i
    return (weights[i]?.[j]??0)*(1-t)+(weights[i+1]?.[j]??0)*t
  }
  return apply
}

// Build a sparse station mask from the actual surveyed carriageways.
// Blend the entire crowned cross section out before the first contact,
// including paint vertices. No per-triangle vertical offsets at the cut.
export function crownWeight(frontages,axis,half,length){
  if(!frontages?.length)return ()=>1
  const contacts=[]
  for(const entry of frontages){
    entry.ground??=faceIndex(entry.fgd.carriageways.flatMap(polygonTriangles).map(t=>{
      const tri=t.map(([x,z])=>[x,z,0])
      return cross(...tri)<0?tri.reverse():tri
    }))
    for(let s=0;s<=length;s+=.5){
      const frame=axis.frame(s)
      const [x,z]=frame.p
      if(!entry.ground.touches([x-half,z-half,x+half,z+half]))continue
      for(let i=-4;i<=4;i++)if(entry.ground.at(...frame.offset(i*half/4))!=null){
        contacts.push(s)
        break
      }
    }
  }
  if(!contacts.length)return ()=>1
  const w=Array.from({length:Math.ceil(length)+2},(_,i)=>{
    const d=contacts.reduce((min,s)=>Math.min(min,Math.abs(s-i)),Infinity)
    const t=Math.min(1,Math.max(0,(d-3)/12))
    return t*t*(3-2*t)
  })
  return s=>w[Math.max(0,Math.round(s))]??1
}
