// Write static glTF 2.0. Expand the map's instanced trim into a portable
// triangle stream, with vertex colours and embedded procedural PBR maps.
import {deflateSync,crc32} from 'node:zlib'
import * as T from '../../three.module.min.js'

function png({data,width,height}){
  function chunk(type,body){
    const b=Buffer.alloc(body.length+12)
    b.writeUInt32BE(body.length)
    b.write(type,4)
    b.set(body,8)
    b.writeUInt32BE(crc32(b.subarray(4,-4)),body.length+8)
    return b
  }
  const head=Buffer.alloc(13),stride=width*4
  head.writeUInt32BE(width)
  head.writeUInt32BE(height,4)
  head.set([8,6],8)
  const raw=Buffer.alloc((stride+1)*height)
  for(let i=0;i<height;i++)raw.set(data.subarray(i*stride,(i+1)*stride),i*(stride+1)+1)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
}

export function pack(group,record){
  const doc={asset:{version:'2.0',generator:'sapporocity-map'},scene:0,scenes:[{nodes:[0]}],
    nodes:[{name:record.label,mesh:0,extras:{plateauId:record.profile.id,gsiId:record.gsi?.fid,status:record.status}}],
    meshes:[{primitives:[]}],materials:[],bufferViews:[],accessors:[],buffers:[{}]}
  const chunks=[],textures=new Map()
  let length=0
  function add(buffer){
    const i=doc.bufferViews.push({buffer:0,byteOffset:length,byteLength:buffer.length})-1
    const pad=(4-buffer.length%4)%4
    chunks.push(buffer,Buffer.alloc(pad))
    length+=buffer.length+pad
    return i
  }
  function texture(tex,rough=false){
    if(!tex?.image?.data)return
    if(textures.has(tex))return textures.get(tex)
    const img={...tex.image,data:tex.image.data.slice()}
    if(rough)for(let i=2;i<img.data.length;i+=4)img.data[i]=255
    doc.images??=[]
    doc.textures??=[]
    const source=doc.images.push({bufferView:add(png(img)),mimeType:'image/png'})-1
    const info={index:doc.textures.push({source})-1}
    textures.set(tex,info)
    return info
  }
  function attribute(arr,size,bounds){
    const bufferView=add(Buffer.from(new Float32Array(arr).buffer))
    const acc={bufferView,type:'VEC'+size,componentType:5126,count:arr.length/size}
    if(bounds)Object.assign(acc,{min:bounds.min.toArray(),max:bounds.max.toArray()})
    return doc.accessors.push(acc)-1
  }
  group.traverse(o=>{
    if(!o.isMesh||o.name==='ground-occlusion')return
    const {index,attributes:a}=o.geometry,m=o.material
    const position=[],normal=[],color=[],uv=[],bounds=new T.Box3()
    const matrix=new T.Matrix4(),nm=new T.Matrix3(),v=new T.Vector3(),tint=new T.Color(),c=new T.Color()
    for(let i=0;i<(o.isInstancedMesh?o.count:1);i++){
      if(o.isInstancedMesh){o.getMatrixAt(i,matrix);matrix.premultiply(o.matrixWorld)}
      else matrix.copy(o.matrixWorld)
      nm.getNormalMatrix(matrix)
      if(o.instanceColor)o.getColorAt(i,tint)
      for(let j=0;j<(index?.count??a.position.count);j++){
        const k=index?index.getX(j):j
        v.fromBufferAttribute(a.position,k).applyMatrix4(matrix)
        v.set(Math.fround(v.x),Math.fround(v.y),Math.fround(v.z))
        bounds.expandByPoint(v)
        position.push(v.x,v.y,v.z)
        v.fromBufferAttribute(a.normal,k).applyMatrix3(nm).normalize()
        if(v.lengthSq()<.5)v.set(0,1,0)
        normal.push(v.x,v.y,v.z)
        c.copy(tint)
        if(m.vertexColors&&a.color)c.multiply(new T.Color().fromBufferAttribute(a.color,k))
        color.push(...c.toArray().map(t=>Math.max(0,Math.min(t,1))))
        if(a.uv)uv.push(a.uv.getX(k),a.uv.getY(k))
      }
    }
    if(!position.length)return
    const attributes={POSITION:attribute(position,3,bounds),NORMAL:attribute(normal,3),COLOR_0:attribute(color,3)}
    if(uv.length)attributes.TEXCOORD_0=attribute(uv,2)
    const pbr={baseColorFactor:[...m.color.toArray(),1],metallicFactor:m.metalness??0,roughnessFactor:m.roughness??1}
    const material={name:o.name,pbrMetallicRoughness:pbr,doubleSided:m.side===T.DoubleSide}
    if(m.transparent && m.opacity<1){
      material.alphaMode='BLEND'
      pbr.baseColorFactor[3]=m.opacity
    }
    if(m.alphaTest>0)Object.assign(material,{alphaMode:'MASK',alphaCutoff:m.alphaTest})
    if(uv.length){
      pbr.baseColorTexture=texture(m.map)
      pbr.metallicRoughnessTexture=texture(m.roughnessMap,true)
      if(m.normalMap)material.normalTexture={...texture(m.normalMap),scale:m.normalScale.x}
    }
    doc.meshes[0].primitives.push({attributes,material:doc.materials.push(material)-1})
  })
  doc.buffers[0].byteLength=length
  const json=Buffer.from(JSON.stringify(doc))
  const size=(json.length+3)&~3
  const header=Buffer.alloc(28+size,32)
  header.write('glTF')
  header.writeUInt32LE(2,4)
  header.writeUInt32LE(header.length+length,8)
  header.writeUInt32LE(size,12)
  header.write('JSON',16)
  header.set(json,20)
  header.writeUInt32LE(length,20+size)
  header.write('BIN\0',24+size)
  return Buffer.concat([header,...chunks])
}
