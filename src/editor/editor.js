import { fixedApproaches } from '../network.js'
import {load,restore,key,readPatch,buildArea,labels,statuses,asGeoJSON,make,coord,xy,approach} from '../area.js'
import {local,geo,distance} from '../geo.js'
import {models} from '../renderer/facilities.js'
import {preview} from './preview.js'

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
const colors=['#087667','#708894','#536b79','#c84237','#0f8b64','#b93433','#3274b8','#263e51','#284d68','#267f83','#c74538','#906232','#657e99','#596466','#537b95','#578434']
const color=Object.fromEntries(Object.keys(names).map((k,i)=>[k,colors[i]]))
const dot=(p,k)=>el('i',p).style.setProperty('--c',color[k])
const map=L.map('map',{zoomControl:false,maxZoom:23,minZoom:16,zoomSnap:.25,attributionControl:false})
L.control.zoom({position:'bottomright'}).addTo(map)
L.control.scale({imperial:false,position:'bottomleft'}).addTo(map)
L.control.attribution({prefix:false}).addTo(map).addAttribution('国土地理院 Vector 加工・Geoshape・JARTIC・© OpenStreetMap contributors')
const layers={}, enabled={}
let selection=null, adding=null, area, source, patch
const past=[], future=[]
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
    const updated=buildArea(source,next)
    if(!updated.roads.length)throw Error('対象道路がありません')
    if(selection?.type==='item' && next.items[selection.id] && !updated.items.some(o=>o.id===selection.id)){
      note('道路範囲外、または草を配置できない位置です');render();return
    }
    past.push(patch);if(past.length>80)past.shift()
    future.length=0;patch=next;area=updated
    save();render()
  }catch(e){note(e.message);console.error(e)}
}
function change(fn){const p=structuredClone(patch);fn(p);commit(p)}
function historyStep(from,to){
  if(!from.length)return
  to.push(patch);patch=from.pop();area=buildArea(source,patch);save();render()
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
  const {legacyUnchanged,useLegacyArm,useLegacyPost,legacyDatum,...data}=o
  const edited={...data,...fields,updatedAt:new Date().toISOString()}
  selection={type:'item',id:o.id}
  change(p=>{p.items[o.id]=edited})
}
function add(kind,latlng,fields={}){
  const poles=area.items.filter(o=>o.kind==='pole')
  if(kind==='wire'&&poles.length<2)return note('電柱を2本以上追加してください')
  const o=make(kind,uuid(),{lon:latlng.lng,lat:latlng.lat,source:'手動',status:'未設定',
    ...(kind==='wire'?{from:poles[0].id,to:poles[1].id}:{}),...fields})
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
function fit(){map.fitBounds(area.boundary.map(ll),{padding:[45,85]})}
$('fit').onclick=fit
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
function patchRoad(id,fields){change(p=>p.roads[id]={...p.roads[id],...fields})}
function paint(){
  Object.values(layers).forEach(l=>l.clearLayers())
  L.polygon(area.boundary.map(ll),{color:color.border,dashArray:'7 5',weight:2,fillOpacity:.045,interactive:false}).addTo(layers.border)
  const m=map.getCenter(),ppm=1/m.distanceTo(map.containerPointToLatLng(map.latLngToContainerPoint(m).add([1,0])))
  for(const r of area.roads){
    const coords=r.points.map(ll)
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
  for(const n of area.nodes)marker('node',ll(geo(n.p)),'node',14).on('click',e=>adding?add(adding,e.latlng):select('node',n.id))
  const items=new Map(area.items.map(o=>[o.id,o]))
  for(const o of area.items){
    const active=selection?.id===o.id, k=o.kind
    if(k==='wire'){
      const line=[items.get(o.from),items.get(o.to)].map(coord)
      L.polyline(line,{color:active?'#f47c29':color.wire,weight:active?4:2,bubblingMouseEvents:false}).addTo(layers.wire).on('click',()=>select('item',o.id))
      continue
    }
    if(o.plate){
      const mode=/^[15]05/.test(o.plate)?'start':/^[15]07/.test(o.plate)?'end':null
      if(mode)L.circleMarker(coord(o),{radius:16,color:color[mode],weight:2,fill:false,interactive:false}).addTo(layers[mode])
    }
    const size=active||map.getZoom()>=19?23:14
    const icon=marker(k,coord(o),'pin'+(active?' chosen':''),size,size>16?({signal:'灯',pedestrian:'歩',pole:'柱',cover:'蓋',drain:'排',grass:'草',sign:o.speed||'標'})[k]:'',p=>storeItem(o,{lon:p.lng,lat:p.lat}))
    icon.getElement()?.style.setProperty('--c',color[k])
    icon.setZIndexOffset(active?2000:k==='grass'?-200:0)
    icon.on('click',e=>adding?add(adding,e.latlng):select('item',o.id))
    icon.bindTooltip(el('span',null,labels[k]+' ・ '+o.status))
  }
  if(selection?.type==='border')vertices(area.boundary,pts=>change(p=>p.boundary=pts),'border')
  if(selection?.type==='road'){
    const id=selection.id
    const points=area.roads.find(r=>r.id===id)?.points
    if(points)vertices(points,pts=>change(p=>{
      for(const r of area.roads){
        const updated=r.points.map(q=>{
          const j=points.findIndex(v=>String(v)===String(q))
          return j>=0?pts[j]:q
        })
        if(String(updated)!==String(r.points))p.roads[r.id]={...p.roads[r.id],points:updated}
      }
    }))
  }
}
function list(){
  const box=$('list');box.replaceChildren()
  const results=area.items.filter(o=>enabled[o.kind]&&[o.id,o.modelId,labels[o.kind],o.status].join(' ').includes($('search').value.trim()))
  $('count').textContent=results.length
  for(const o of results){
    const b=button(box,'',()=>{map.setView(coord(o),Math.max(map.getZoom(),19));select('item',o.id)},selection?.id===o.id?'active':'')
    dot(b,o.kind);el('span',b,labels[o.kind]+' '+(o.speed||o.modelId));el('small',b,o.status)
    b.title=o.id
  }
}
$('search').oninput=list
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
  location.href='./'+(picked()?'?focus='+encodeURIComponent(picked().id):'')
}
$('open3').onclick=open3

function inspect(){
  panel.replaceChildren()
  const info=text=>el('p',panel,text)
  const row=()=>el('div',panel,null,'row')
  const h=t=>el('h2',panel,t)
  const id=selection?.id
  if(selection?.type==='border'){
    h('地区境界の補正')
    info('白い頂点をドラッグして境界を調整します。取得済みの道路候補を再判定します。')
    button(panel,'原境界に戻す',()=>change(p=>delete p.boundary))
    return
  }
  const road=selection?.type==='road'&&area.roads.find(r=>r.id===id)
  if(road){
    h('道路断面');info(id)
    if(fixedApproaches.has(id)) info('既存道路の断面を優先します。地区側の補正は接続点と規制の照合に使います。')
    info('白い点をドラッグして中心線を移動。左右は座標列の進行方向を基準にします。')
    for(const [k,label] of [['width','車道幅 m'],['left','左歩道 m'],['right','右歩道 m']])field(label,road[k],n=>patchRoad(id,{[k]:n}),null,.01)
    button(panel,'元の断面・線形に戻す',()=>change(p=>delete p.roads[id]))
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
      info(arm.roadId)
      for(const o of area.items.filter(o=>o.junctionId===id&&o.roadId===arm.roadId))
        button(panel,labels[o.kind]+'　'+o.modelId,()=>select('item',o.id),'entry')
      const buttons=row()
      for(const k of ['signal','pedestrian'])button(buttons,'＋ '+labels[k],()=>add(k,map.getCenter(),approach(node,arm,k)))
    }
    return
  }
  const o=picked()
  if(!o){
    h('拓北7条2丁目')
    info('札幌市北区　/　01102160702')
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
        modelId:v,
        orientation:model?.orientation??o.orientation,
        ...(model?.manufacturer&&{manufacturer:model.manufacturer,designation:model.model??''}),
      })
    }
    storeItem(o,{[k]:v})
  }
  const edit=(k,label,choices,def='')=>field(label,o[k]??def,v=>set(k,v),choices)
  const signal=['signal','pedestrian'].includes(o.kind)
  h(labels[o.kind])
  const options=models.filter(m=>m.kind===o.kind)
  if(o.kind!=='wire'){
    const host=el('div',panel);host.id='preview'
    const thumbs=el('div',panel);thumbs.id='thumbs'
    preview(host,thumbs,o,signal?options:[],v=>set('modelId',v)).catch(e=>host.textContent=e.message)
  }
  edit('modelId','描画モデル',[
    ...(signal?[['','未設定']]:[]),
    ...options.map(m=>[m.id,m.name+(m.fallback?'（従来形状で表示）':''),m.disabled]),
  ])
  edit('status','確認状態',statuses)
  if(signal){
    const model=options.find(m=>m.id===o.modelId)
    if(model?.fallback)info('固有の3Dモデルが未登録のため、従来の灯器形状で表示します。選択したメーカー・型式は保存されます。')
    edit('manufacturer','メーカー（空欄は未設定）')
    edit('designation','調査型式（空欄は未設定）')
    edit('orientation','取付方向',[['vertical','縦型'],['horizontal','横型']])
    edit('arrow','矢印灯器',[['','なし'],['left','左'],['right','右'],['straight','直進'],['left straight','左・直進'],['straight right','直進・右']])
    edit('hood','フード',null,true);edit('post','支柱',null,true);edit('arm','アーム m',null,0)
    const arms=area.nodes.flatMap(n=>n.arms.map(a=>[n,a]))
    const current=arms.findIndex(([n,a])=>a.roadId===o.roadId&&n.id===o.junctionId)
    field('対象進入路',current,v=>{
      if(v==='-1')storeItem(o,{junctionId:null,roadId:null,approach:null})
      else{const [n,a]=arms[+v];storeItem(o,{junctionId:n.id,roadId:a.roadId,approach:a.bearing,rotation:(a.bearing+180)%360})}
    },[[-1,'未設定'],...arms.map(([n,a],i)=>[i,a.bearing.toFixed(1)+'° / '+a.roadId+' / '+n.id])])
    if(o.junctionId)button(panel,'交差点の灯器一覧',()=>select('node',o.junctionId))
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
    for(const [k,t] of [['from','始点柱'],['to','終点柱']])edit(k,t,area.items.filter(p=>p.kind==='pole'&&p.id!==o[k==='to'?'from':'to']).map(p=>p.id))
  }else{
    el('h3',panel,'配置・寸法')
    for(const [k,t] of [['lat','緯度'],['lon','経度'],['height','設置高 m'],['rotation','方位角 °'],['scale','寸法倍率']])edit(k,t)
    if(!signal)edit('roadId','道路',[['','未設定'],...area.roads.map(r=>r.id)])
  }
  const actions=row()
  button(actions,'3D で見る',open3)
  if(o.id.startsWith('legacy:')&&patch.items[o.id])
    button(actions,'従来配置に戻す',()=>change(p=>delete p.items[o.id]))
  button(actions,'複製',()=>storeItem({...o,id:uuid(),source:'手動複製',status:'未設定',lon:o.lon+.000012}))
  button(actions,'削除',()=>{selection=null;change(p=>{delete p.items[id];p.removed.push(id)})},'danger')
  info(o.id);info(o.source+' ・ '+o.updatedAt)
  if(o.conditions)info(JSON.stringify(o.conditions))
}
function render(){
  $('undo').disabled=!past.length;$('redo').disabled=!future.length
  map.getContainer().style.cursor=''
  hint(selection?.type==='item'?'ドラッグで移動 ・ 右側で詳細を変更':'道路・交差点・設備をクリックして編集')
  const scroll=$('right').scrollTop
  paint();list();inspect()
  $('right').scrollTop=selection?.id===$('right').dataset.id?scroll:0
  $('right').dataset.id=selection?.id??''
}
for(const ext of ['json','geojson'])$(ext).onclick=()=>{
  const obj=ext==='json'?patch:asGeoJSON(area,patch)
  const a=el('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}))
  a.download='takuhoku-7-2.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
$('import').onclick=()=>$('file').click()
$('file').onchange=async e=>{
  const file=e.target.files[0];if(!file)return
  try{commit(readPatch(JSON.parse(await file.text())))}catch(e){note(e.message)}
  e.target.value=''
}
$('reload').onclick=async()=>{source=await load();area=buildArea(source,patch);render();note('再生成済み')}
try{
  source=await load();patch=restore();area=buildArea(source,patch)
  fit();render();note('自動保存 有効')
  map.on('zoomend',paint)
}catch(e){console.error(e);note('読込失敗 '+e.message)}
