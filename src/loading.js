const labels={
  boot:'システム初期化',zones:'地区・FGD・PLATEAU',roads:'車道・歩道・縁石',paint:'路面標示',
  homes:'建築物・詳細住宅',equipment:'電柱・電線・信号機',rail:'鉄道設備',drains:'排水設備・マンホール',
  green:'草地・雑草',texture:'テクスチャ・材質',shader:'シェーダー',frame:'最終描画'
}
const get=id=>document.getElementById('loading-'+id)
const entries=Object.entries(labels), stages={},nodes={}
const log={date:new Date().toISOString(),stages,events:[],longTasks:[],bytes:0,background:[]}
const now=()=>Math.round(performance.now())
let current,closed=false
for(const [key,label] of entries){
  const row=document.createElement('div')
  row.append(label,document.createElement('span'))
  get('tasks').append(row)
  nodes[key]=row
  stages[key]={state:'待機中'}
  row.lastChild.textContent='待機中'
}
const observers=[]
function watch(type,handler){
  if(!globalThis.PerformanceObserver?.supportedEntryTypes.includes(type))return
  const observer=new PerformanceObserver(l=>l.getEntries().forEach(handler))
  observer.observe({type,buffered:true})
  observers.push([observer,handler])
}
watch('resource',r=>{log.bytes+=r.transferSize||r.encodedBodySize})
watch('longtask',r=>log.longTasks.push([Math.round(r.startTime),Math.round(r.duration)]))
function tick(){
  const t=now(),s=stages[current]
  const info=[(log.bytes/1048576).toFixed(1)+' MB']
  if(s?.n>0&&t>s.start&&s.total>s.n){
    const speed=s.n*1000/(t-s.start)
    info.push(speed.toFixed(1)+' 件/秒','工程残り約 '+Math.ceil((s.total-s.n)/speed)+' 秒')
  }else info.push('工程残り時間 未確定')
  get('elapsed').textContent=(t/1000).toFixed(1)+' 秒'
  get('note').textContent=info.join('　')
  if(t>30000)get('retry').hidden=false
}
function set(key,state,label,n,total){
  if(closed)return
  const s=stages[key],row=nodes[key]
  s.start??=now()
  Object.assign(s,{state,label,n,total})
  if(state!=='処理中')s.ms=now()-s.start
  row.dataset.state=state
  row.lastChild.textContent=state
  const done=Object.values(stages).filter(x=>['完了','スキップ'].includes(x.state)).length
  get('percent').textContent=done+' / '+entries.length+' 工程'
  get('progress').max=entries.length
  get('progress').value=done
  log.events.push({at:now(),key,state,label,n,total})
  if(state==='処理中'){
    current=key
    get('stage').textContent=(label||labels[key])+(total?'　'+n+' / '+total:'')
    const part=get('part')
    if(total){part.max=total;part.value=n}
    else part.removeAttribute('value')
    tick()
  }
}
export const done=(key,skip=false)=>set(key,skip?'スキップ':'完了')
export function progress(key,label,n,total){
  if(key==='paint'&&stages.roads.state==='処理中')done('roads')
  set(key,'処理中',label,n,total)
}
const timer=setInterval(tick,200)
function save(){
  try{localStorage.setItem('sapporo.startup.v1',JSON.stringify(log))}catch{}
}
export function background(label,start){
  log.background.push({label,start,ms:now()-start})
  if(log.background.length>100)log.background.shift()
  save()
}
export function finish(error){
  if(closed)return
  if(error){set(current,'失敗');log.error=String(error)}
  else done('frame')
  for(const [o,f] of observers){o.takeRecords().forEach(f);o.disconnect()}
  closed=true
  log.elapsed=now()
  clearInterval(timer)
  save()
}
progress('boot')
