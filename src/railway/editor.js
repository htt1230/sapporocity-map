import {geo,local} from '../geo.js'

const kinds={route:'鉄道中心線',track:'線路',mast:'架線柱・支持設備',crossing:'踏切',warning:'警報機',arm:'遮断機',railSignal:'鉄道信号機',platform:'ホーム',station:'駅舎',passage:'跨線橋',bridge:'立体交差'}
const status={surveyed:'確認済み',estimated:'推定配置',unknown:'未確認'}
const line=k=>['route','track','platform','bridge'].includes(k)
const ll=p=>geo(p).reverse()
const xz=p=>local([p.lng,p.lat])
const defaults={mast:[7.7,5.45,'portal'],station:[4,14,'north'],platform:[1.1,3.8],crossing:[0,10,'gated'],passage:[8.6],railSignal:[5.6],warning:[4.1],arm:[1,6]}

export function railwayEditor(map,change,part){
  const menu=document.createElement('details')
  menu.id='rail-menu'
  document.getElementById('layers').after(menu)
  const node=(root,tag,text)=>{
    const e=document.createElement(tag)
    if(text)e.textContent=text
    root.append(e)
    return e
  }
  const title=node(menu,'summary','鉄道')
  const preview=node(menu,'a','鉄道設備を3Dで見る ↗')
  preview.href='./railway.html'
  preview.target='_blank'
  preview.rel='noopener'
  const layers={},handles=L.layerGroup().addTo(map)
  let owner,parts
  for(const [k,label] of Object.entries(kinds)){
    const layer=layers[k]=L.layerGroup().addTo(map)
    const row=node(menu,'label'),input=node(row,'input')
    input.type='checkbox';input.checked=true
    input.onchange=()=>input.checked?layer.addTo(map):layer.remove()
    row.append(label)
  }
  const pick=node(menu,'select')
  for(const [k,label] of Object.entries(kinds))node(pick,'option',label).value=k
  const create=node(menu,'button','中心に追加')
  create.onclick=()=>{
    const k=pick.value,[height,width,type]=defaults[k]??[]
    const [x,z]=xz(map.getCenter())
    edit(owner,{kind:k,height,width,type,side:1,status:'unknown',points:line(k)?[[x-12,z],[x+12,z]]:[[x,z]]})
  }
  function edit(id,original){
    map.closePopup()
    const o=structuredClone(original)
    const panel=document.createElement('form')
    panel.id='rail-edit'
    node(panel,'strong',(o.name??kinds[o.kind])+' ・ '+status[o.status])
    node(panel,'div','頂点をドラッグして移動（単位 m）')
    const inputs={}
    for(const k of ['type','height','width','rotation','side']){
      if(k==='side'&&!['platform','arm','warning','railSignal'].includes(o.kind))continue
      if(k==='width'&&!['station','mast','platform','crossing','arm'].includes(o.kind))continue
      if(k==='rotation'&&line(o.kind))continue
      const label=node(panel,'label',({type:'種類',height:'高さ / 高さ補正',width:'幅 / 腕長',rotation:'回転 °',side:'側 ±1'})[k])
      const input=inputs[k]=node(label,'input')
      input.value=o[k]??''
      if(k!=='type'){
        input.type='number';input.step='any'
        if(k==='width')input.min='.1'
        if(o[k]!=null)input.required=true
      }
    }
    node(panel,'button','保存')
    const error=node(panel,'div')
    const commit=(key,row)=>{
      map.closePopup()
      change(p=>{
        const delta=part(p,id).railway??={}
        delta[key]=row
        // Keep a crossing assembly together on translation/rotation.
        for(const child of parts.find(d=>d.id===id).area.railway.features.filter(f=>f.parent===key)){
          if(!row){delta[child.id]=null;continue}
          const [x,z]=original.points[0],[a,b]=child.points[0]
          const angle=(row.rotation??0)-(original.rotation??0),t=-angle*Math.PI/180
          const point=[row.points[0][0]+(a-x)*Math.cos(t)-(b-z)*Math.sin(t),row.points[0][1]+(a-x)*Math.sin(t)+(b-z)*Math.cos(t)]
          delta[child.id]={...child,rotation:(child.rotation??0)+angle,points:[point],status:'estimated',manual:true}
        }
      })
    }
    panel.onsubmit=e=>{
      e.preventDefault()
      for(const [k,input] of Object.entries(inputs)){
        if(input.value==='')delete o[k]
        else o[k]=k==='type'?input.value:Number(input.value)
      }
      if((o.side!=null&&Math.abs(o.side)!==1)||o.points.some(([x,z],i)=>i&&Math.hypot(x-o.points[i-1][0],z-o.points[i-1][1])<.01)){
        error.textContent='側または頂点間隔を確認してください';return
      }
      o.id??='rail-'+crypto.randomUUID()
      o.status='estimated';o.manual=true
      commit(o.id,o)
    }
    if(o.id){
      const del=node(panel,'button','削除')
      del.type='button';del.onclick=()=>commit(o.id,null)
    }
    const popup=L.popup({maxWidth:270,closeOnClick:false}).setLatLng(ll(o.points[0])).setContent(panel).openOn(map)
    popup.on('remove',()=>handles.clearLayers())
    const outline=line(o.kind)?L.polyline(o.points.map(ll),{color:'#d74f1b',interactive:false}).addTo(handles):null
    o.points.forEach((p,i)=>{
      const marker=L.marker(ll(p),{draggable:true,icon:L.divIcon({className:'rail-node',iconSize:[13,13]})}).addTo(handles)
      marker.on('drag',()=>{o.points[i]=xz(marker.getLatLng());outline?.setLatLngs(o.points.map(ll))})
    })
    if(line(o.kind)){
      const add=node(panel,'button','頂点を追加')
      add.type='button'
      add.onclick=()=>{
        const [u,v]=o.points.slice(-2)
        o.points.push(v.map((x,i)=>x+(x-u[i])))
        edit(id,o)
      }
    }
  }
  return (world,scope)=>{
    for(const layer of Object.values(layers))layer.clearLayers()
    parts=world.parts.filter(p=>p.area.railway&&(!scope||p.id===scope))
    menu.hidden=!parts.length
    owner=parts[0]?.id
    create.disabled=parts.length!==1
    let count=0
    for(const {id,area} of parts)for(const o of area.railway.features){
      const layer=layers[o.kind]
      if(!layer)continue
      count++
      const options={color:o.status==='surveyed'?'#663399':o.status==='unknown'?'#c43737':'#bc711a',
        weight:o.kind==='route'?2:4,dashArray:o.kind==='route'?'6 5':null,radius:5,bubblingMouseEvents:false}
      const obj=line(o.kind)?L.polyline(o.points.map(ll),options):L.circleMarker(ll(o.points[0]),options)
      const label=document.createElement('span')
      label.textContent=(o.name??kinds[o.kind])+' ・ '+status[o.status]
      obj.addTo(layer).bindTooltip(label).on('click',()=>edit(id,o))
    }
    title.textContent='鉄道 ・ '+count+' 件'
    menu.dataset.count=count
  }
}
