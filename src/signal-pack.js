const root = '../vendor/signal/src/runtime/'
let ready, catalog
export function runtime(){
  return ready ??= Promise.all([import(root+'index.js'),import(root+'sapporo.js')])
    .then(([api,adapter])=>({...api,...adapter}))
}
export function signalCatalog(){
  return catalog ??= runtime().then(async api=>{
    const rows=await api.listModels()
    const selectable=new Set((await api.facilityModels()).map(m=>m.id))
    if(rows.some(r=>!!r.available!==selectable.has(r.id)))throw Error('信号機カタログと生成対象が不一致です')
    return rows
  })
}
export const category=r=>({pedestrian:'歩行者用',arrow:'矢印灯器'}[r.kind] || '車両用')
export const orientation=r=>({vertical:'縦型',horizontal:'横型'}[r.kind] || '専用')
export const stage=r=>!r.available?'未制作':'試作・'+r.status
