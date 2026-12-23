import { Color, InstancedBufferAttribute, InstancedMesh, Mesh, MeshBasicMaterial, MeshMatcapMaterial,
  MeshStandardMaterial, type Material, type Object3D } from 'three'
import type { FluidLayer } from '../playback/liquidTypes.ts'

export type ReplayStyle = {style:'original'|'white'|'studio'|'flat';opaque:boolean}
type Contents = ReadonlyMap<string,readonly FluidLayer[]>
const emptyTip = new Color(0xd8e3ee)
const sample = new Color(), mixed = new Color()

// Each batch uses the actual matched nozzle order, including partial racks.
// Never write to the rack geometry, shared materials or the timeline data.
function tipColors(mesh:InstancedMesh,contents?:Contents) {
  const names:string[]=mesh.userData.replayMouths
  let tint:InstancedBufferAttribute=mesh.userData.tipTint
  if(tint && mesh.userData.tintSource===contents)return tint
  if(!tint)mesh.userData.tipTint=tint=new InstancedBufferAttribute(new Float32Array(names.length*3),3)
  names.forEach((name,i)=>{
    let total=0
    mixed.setRGB(0,0,0)
    for(const layer of contents?.get(name)??[]){
      if(layer.kind!=='liquid' || layer.volume<=0)continue
      mixed.add(sample.set(layer.color).multiplyScalar(layer.volume))
      total+=layer.volume
    }
    const color=total?mixed.multiplyScalar(1/total):emptyTip
    tint.setXYZ(i,color.r,color.g,color.b)
  })
  mesh.userData.tintSource=contents
  tint.needsUpdate=true
  return tint
}

export function replayStyle() {
  const copies=new Map<Material,Material>()
  let key=''
  function clear(){
    for(const material of copies.values())material.dispose()
    copies.clear()
  }
  function paint(source:Material,look:ReplayStyle) {
    if(!(source instanceof MeshStandardMaterial) || source.userData.flexVisualLamp || source.wireframe)return source
    const clear=source.transparent || ('transmission' in source && Number(source.transmission)>0)
    if(!clear && look.style==='original')return source
    let result=copies.get(source)
    if(!result){
      // A directional key and rim in view space give untextured surfaces readable edges.
      const options={side:source.side,transparent:clear&&!look.opaque,depthWrite:!clear||look.opaque}
      result=look.style==='flat'?new MeshBasicMaterial(options):new MeshMatcapMaterial(options)
      if(result instanceof MeshMatcapMaterial && look.style!=='original'){
        result.onBeforeCompile=shader=>{
          shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
            float key = max(dot(normal, vec3(-0.48, 0.82, 0.31)), 0.0);
            float rim = 1.0 - abs(dot(normal, viewDir));
            outgoingLight = diffuseColor.rgb * (0.115 + 0.85 * key + 0.26 * rim * rim);
            #include <opaque_fragment>
          `)
        }
      }
      copies.set(source,result)
    }
    const mat=result as MeshBasicMaterial|MeshMatcapMaterial
    mat.color.copy(source.color)
    if(look.style==='studio')mat.color.set(0x98a4b2)
    if(look.style==='white')mat.color.set(0xffffff)
    mat.opacity=mat.transparent?Math.min(.38,source.opacity):1
    return mat
  }
  const tip=new MeshBasicMaterial({toneMapped:false})
  const changed:Mesh[]=[], originals:Mesh['material'][]=[], hidden:Mesh[]=[]
  const tinted:InstancedMesh[]=[], previous:InstancedMesh['instanceColor'][]=[]
  function render(root:Object3D,look:ReplayStyle,draw:()=>void){
    if(look.style==='original'&&!look.opaque)return draw()
    const next=look.style+look.opaque
    if(next!==key){clear();key=next}
    try {
      root.traverseVisible(node=>{
        if(!(node instanceof Mesh) || node.userData.screen || node.name==='STATUS_LIGHT_MESH')return
        if(look.opaque && (node.userData.pass || (node.name==='replay-tip-liquid' && !node.userData.alerts))){
          hidden.push(node)
          node.visible=false
          return
        }
        if(node.userData.replayLiquid)return
        const before=node.material
        let after:Mesh['material']
        if(look.opaque && node instanceof InstancedMesh && node.userData.replayMouths){
          tinted.push(node)
          previous.push(node.instanceColor)
          node.instanceColor=tipColors(node,node.parent?.userData.tipContents)
          after=tip
        } else after=Array.isArray(before)?before.map(m=>paint(m,look)):paint(before,look)
        if(after!==before){
          changed.push(node)
          originals.push(before)
          node.material=after
        }
      })
      draw()
    } finally {
      changed.forEach((mesh,i)=>mesh.material=originals[i])
      tinted.forEach((mesh,i)=>mesh.instanceColor=previous[i])
      for(const mesh of hidden)mesh.visible=true
      changed.length=originals.length=hidden.length=tinted.length=previous.length=0
    }
  }
  return {render,dispose(){clear();tip.dispose()}}
}
