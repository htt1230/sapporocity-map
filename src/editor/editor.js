import {railwayEditor} from '../railway/editor.js'
import {loadNetwork,loadWorld,buildWorld,part,subset} from '../world.js'
import {alignment} from '../../alignment.js'
import {areaId,restore,key,readPatch,labels,statuses,asGeoJSON,make,coord,xy,approach} from '../area.js'
import {local,geo,distance} from '../geo.js'
import {models} from '../renderer/facilities.js'
import {preview} from './preview.js'
import {signalPicker} from './signal-picker.js'
import {runtime,stage} from '../signal-pack.js'
import {stations,stationPlate} from '../legacy-signals.js'

const $=id=>document.getElementById(id)
function el(tag,parent,text,cls){
  const e=document.createElement(tag)
  if(cls)e.className=cls
  if(text!=null)e.textContent=text
  parent?.append(e)
  return e
}
const button=(p,t,f,c)=>{const b=el('button',p,t,c);b.onclick=f;return b}
const ll=([x,y])=>[y,x], pair=p=>[p.lng,p.lat]
const names={border:'地区境界',center:'中心線',edge:'道路縁',speed:'最高速度',start:'規制開始',end:'規制終了',oneway:'一方通行',node:'交差点',...labels}
const colors=['#087667','#708894','#536b79','#c84237','#0f8b64','#b93433','#3274b8','#263e51','#284d68','#267f83','#c74538','#906232','#657e99','#596466','#537b95','#578434','#ad3037']
const color=Object.fromEntries(Object.keys(names).map((k,i)=>[k,colors[i]]))
const dot=(p,k)=>el('i',p).style.setProperty('--c',color[k])
const map=L.map('map',{zoomControl:false,maxZoom:23,minZoom:9,zoomSnap:.25,attributionControl:false})
L.control.zoom({position:'bottomright'}).addTo(map)
L.control.scale({imperial:false,position:'bottomleft'}).addTo(map)
L.control.attribution({prefix:false}).addTo(map).addAttribution('国土地理院 基盤地図情報・Vector 加工・Geoshape・JARTIC・© OpenStreetMap contributors')
const drawRail=railwayEditor(map,change,part)
const layers={}, enabled={}
let selection=null, adding=null, area, source, patch
let scope='',world
const current=()=>scope||areaId
const past=[], future=[]
function updateView(){
  const shown=o=>!scope||o.scope===scope
  area={...world,boundary:world.zones.get(current())??[],roads:world.roads.filter(shown),
    nodes:world.nodes.filter(shown),regulations:world.regulations.filter(shown),items:world.items.filter(shown)}
  $('border').disabled=!area.boundary.length
}
function updateWorld(next){
  const nextWorld=buildWorld(source,next)
  if(!nextWorld.roads.length)throw Error('対象道路がありません')
  world=nextWorld
  updateView()
}
function itemOwner(o){
  // Historical signal overrides always live in the original v1 patch.
  if(o.id.startsWith('legacy:')&&['signal','pedestrian'].includes(o.kind))return areaId
  return o.scope??current()
}
const ownerOf=id=>world.roads.find(o=>o.id===id)?.scope??current()
function nearestRoad(latlng){
  const p=local(pair(latlng))
  let best,range=Infinity
  for(const road of area.roads){
    const axis=alignment(road.points.map(local)),d=distance(p,axis.point(axis.nearest(p)))
    if(d<range){range=d;best=road}
  }
  return best
}
const note=t=>$('state').textContent=t
const hint=t=>$('hint').textContent=t
for(const [k,name] of Object.entries(names)){
  const l=el('label',$('layers')),cb=el('input',l)
  cb.type='checkbox'
  cb.checked=enabled[k]=true
  dot(l,k);l.append(name)
  layers[k]=L.layerGroup().addTo(map)
  cb.onchange=()=>{enabled[k]=cb.checked;cb.checked?layers[k].addTo(map):layers[k].remove();list()}
}
for(const [k,v] of Object.entries(labels))$('addKind').add(new Option(v,k))
function save(){
  try{localStorage.setItem(key,JSON.stringify(patch));note('保存済み');return true}
  catch(e){note('保存失敗 '+e.message);return false}
}
function commit(next){
  try{
    readPatch(next)
    const updated=buildWorld(source,next)
    const conflicts=updated.parts.flatMap(p=>p.area.fgd?.pending??[])
    if(conflicts.length>world.parts.flatMap(p=>p.area.fgd?.pending??[]).length){
      localStorage.setItem(key+':pending',JSON.stringify({patch:next,conflicts}))
      note(conflicts[0].reason);return
    }
    if(!updated.roads.length)throw Error('対象道路がありません')
    if(selection?.type==='item' && !updated.items.some(o=>o.id===selection.id)){
      note('道路範囲外、または草を配置できない位置です');render();return
    }
    past.push(patch);if(past.length>80)past.shift()
    future.length=0;patch=next;world=updated;updateView()
    save();render()
  }catch(e){note(e.message);console.error(e)}
}
function change(fn){const p=structuredClone(patch);fn(p);commit(p)}
function historyStep(from,to){
  if(!from.length)return
  to.push(patch);patch=from.pop();updateWorld(patch);save();render()
}
$('undo').onclick=()=>historyStep(past,future)
$('redo').onclick=()=>historyStep(future,past)
$('save').onclick=save
window.addEventListener('keydown',e=>{
  if(e.key==='Escape')return select(null)
  if((e.ctrlKey||e.metaKey)&&!e.target.matches('input,select')){
    const id=({s:'save',z:e.shiftKey?'redo':'undo',y:'redo'})[e.key.toLowerCase()]
    if(id){e.preventDefault();$(id).click()}
  }
})
const uuid=()=>crypto.randomUUID?.()??'user-'+Date.now()+'-'+Math.random()
const picked=()=>area.items.find(o=>o.id===selection?.id)
function select(type,id){
  selection=type?{type,id}:null
  adding=null;render()
}
function storeItem(o,fields={}){
  const {native,legacyUnchanged,useLegacyArm,useLegacyPost,legacyDatum,...data}=o
  const edited={...data,...fields,updatedAt:new Date().toISOString()}
  selection={type:'item',id:o.id}
  change(p=>{part(p,itemOwner(o)).items[o.id]=edited})
}
function add(kind,latlng,fields={}){
  const road=nearestRoad(latlng)
  const owner=scope||road?.scope||areaId
  const poles=area.items.filter(o=>o.kind==='pole').sort((a,b)=>latlng.distanceTo(coord(a))-latlng.distanceTo(coord(b)))
  if(kind==='wire'&&poles.length<2)return note('電柱を2本以上追加してください')
  const o=make(kind,uuid(),{scope:owner,roadId:road?.id,lon:latlng.lng,lat:latlng.lat,source:'手動',status:'未設定',
    ...(kind==='wire'?{from:poles[0].id,to:poles[1].id}:{}),
    ...(kind==='signal'?{modelId:'legacy-vehicle'}:kind==='pedestrian'?{modelId:'legacy-pedestrian'}:{}),...fields})
  adding=null
  storeItem(o)
}
$('add').onclick=()=>{
  adding=$('addKind').value
  if(adding==='wire')return add(adding,map.getCenter())
  hint(labels[adding]+' の設置位置をクリック ・ Esc で解除')
  map.getContainer().style.cursor='crosshair'
}
map.on('click',e=>adding?add(adding,e.latlng):select(null))
$('border').onclick=()=>select('border')
function fit(){
  const points=area.roads.flatMap(r=>r.points.map(ll))
  if(!scope)for(const entry of source.regions.values()){
    if(entry.bounds){const [l,b,r,t]=entry.bounds;points.push([b,l],[t,r])}
  }
  if(points.length)map.fitBounds(points,{padding:[42,64],animate:false})
}
async function choose(id){
  await source.ensure(id)
  scope=id;selection=null;adding=null
  $('district').value=id
  updateWorld(patch)
  fit();render()
}
$('district').onchange=e=>choose(e.target.value).catch(e=>note(e.message))
$('fit').onclick=()=>choose('')
function menu(){
  $('district').length=1
  for(const [id,name] of world.names)$('district').add(new Option(name,id))
  $('district').value=scope
}
function marker(layer,p,cls,size,text='',drag){
  const span=el('span',null,text)
  const m=L.marker(p,{icon:L.divIcon({className:cls,iconSize:[size,size],html:span}),draggable:!!drag,autoPan:true}).addTo(layers[layer])
  if(drag)m.on('dragend',()=>drag(m.getLatLng()))
  return m
}
function vertices(points,fn,layer='center'){
  const ring=String(points[0])===String(points.at(-1))
  points.slice(0,ring?-1:undefined).forEach((p,i)=>marker(layer,ll(p),'vertex',13,'',v=>{
    const pts=points.slice();pts[i]=pair(v);if(!i&&ring)pts[pts.length-1]=pts[0]
    fn(pts)
  }))
}
function patchRoad(id,fields){
  change(p=>{
    const roads=part(p,ownerOf(id)).roads
    roads[id]={...roads[id],...fields}
  })
}
function paint(){
  Object.values(layers).forEach(l=>l.clearLayers())
  const bounds=map.getBounds().pad(.12)
  for(const [id,ring] of world.zones)if(!scope||scope===id)L.polygon(ring.map(ll),{color:color.border,dashArray:'7 5',weight:2,fillOpacity:.045,interactive:false}).addTo(layers.border)
  const m=map.getCenter(),ppm=1/m.distanceTo(map.containerPointToLatLng(map.latLngToContainerPoint(m).add([1,0])))
  for(const r of area.roads){
    const coords=r.points.map(ll)
    if(!bounds.intersects(L.latLngBounds(coords)))continue
    const line=(k,c,w,opts={})=>L.polyline(coords,{color:c,weight:w,interactive:false,lineCap:'butt',...opts}).addTo(layers[k])
    line('edge',color.edge,(r.width+r.left+r.right)*ppm+1.6)
    line('edge','#d1d9d8',(r.width+r.left+r.right)*ppm)
    line('edge','#fdfefd',r.width*ppm)
    const active=selection?.type==='road'&&selection.id===r.id
    line('center',active?'#ea762f':color.center,active?3:1.4,{dashArray:'6 4'})
    line('edge','transparent',Math.max(10,r.width*ppm),{interactive:true,bubblingMouseEvents:false}).on('click',e=>adding?add(adding,e.latlng):select('road',r.id))
  }
  for(const r of area.regulations){
    if(!r.points?.length||!['speed','oneway'].includes(r.type))continue
    const pts=r.points.map(ll), k=r.type
    if(!bounds.intersects(L.latLngBounds(pts)))continue
    L.polyline(pts,{color:color[k],weight:3,opacity:.65,interactive:false}).addTo(layers[k])
    const p=pts[Math.max(0,Math.floor(pts.length/2)-1)],q=pts[Math.floor(pts.length/2)]
    for(const [key,pos] of [['start',pts[0]],['end',pts.at(-1)]])if(r[key]===true)L.circleMarker(pos,{radius:9,color:color[key],fill:false,interactive:false}).addTo(layers[key])
    const label=marker(k,[(p[0]+q[0])/2,(p[1]+q[1])/2],'pin',24,k==='speed'?String(r.speed??'–'):'➜')
    label.getElement()?.style.setProperty('--c',color[k])
    if(k==='oneway'){
      const a=map.latLngToLayerPoint(p),b=map.latLngToLayerPoint(q)
      const span=label.getElement()?.firstChild
      if(span)span.style.cssText='display:block;transform:rotate('+Math.atan2(b.y-a.y,b.x-a.x)+'rad)'
    }
  }
  for(const n of area.nodes)if(map.getZoom()>=15&&bounds.contains(ll(geo(n.p))))marker('node',ll(geo(n.p)),'node',14).on('click',e=>adding?add(adding,e.latlng):select('node',n.id))
  const items=new Map(world.items.map(o=>[o.id,o]))
  for(const o of area.items){
    const active=selection?.id===o.id, k=o.kind
    if(!active&&map.getZoom()<17&&!['signal','sign'].includes(k))continue
    if(k!=='wire'&&!bounds.contains(coord(o)))continue
    if(k==='wire'){
      const line=[items.get(o.from),items.get(o.to)].map(coord)
      if(!bounds.intersects(L.latLngBounds(line)))continue
      L.polyline(line,{color:active?'#f47c29':color.wire,weight:active?4:2,bubblingMouseEvents:false}).addTo(layers.wire).on('click',()=>select('item',o.id))
      continue
    }
    if(o.plate){
      const mode=/^[15]05/.test(o.plate)?'start':/^[15]07/.test(o.plate)?'end':null
      if(mode)L.circleMarker(coord(o),{radius:16,color:color[mode],weight:2,fill:false,interactive:false}).addTo(layers[mode])
    }
    const size=active||map.getZoom()>=19?23:14
    const icon=marker(k,coord(o),'pin'+(active?' chosen':''),size,size>16?({signal:'灯',pedestrian:'歩',pole:'柱',cover:'蓋',drain:'排',grass:'草',sign:o.speed||'標',busStop:'バ'})[k]:'',p=>storeItem(o,{lon:p.lng,lat:p.lat}))
    icon.getElement()?.style.setProperty('--c',color[k])
    icon.setZIndexOffset(active?2000:k==='grass'?-200:0)
    icon.on('click',e=>adding?add(adding,e.latlng):select('item',o.id))
    icon.bindTooltip(el('span',null,labels[k]+(k==='busStop'?' ・ '+o.stopName:'')+' ・ '+o.status))
  }
  if(selection?.type==='border')vertices(area.boundary,pts=>change(p=>part(p,current()).boundary=pts),'border')
  if(selection?.type==='road'){
    const id=selection.id
    const points=area.roads.find(r=>r.id===id)?.points
    if(points)vertices(points,pts=>change(p=>{
      for(const r of area.roads){
        const updated=r.points.map(q=>{
          const j=points.findIndex(v=>String(v)===String(q))
          return j>=0?pts[j]:q
        })
        if(String(updated)!==String(r.points)){
          const rows=part(p,r.scope).roads
          rows[r.id]={...rows[r.id],points:updated}
        }
      }
    }))
  }
}
function list(){
  const box=$('list');box.replaceChildren()
  const results=area.items.filter(o=>enabled[o.kind]&&[o.id,o.modelId,labels[o.kind],o.status,o.stopName,o.stopNameRoman].join(' ').includes($('search').value.trim()))
  $('count').textContent=results.length
  for(const o of results.slice(0,180)){
    const b=button(box,'',()=>{map.setView(coord(o),Math.max(map.getZoom(),19));select('item',o.id)},selection?.id===o.id?'active':'')
    dot(b,o.kind);el('span',b,labels[o.kind]+' '+(o.kind==='busStop'?o.stopName:(o.speed||o.modelId)));el('small',b,o.status)
    b.title=o.id;b.dataset.item=o.id
  }
  if(results.length>180)button(box,'残り '+(results.length-180)+' 件を表示',()=>{
    for(const o of results.slice(180)){
      const b=button(box,labels[o.kind]+' '+(o.kind==='busStop'?o.stopName:o.modelId),()=>{map.setView(coord(o),19);select('item',o.id)})
      b.title=o.id
    }
  })
}
$('search').oninput=()=>{if(area)list()}
const panel=$('inspector')
function field(label,value,update,choices,step='any'){
  const row=el('label',panel,label), input=el(choices?'select':'input',row)
  if(choices)for(const option of choices){
    const [v,t,disabled]=Array.isArray(option)?option:[option,option]
    const entry=new Option(t,v);entry.disabled=!!disabled;input.add(entry)
  }
  if(typeof value==='boolean'){input.type='checkbox';input.checked=value}
  else{
    if(!choices&&typeof value==='number'){input.type='number';input.step=step}
    input.value=value??''
  }
  input.onchange=()=>update(input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value)
}
function open3(){
  if(!save())return
  location.href='./'+(selection?.id?'?focus='+encodeURIComponent(selection.id):scope&&scope!==areaId?'#districts':'')
}
$('open3').onclick=open3

function roadFields(road,row,info){
  const set=fields=>patchRoad(road.id,fields)
  const axis=alignment(road.points.map(local)),length=axis.length
  const heading=t=>el('h3',panel,t)
  if(road.left||road.right){
    field('縁石幅 m',road.curbWidth??world.data.curb.width,v=>set({curbWidth:v}),null,.01)
    field('縁石高 m',road.curbHeight??world.data.curb.height,v=>set({curbHeight:v}),null,.01)
  }
  const region=source.regions.get(ownerOf(road.id))
  if(region?.fgd)button(panel,'歩道・縁石の境界補正',()=>window.open('./scraping/viewer_boundary.html?area='+encodeURIComponent(region.id),'_blank','noopener'))
  heading('路面標示')
  info('始点から '+length.toFixed(1)+' m。標示を追加すると、この区間の標示を編集リストに切り替えます。')
  const marks=road.paint??[]
  const types=[['center','中央線'],['lane','車線境界線'],['edge','車道外側線'],['stop','停止線'],['crossing','横断歩道']]
  for(const [i,m] of marks.entries()){
    const replace=fields=>set({paint:marks.map((p,j)=>i===j?{...p,...fields}:p)})
    field('種類',m.kind,v=>replace({kind:v}),types)
    for(const [k,t] of [['from','開始 m'],['to','終了 m'],['offset','横位置 m'],['width','幅 m'],['dash','破線長 m'],['gap','間隔 m']])
      field(t,m[k],v=>replace({[k]:v}),null,.05)
    button(panel,'標示を削除',()=>set({paint:marks.filter((_,j)=>j!==i)}))
  }
  const bar=row()
  for(const [kind,name] of types)button(bar,'＋ '+name,()=>{
    const stop=kind==='stop',cross=kind==='crossing'
    const width=stop?road.width/2-.2:cross?road.width-.3:.15
    const offset=stop?-road.width/4:kind==='edge'?road.width/2-.25:0
    const from=stop||cross?Math.max(0,length-(stop?7:6)):0
    set({paint:[...marks,{kind,width,offset,from,to:Math.min(length,from+(stop?.45:cross?4:length)),dash:0,gap:0}]})
  })
  if(road.paint)button(panel,'元の標示に戻す',()=>change(p=>delete part(p,road.scope).roads[road.id].paint))
  heading('規制の補正')
  const rules=area.regulations.filter(o=>o.roadId===road.id)
  function update(i,fields){
    set({rules:rules.map((r,j)=>j===i?{...r,...fields}:r)})
  }
  for(const [i,r] of rules.entries()){
    if(r.type==='stop'){
      heading(r.direction?'一時停止 · '+(r.direction===1?'順方向':'逆方向'):'一時停止 · 未確認（方向不明・標識非表示）')
    }
    if(!['speed','oneway'].includes(r.type)||!r.points?.length)continue
    const name=r.type==='speed'?'最高速度':'一方通行'
    if(r.type==='speed')field(name+' km/h',r.speed,v=>{if(v>0&&v<=120)update(i,{speed:v})})
    else heading(name)
    for(const [k,t] of [['start','規制開始'],['end','規制終了']]){
      field(t,!!r[k],v=>update(i,{[k]:v}))
      const j=k==='start'?0:r.points.length-1
      field(t+' m',axis.nearest(local(r.points[j])),s=>{
        const points=r.points.slice()
        points[j]=geo(axis.point(Math.max(0,Math.min(length,s))))
        update(i,{points})
      },null,.1)
    }
    field('方向',r.direction??0,v=>update(i,{direction:+v}),[[0,'両方向'],[1,'順方向'],[-1,'逆方向']])
    button(panel,'規制を削除',()=>set({rules:rules.filter((_,j)=>j!==i)}))
  }
  const buttons=row()
  for(const type of ['speed','oneway'])button(buttons,type==='speed'?'＋ 最高速度':'＋ 一方通行',()=>{
    const speed=type==='speed'?Number(prompt('確認した最高速度（km/h）')):undefined
    if(type==='speed'&&!(speed>0&&speed<=120))return
    set({rules:[...rules,{type,speed,points:road.points,roadId:road.id,id:uuid(),source:'手動',direction:1,start:true,end:true}]})
  })
}

function inspect(){
  panel.replaceChildren()
  const info=text=>el('p',panel,text)
  const row=()=>el('div',panel,null,'row')
  const h=t=>el('h2',panel,t)
  const id=selection?.id
  if(selection?.type==='border'){
    h('地区境界の補正')
    info('白い頂点をドラッグして境界を調整します。取得済みの道路候補を再判定します。')
    button(panel,'原境界に戻す',()=>change(p=>delete part(p,current()).boundary))
    return
  }
  const road=selection?.type==='road'&&area.roads.find(r=>r.id===id)
  if(road){
    h('道路断面');info(id)
    info(world.names.get(road.scope))
    info('白い点をドラッグして中心線を移動。左右は座標列の進行方向を基準にします。')
    for(const [k,label] of [['width','車道幅 m'],['left','左歩道 m'],['right','右歩道 m']])field(label,road[k],n=>patchRoad(id,{[k]:n}),null,.01)
    button(panel,'元の断面・線形に戻す',()=>change(p=>delete part(p,road.scope).roads[id]))
    roadFields(road,row,info)
    el('h3',panel,'交通規制')
    const osm=source.traffic.osmAttributes?.filter(a=>a.roadId===id)
    if(osm?.length)info('OSM '+osm.map(a=>JSON.stringify(a.tags??a.attributes)).join(' / '))
    const rules=area.regulations.filter(r=>r.roadId===id)
    if(!rules.length)info('未設定')
    for(const r of rules)info([r.type,r.speed&&r.speed+' km/h',r.source,r.conditions&&JSON.stringify(r.conditions)].filter(Boolean).join(' ・ '))
    return
  }
  const node=selection?.type==='node'&&area.nodes.find(n=>n.id===id)
  if(node){
    h('交差点の灯器');info('進入方位は真北から時計回り。道路ごとに灯器を追加できます。')
    for(const arm of node.arms){
      el('h3',panel,'進入 '+arm.bearing.toFixed(1)+'°')
      button(panel,arm.roadId,()=>select('road',arm.roadId),'entry')
      for(const o of area.items.filter(o=>o.junctionId===id&&o.roadId===arm.roadId)){
        const role=o.kind==='signal'?(o.role==='aux'?'補助灯器':'主灯器'):labels[o.kind]
        button(panel,role+'　'+o.modelId+(o.arrowHead?' ＋ 矢印':''),()=>select('item',o.id),'entry')
      }
      const buttons=row()
      for(const k of ['signal','pedestrian'])button(buttons,'＋ '+labels[k],()=>add(k,map.getCenter(),approach(node,arm,k)))
    }
    return
  }
  const o=picked()
  if(!o){
    h(world.names.get(scope)??'すべての描画済み道路')
    info('札幌市北区　/　'+(scope||world.names.size+' 地区・路線'))
    const stats=el('div',panel,null,'stat')
    el('strong',stats,area.roads.length+' 区間　'+area.nodes.length+' 接続点')
    el('span',stats,area.items.length+' 設備　・　'+area.regulations.length+' 規制')
    el('h3',panel,'編集を始める')
    info('道路を選ぶと幅員や中心線を補正できます。白丸は交差点です。設備はドラッグして動かせます。')
    info('追加する種類を選んで「＋ 追加」を押し、地図上の設置位置をクリックしてください。電線は両端の電柱を指定します。')
    info('変更はこのブラウザに自動保存します。推定配置は現地確認後に「確認済み」に変更してください。')
    info('表示用の規制候補です。実際の交通判断には使用できません。')
    return
  }
  const set=(k,v)=>{
    if(k==='modelId'&&v==='speed'&&!o.speed){
      const n=prompt('確認した最高速度を入力してください（km/h）')
      if(!n||!Number.isInteger(+n)||+n<1||+n>120)return inspect()
      return storeItem(o,{modelId:v,speed:+n})
    }
    if(k==='arrow'&&o.modelId==='oneway')return storeItem(o,{arrow:v,oneWayVariant:v==='straight'?'326-B':'326-A'})
    if(k==='modelId'&&signal){
      const model=options.find(m=>m.id===v)
      return storeItem(o,{
        modelId:v,control:'auto',...(!v&&{arrowHead:null}),
        orientation:model?.orientation??o.orientation,
        ...(o.status!=='確認済み'&&model?.manufacturer&&{manufacturer:model.manufacturer,designation:model.model??''}),
      })
    }
    storeItem(o,{[k]:v})
  }
  const edit=(k,label,choices,def='')=>field(label,o[k]??def,v=>set(k,v),choices)
  const signal=['signal','pedestrian'].includes(o.kind)
  h(labels[o.kind])
  const options=models.filter(m=>m.kind===o.kind)
  const packed=signal&&o.modelId&&!options.some(m=>m.id===o.modelId)
  if(o.id==='legacy:guide')options.unshift({id:'guide',name:'既存の青看板'})
  if(o.kind!=='wire'){
    const host=el('div',panel);host.id='preview'
    const thumbs=el('div',panel);thumbs.id='thumbs'
    const show=(item,choices=[])=>{
      host.replaceChildren()
      preview(host,thumbs,item,choices,v=>set('modelId',v)).catch(e=>host.textContent=e.message)
    }
    show(o,signal?options:[])
    if(signal)signalPicker(panel,o,patch=>storeItem(o,patch),show,uuid)
  }
  edit('modelId','描画モデル',[
    ...(signal?[['','未設定']]:[]),
    ...(packed?[[o.modelId,'パック / '+o.modelId]]:[]),
    ...options.map(m=>[m.id,m.name+(m.fallback?'（従来形状で表示）':''),m.disabled]),
  ])
  edit('status','確認状態',statuses)
  if(o.kind==='drain')field('蓋の材質',o.finish??0,v=>set('finish',+v),[[0,'標準・錆鉄'],[1,'茶色・錆鉄'],[2,'銀色・めっき']])
  if(signal){
    const model=options.find(m=>m.id===o.modelId)
    if(model?.fallback)info('固有の3Dモデルが未登録のため、従来の灯器形状で表示します。選択したメーカー・型式は保存されます。')
    if(o.kind==='signal'){
      edit('role','役割',[['main','主灯器'],['aux','補助灯器']],'main')
      const plate=o.locality===undefined?stationPlate(o.id)?.label:o.locality?.label
      const plates=new Set(stations.map(v=>v[2]))
      if(plate)plates.add(plate)
      field('交差点地名板',plate??'',label=>set('locality',label?{label,confirmed:true}:null),[['','なし'],...plates])
    }
    edit('manufacturer','メーカー（空欄は未設定）')
    edit('designation','調査型式（空欄は未設定）')
    if(packed){
      const caption=el('p',panel,o.modelId)
      runtime().then(api=>api.getModel(o.modelId)).then(r=>{
        caption.textContent=[r.maker,r.product,r.code,r.light,stage(r)].join(' ・ ')
      }).catch(()=>caption.textContent='未登録の型式 '+o.modelId)
      const states=o.kind==='signal'?[['green','青'],['yellow','黄'],['red','赤'],['red-flash','赤点滅'],['yellow-flash','黄点滅']]:
        [['walk','青'],['walk-flash','青点滅'],['stop','赤']]
      edit('control','点灯制御',[['auto','交差点サイクル'],...states,['off','消灯']],'auto')
    }else{
      edit('orientation','取付方向',[['vertical','縦型'],['horizontal','横型']])
      if(!o.arrowHead&&o.kind==='signal')edit('arrow','従来の矢印灯器',[['','なし'],['left','左'],['right','右'],['straight','直進'],['left straight','左・直進'],['straight right','直進・右']])
      edit('hood','フード',null,true)
    }
    if(o.arrowHead){
      const a=o.arrowHead
      info('矢印灯器 '+a.modelId)
      const dir={left:'左',right:'右',straight:'直進','up-left':'左斜め前','up-right':'右斜め前','down-left':'左斜め後','down-right':'右斜め後'}
      const row=el('label',panel,'矢印方向'),select=el('select',row)
      runtime().then(async api=>{
        for(const d of api.statesFor(await api.getModel(a.modelId)))if(d!=='off')select.add(new Option(dir[d]||d,d))
        select.value=a.direction
      }).catch(()=>row.textContent='矢印型式が未登録です')
      select.onchange=()=>set('arrowHead',{...a,direction:select.value})
      field('矢印点灯',a.control,v=>set('arrowHead',{...a,control:v}),[['auto','主灯赤からの指定区間'],['on','点灯確認'],['off','消灯']])
      if(a.control==='auto'){
        for(const [key,title] of [['start','赤開始からの秒数'],['duration','矢印点灯秒数']])
          field(title,a[key]??0,v=>set('arrowHead',{...a,[key]:Math.max(0,v||0)}),null,.1)
        if(!a.duration)info('秒数未設定のため消灯します。')
      }
      button(panel,'矢印灯器のみ削除',()=>set('arrowHead',null))
    }
    edit('post','支柱',null,true);edit('arm','アーム m',null,0)
    const arms=area.nodes.flatMap(n=>n.arms.map(a=>[n,a]))
    const current=arms.findIndex(([n,a])=>a.roadId===o.roadId&&n.id===o.junctionId)
    field('対象進入路',current,v=>{
      if(v==='-1')storeItem(o,{junctionId:null,roadId:null,approach:null})
      else{const [n,a]=arms[+v];storeItem(o,{junctionId:n.id,roadId:a.roadId,approach:a.bearing,rotation:(a.bearing+180)%360})}
    },[[-1,'未設定'],...arms.map(([n,a],i)=>[i,a.bearing.toFixed(1)+'° / '+a.roadId+' / '+n.id])])
    if(o.junctionId)button(panel,'交差点の灯器一覧',()=>select('node',o.junctionId))
  }
  if(o.kind==='busStop'){
    edit('stopName','停留所名（日本語）')
    edit('stopNameRoman','ローマ字表記（空欄可）')
    info('名称は表裏の黄色帯に反映されます。時刻表は見本です。')
  }
  if(o.kind==='sign'){
    if(o.modelId==='speed')edit('speed','速度 km/h',null,0)
    edit('plate','補助標識',[['','なし'],'505-A','505-B','505-C','506','506-2','507-A','507-B','507-C','507-D'])
    if(o.modelId==='oneway')edit('arrow','方向',[['left','左'],['right','右'],['straight','直進']],'left')
    if(o.modelId==='direction')edit('arrow','方向',[['left','左'],['right','右'],['straight','直進'],['left straight','左・直進'],['straight right','直進・右']])
  }
  if(o.kind==='pole')edit('arm','腕金長 m',null,1.3)
  if(o.kind==='pole')for(const [k,t] of [['transformer','変圧器'],['stay','支線'],['lamp','街路灯']])edit(k,t,null,false)
  if(o.kind==='wire'){
    edit('scale','線径倍率')
    for(const [k,t] of [['from','始点柱'],['to','終点柱']])edit(k,t,world.items.filter(p=>p.kind==='pole'&&p.id!==o[k==='to'?'from':'to']).map(p=>p.id))
  }else{
    el('h3',panel,'配置・寸法')
    for(const [k,t] of [['lat','緯度'],['lon','経度'],['height',o.kind==='busStop'?'地表からの補正高 m':'設置高 m'],['rotation','方位角 °'],['scale','寸法倍率']])edit(k,t)
    if(!signal)edit('roadId','道路',[['','未設定'],...area.roads.map(r=>r.id)])
  }
  const actions=row()
  button(actions,'3D で見る',open3)
  if(subset(patch,itemOwner(o)).items[o.id])
    button(actions,'従来配置に戻す',()=>change(p=>delete part(p,itemOwner(o)).items[o.id]))
  button(actions,'複製',()=>{
    const id=uuid()
    const arrowHead=o.arrowHead?{...o.arrowHead,id:uuid(),parentId:id}:null
    storeItem({...o,id,arrowHead,locality:o.locality===undefined?stationPlate(o.id):o.locality,source:'手動複製',status:'未設定',lon:o.lon+.000012})
  })
  button(actions,'削除',()=>{selection=null;change(p=>{const delta=part(p,itemOwner(o));delete delta.items[id];delta.removed.push(id)})},'danger')
  info(o.id);info(o.source+' ・ '+o.updatedAt)
  if(o.conditions)info(JSON.stringify(o.conditions))
}
function render(){
  $('undo').disabled=!past.length;$('redo').disabled=!future.length
  map.getContainer().style.cursor=''
  hint(selection?.type==='item'?'ドラッグで移動 ・ 右側で詳細を変更':'道路・交差点・設備をクリックして編集')
  const scroll=$('right').scrollTop
  paint();drawRail(world,scope);list();inspect()
  $('right').scrollTop=selection?.id===$('right').dataset.id?scroll:0
  $('right').dataset.id=selection?.id??''
}
for(const ext of ['json','geojson'])$(ext).onclick=async()=>{
  if(ext==='geojson'){
    for(const id of source.regions.keys())await source.ensure(id)
    updateWorld(patch)
  }
  const obj=ext==='json'?patch:asGeoJSON({...world,boundary:world.primary.boundary},patch)
  const a=el('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}))
  a.download='sapporocity-map.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
$('import').onclick=()=>$('file').click()
$('file').onchange=async e=>{
  const file=e.target.files[0];if(!file)return
  try{selection=null;commit(readPatch(JSON.parse(await file.text())))}catch(e){note(e.message)}
  e.target.value=''
}
async function start(){
  source=await loadWorld(await loadNetwork(),true)
  patch=restore()
  selection=null;scope=''
  updateWorld(patch);menu();fit();render();note('自動保存 有効')
}
$('reload').onclick=()=>start().catch(e=>note(e.message))
try{
  await start()
  map.on('moveend',()=>loadVisible().catch(e=>note(e.message)))
  await loadVisible()
}catch(e){console.error(e);note('読込失敗 '+e.message)}

async function loadVisible(){
  paint()
  if(scope)return
  const bounds=map.getBounds()
  const needed=[...source.regions].filter(([id,r])=>{
    if(source.cache.has(id)||!r.bounds)return false
    const [l,b,u,t]=r.bounds
    return bounds.intersects([[b,l],[t,u]])&&(map.getZoom()>=14||source.regions.size<=4)
  })
  if(!needed.length)return
  await Promise.all(needed.map(([id])=>source.ensure(id)))
  updateWorld(patch)
  render()
}
