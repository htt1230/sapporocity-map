// A release pack contains only geometry. Material objects stay in the host.
import {snapshot} from './generated/snapshot.js'
const path=new URL('../data/startup/',import.meta.url)
export async function signature({data,cache,regions},patch){
  if(!crypto.subtle)return null
  const payload=JSON.stringify([6,data,[...regions.keys()].map(id=>[id,cache.get(id)]),patch])
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload))
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
}
export async function encode(result){
  const parts=[]
  const text=JSON.stringify(result,(k,v)=>{
    if(!ArrayBuffer.isView(v))return v
    parts.push(v)
    return {bufferType:v.constructor.name,length:v.length}
  })
  const header=new TextEncoder().encode(text)
  const blob=new Blob([new Uint32Array([header.byteLength]),header,...parts])
  return new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()
}
export async function readPack(key,id){
  if(!key||snapshot.key!==key||!snapshot.parts.includes(id)||!globalThis.DecompressionStream)return
  const r=await fetch(new URL(key.slice(0,16)+'-'+id+'.bin',path))
  if(!r.ok)throw Error('Snapshot unavailable '+id)
  const body=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  const size=new DataView(body).getUint32(0,true)
  let pos=size+4
  const types={Float32Array,Uint32Array,Uint16Array,Uint8Array}
  const result=JSON.parse(new TextDecoder().decode(new Uint8Array(body,4,size)),(k,v)=>{
    if(!v?.bufferType)return v
    const type=types[v.bufferType]
    const start=pos
    pos+=v.length*type.BYTES_PER_ELEMENT
    return new type(body.slice(start,pos))
  })
  if(pos!==body.byteLength)throw Error('Snapshot length '+id)
  return result
}
