const resources=new Map()
async function json(path){
  const url=new URL(path,import.meta.url)
  if(!resources.has(path))resources.set(path,(async()=>{
    if(url.protocol==='file:'&&typeof window==='undefined'){
      return JSON.parse(await (await import('node:fs/promises')).readFile(url,'utf8'))
    }
    const response=await fetch(url)
    if(!response.ok)throw Error('読込失敗 '+url)
    return response.json()
  })().catch(error=>{resources.delete(path);throw error}))
  return resources.get(path)
}
export const kinds={vertical:'縦型',horizontal:'横型',arrow:'矢印',pedestrian:'歩行者'}
export const readCatalog=()=>json('../../data/catalog.json')
export const getSpecs=()=>json('../../survey/measurements/models.json')
export const normalize=s=>String(s??'').normalize('NFKC').toLowerCase().replace(/[ ー−‐-]/g,'')
export function matches(r,{maker,kind,light,family,type,available,query}={}){
  return (!maker||r.maker===maker||r.originalMaker===maker)&&(!kind||r.kind===kind)&&(!light||r.light===light)&&(!family||r.family===family)&&(!type||r.type===type)&&(available===undefined||r.available===available)&&(!query||normalize([r.id,r.code,r.detailCode,r.product,r.maker,r.originalMaker,r.group,r.family,r.location,r.date,r.year,...r.flags,...r.optical].join('/')).includes(normalize(query)))
}
export async function listModels(filters={}){
  return (await readCatalog()).filter(r=>matches(r,filters))
}
export async function getModel(id){
  const rec=(await readCatalog()).find(r=>r.id===id)
  if(!rec)throw RangeError('未登録のID '+id)
  return rec
}

export async function opticalUnits(id){
  if(!(await getModel(id)).available)throw RangeError('光学資料未登録 '+id)
  return structuredClone(await json('../../data/optics/'+id+'.json'))
}
