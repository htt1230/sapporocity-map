import * as T from '../three.module.min.js'
import {massMaterial} from './generators/expansion.js'
import {indexMeadowPicking,meadowMaterial} from './generators/meadow.js'

// Plain typed arrays for worker transfer. Never serialize live materials, functions or textures.
export function pack(root,mats){
  const materials=new Map(Object.entries(mats).map(([k,v])=>[v,k]))
  materials.set(massMaterial,'mass')
  materials.set(meadowMaterial(mats.grass),'meadow')
  function visit(o){
    const {name,castShadow,receiveShadow,visible,renderOrder}=o
    const {terrain,...userData}=o.userData
    const out={name,userData,castShadow,receiveShadow,visible,renderOrder,
      p:o.position.toArray(),q:o.quaternion.toArray(),s:o.scale.toArray(),children:o.children.map(visit)}
    if(o.geometry){
      if(o.isInstancedMesh||!materials.has(o.material))throw Error('Unsupported mesh '+name+' '+o.material.type)
      const {index,attributes}=o.geometry
      out.mat=materials.get(o.material)
      out.attributes=Object.fromEntries(Object.entries(attributes).map(([k,a])=>[k,[a.array,a.itemSize,a.normalized]]))
      out.index=index?.array
      if(o.geometry.groups.length)out.groups=o.geometry.groups
      if(o.meadowSpans)out.spans=[...o.meadowSpans]
    }
    return out
  }
  return visit(root)
}
export function unpack(tree,mats){
  const palette={...mats,mass:massMaterial,meadow:meadowMaterial(mats.grass)}
  function visit({p,q,s,mat,index,attributes,spans,groups,children,...props}){
    let o
    if(mat){
      const g=new T.BufferGeometry()
      for(const [k,v] of Object.entries(attributes))g.setAttribute(k,new T.BufferAttribute(...v))
      if(groups)g.groups=groups
      if(index)g.setIndex(new T.BufferAttribute(index,1))
      if(!palette[mat])throw Error('Unknown surface '+mat)
      o=new T.Mesh(g,palette[mat])
      if(spans)indexMeadowPicking(o,new Map(spans))
      if(props.name==='grass')o.raycast=()=>{}
    }else o=new T.Group()
    Object.assign(o,props)
    o.position.fromArray(p);o.quaternion.fromArray(q);o.scale.fromArray(s)
    for(const c of children)o.add(visit(c))
    return o
  }
  return visit(tree)
}
export function buffers(tree,set=new Set()){
  if(tree.index)set.add(tree.index.buffer)
  for(const [array] of Object.values(tree.attributes??{}))set.add(array.buffer)
  for(const c of tree.children)buffers(c,set)
  return set
}
