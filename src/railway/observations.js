// Visual survey supplements to previously published, estimated features.
// See survey/sapporo/kita-ku/takuhoku/railway-review.json for evidence.
// Apply once to immutable source rows, before editor patches.
const legend={"line":"学 園 都 市 線","station":"拓　北","kana":"たくほく","latin":"Takuhoku","prefix":"G","number":"09","zone":"札","west":["し の ろ","Shinoro"],"east":["あいのさときょういくだい","Ainosato-Kyoikudai"]}
const profiles={
  'sassho-takuhoku':{
    // Move the legs of the estimated portals clear of both passenger platforms.
    'north':{recess:.78},
    'south':{latin:'TAKUHOKU',entranceSide:'east'},
    'link':{eastRoom:true,stairOffset:7.39},
    'platform-0':{legend,destination:'あいの里教育大方面',exitX:64},
    'platform-1':{legend,destination:'札幌方面',exitX:88},
    'support-14':{width:7.85},
    'support-15':{width:7.85,shiftAlong:7.5},
    'support-16':{width:7.85},
    'support-10':{type:'cantilever'},
    'support-11':{type:'cantilever'},
    'support-12':{type:'cantilever'},
    'kato':{paving:'north-slab',gateLegend:['踏切','高電圧電線注意'],greenBoard:true,approach:'left',beamCross:true,clearance:'4.5M'},
    'kosan':{approachLength:8.6,signalCase:'square',pedestrianSigns:true,raisedCabinet:true}
  }
}

// Work in the crossing frame, even when the road belongs to a neighbour.
// Reserve the stair and two ramps before the normal pavement checks.
export function clearApproach([x,z],crossings,blocked){
  for(const c of crossings){
    const [u,v]=c.points[0],a=-(c.rotation??0)*Math.PI/180
    const cos=Math.cos(a),sin=Math.sin(a)
    const along=(x-u)*cos+(z-v)*sin,across=-(x-u)*sin+(z-v)*cos
    if(Math.abs(across)>c.approachLength||Math.abs(along)>c.width/2+.42)continue
    const side=Math.sign(along)||1
    for(const sign of [side,-side]){
      const delta=sign*(c.width/2+1.52)-along
      const p=[x+cos*delta,z+sin*delta]
      if(!blocked?.(...p))return p
    }
  }
}

export function surveyedRail(record){
  const profile=profiles[record.id]
  if(!profile)return record
  const features=record.features.map(o=>{
    if(!o.id.startsWith(record.id+'-'))return o
    const patch=profile[o.id.slice(record.id.length+1)]
    if(!patch||o.manual||o.status!=='estimated')return o
    const {shiftAlong,...detail}=patch
    if(shiftAlong){
      // Only estimated supports may slide along the original alignment.
      const [x,z]=o.points[0]
      const guide=record.features.find(f=>f.kind==='track').points
      const i=guide.findIndex(p=>p[0]>x)
      if(i>0){
        const [a,b]=guide[i-1],[u,v]=guide[i],d=Math.hypot(u-a,v-b)
        detail.points=[[x+shiftAlong*(u-a)/d,z+shiftAlong*(v-b)/d]]
      }
    }
    return {...o,...detail}
  })
  const rows=new Map(features.map(o=>[o.id,o]))
  for(const [i,o] of features.entries()){
    const c=rows.get(o.parent)
    if(!c||o.manual||o.status!=='estimated')continue
    if(c.signalCase&&o.kind==='warning')features[i]={...o,signalCase:c.signalCase}
    if(c.approach!=='left'||!['warning','arm'].includes(o.kind))continue
    const [x,z]=c.points[0],angle=-c.rotation*Math.PI/180
    const a=Math.cos(angle),b=Math.sin(angle),[u,v]=o.points[0]
    const offset=(u-x)*a+(v-z)*b
    const shift=-o.side*(c.width/2+.15)-offset
    features[i]={...o,points:[[u+shift*a,v+shift*b]],sweep:-o.side,
      crossbuck:o.kind==='warning',crossingName:c.name}
  }
  return {...record,features}
}
