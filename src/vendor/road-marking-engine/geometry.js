// Independent of Three.js. Coordinates are [x,z] in metres.
const EPS=1e-8;
const add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]];
const mul=(a,k)=>[a[0]*k,a[1]*k];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1];
const cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const norm=a=>Math.hypot(...a);
const unit=a=>{const n=norm(a);if(n<EPS)throw Error('Zero-length vector');return mul(a,1/n)};
const left=a=>[-a[1],a[0]];
const mix=(a,b,t)=>a+(b-a)*t;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const point=p=>{if(!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite))throw Error('Expected finite [x,z]');return [...p]};
const check=(x,name,lower=0)=>{if(!Number.isFinite(x)||x<=lower)throw Error(name+' must exceed '+lower);return x};
export function pathFromSegments(segments){
  if(!segments?.length)throw Error('Path is empty');
  let total=0; const runs=[];
  for(const s of segments){
    const start=point(s.start),end=point(s.end);
    if(runs.length&&norm(sub(runs.at(-1).end,start))>1e-5)throw Error('Disconnected segments');
    let length, at;
    if(s.type==='line'){
      const dir=unit(sub(end,start));length=norm(sub(end,start));
      at=u=>({p:add(start,mul(dir,u)),t:dir});
    } else if(s.type==='arc'){
      const center=point(s.center),r=norm(sub(start,center));
      check(r,'Radius');
      if(Math.abs(norm(sub(end,center))-r)>1e-5)throw Error('Arc radii differ');
      const theta=Math.atan2(start[1]-center[1],start[0]-center[0]);
      const finish=Math.atan2(end[1]-center[1],end[0]-center[0]);
      let sweep=finish-theta;
      if(s.clockwise){while(sweep>=0)sweep-=2*Math.PI;}else{while(sweep<=0)sweep+=2*Math.PI;}
      if(norm(sub(start,end))<EPS)throw Error('Split full circles into multiple arcs');
      length=Math.abs(sweep)*r;
      at=u=>{const a=theta+sweep*u/length,radial=[Math.cos(a),Math.sin(a)];return {p:add(center,mul(radial,r)),t:mul(left(radial),Math.sign(sweep))};};
    } else throw Error('Unknown path segment '+s.type);
    if(runs.length&&dot(runs.at(-1).at(runs.at(-1).length).t,at(0).t)<0.9999)throw Error('Segments are not tangent-continuous; supply a measured transition');
    runs.push({start,end,from:total,to:total+length,length,at});
    total+=length;
  }
  return {length:total,breaks:runs.map(r=>r.to),at(s){s=clamp(s,0,total);const r=runs.find(r=>s<=r.to+EPS)??runs.at(-1);return r.at(clamp(s-r.from,0,r.length));}};
}
export function offsetProfile(knots){
  if(!knots?.length)throw Error('Missing offset profile');
  knots.forEach((p,i)=>{if(p.length!==2||!p.every(Number.isFinite)||(i&&p[0]<=knots[i-1][0]))throw Error('Invalid offset knots')});
  const profile=s=>{
    if(s<=knots[0][0])return knots[0][1];
    for(let i=1;i<knots.length;i++)if(s<=knots[i][0]){
      const [a,v]=knots[i-1],[b,w]=knots[i];const t=(s-a)/(b-a);
      return mix(v,w,t*t*(3-2*t));
    }
    return knots.at(-1)[1];
  };
  profile.breaks=knots.map(k=>k[0]);return profile;
}
export function dashIntervals(from,to,{dash=3,gap=6,phase=0}={}){
  check(dash,'Dash');check(gap,'Gap');if(![from,to,phase].every(Number.isFinite)||to<from)throw Error('Invalid interval');
  let result=[],period=dash+gap;
  for(let k=Math.floor((from-phase)/period);phase+k*period<to;k++){
    const a=Math.max(from,phase+k*period),b=Math.min(to,phase+k*period+dash);
    if(b-a>EPS)result.push([a,b]);
  }
  return result;
}
function tri(out,a,b,c){const area=cross(sub(b,a),sub(c,a));if(Math.abs(area)>EPS)out.push(...(area<0?[a,b,c]:[a,c,b]));}
function quad(out,a,b,c,d){tri(out,a,b,c);tri(out,a,c,d);}
export function stroke(path,{from=0,to=path.length,width=.15,offset=0,dashed=false,dash=3,gap=6,phase=0,maxStep=.4,tolerance=.005}={}){
  check(width,'Width');check(maxStep,'Max step');check(tolerance,'Tolerance');
  if(![from,to].every(Number.isFinite)||from<0||to>path.length+EPS||to<from)throw Error('Invalid stroke station');
  const off=typeof offset==='function'?offset:()=>offset;
  const center=s=>{const {p,t}=path.at(s);return add(p,mul(left(t),off(s)))};
  const edges=s=>{
    const p=center(s),h=Math.min(.005,path.length/1000);
    const n=left(unit(sub(center(Math.min(path.length,s+h)),center(Math.max(0,s-h)))));
    return [add(p,mul(n,width/2)),add(p,mul(n,-width/2))];
  };
  const out=[];
  function emit(a,b,ea,eb,depth=0){
    const m=(a+b)/2,em=edges(m);
    const err=Math.max(...em.map((p,i)=>norm(sub(p,mul(add(ea[i],eb[i]),.5)))));
    if(depth<20&&(b-a>maxStep||err>tolerance)){emit(a,m,ea,em,depth+1);emit(m,b,em,eb,depth+1);}
    else quad(out,ea[0],ea[1],eb[1],eb[0]);
  }
  for(const [a,b] of dashed?dashIntervals(from,to,{dash,gap,phase}):[[from,to]]){
    const cuts=[a,...[...path.breaks,...(off.breaks??[])].filter(s=>s>a+EPS&&s<b-EPS).sort((a,b)=>a-b),b];
    for(let i=1;i<cuts.length;i++)if(cuts[i]-cuts[i-1]>EPS)emit(cuts[i-1],cuts[i],edges(cuts[i-1]),edges(cuts[i]));
  }
  return out;
}
function polygonArea(p){return p.reduce((a,b,i)=>a+cross(b,p[(i+1)%p.length]),0)/2;}
function pointInTri(p,a,b,c){return [cross(sub(b,a),sub(p,a)),cross(sub(c,b),sub(p,b)),cross(sub(a,c),sub(p,c))].every(x=>x>=-EPS);}
export function triangulate(polygon){
  const p=polygon.map(point);if(p.length>2&&norm(sub(p[0],p.at(-1)))<EPS)p.pop();
  if(p.length<3||Math.abs(polygonArea(p))<EPS)throw Error('Invalid polygon');
  if(polygonArea(p)<0)p.reverse();
  const out=[];let guard=p.length*p.length;
  while(p.length>3&&guard--){
    let ear=false;
    for(let i=0;i<p.length;i++){
      const a=p[(i+p.length-1)%p.length],b=p[i],c=p[(i+1)%p.length];
      if(cross(sub(b,a),sub(c,b))<=EPS)continue;
      if(p.some(q=>q!==a&&q!==b&&q!==c&&pointInTri(q,a,b,c)))continue;
      tri(out,a,b,c);p.splice(i,1);ear=true;break;
    }
    if(!ear)throw Error('Invalid or degenerate polygon');
  }
  tri(out,...p);return out;
}
function clipHalfPlane(poly,n,k,sign){
  const out=[];for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length],da=(dot(a,n)-k)*sign,db=(dot(b,n)-k)*sign;
    if(da>=-EPS)out.push(a);
    if((da>EPS&&db<-EPS)||(da<-EPS&&db>EPS))out.push(add(a,mul(sub(b,a),da/(da-db))));
  }return out;
}
export function hatch(polygon,{angle=45,width=.35,spacing=1.5,phase=0}={}){
  check(width,'Width');check(spacing,'Spacing');if(width>spacing)throw Error('Hatch overlaps');
  const a=angle*Math.PI/180,n=[-Math.sin(a),Math.cos(a)],v=polygon.map(p=>dot(p,n));
  const base=triangulate(polygon),out=[];
  for(let k=Math.floor((Math.min(...v)-phase-width/2)/spacing);phase+k*spacing-width/2<=Math.max(...v);k++){
    const h=phase+k*spacing;
    for(let i=0;i<base.length;i+=3){
      let p=clipHalfPlane(base.slice(i,i+3),n,h-width/2,1);
      p=clipHalfPlane(p,n,h+width/2,-1);
      for(let j=1;j<p.length-1;j++)tri(out,p[0],p[j],p[j+1]);
    }
  }return out;
}
export function rectangle(center,length,width,heading=0){
  check(length,'Length');check(width,'Width');
  const t=[Math.cos(heading),Math.sin(heading)],n=left(t);
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>add(center,add(mul(t,a*length/2),mul(n,b*width/2))));
  return triangulate(corners);
}
export function crosswalk({center,roadWidth,depth=3,bar=.45,gap=.45,heading=0}){
  check(roadWidth,'Road width');check(depth,'Depth');check(bar,'Bar width');check(gap,'Gap');
  const t=[Math.cos(heading),Math.sin(heading)],n=left(t),count=Math.floor((roadWidth+gap)/(bar+gap));
  if(!count) return [];
  return Array.from({length:count},(_,i)=>rectangle(add(center,mul(n,(i-(count-1)/2)*(bar+gap))),depth,bar,heading)).flat();
}
export function transformSymbol(polygon,{center,heading=0,scale=1}) {
  check(scale,'Scale');const c=Math.cos(heading),s=Math.sin(heading);
  return triangulate(polygon.map(([x,z])=>[center[0]+scale*(x*c-z*s),center[1]+scale*(x*s+z*c)]));
}
export function clipToRoad(triangles,roadPolygon){
  const road=triangulate(roadPolygon),out=[];
  for(let i=0;i<triangles.length;i+=3)for(let j=0;j<road.length;j+=3){
    let p=triangles.slice(i,i+3);const q=road.slice(j,j+3);
    for(let k=0;k<3&&p.length;k++){
      const a=q[k],b=q[(k+1)%3],n=left(sub(b,a));p=clipHalfPlane(p,n,dot(a,n),-1);
    }
    for(let k=1;k<p.length-1;k++)tri(out,p[0],p[k],p[k+1]);
  }return out;
}
