import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Mesh, MeshBasicMaterial, Sphere } from 'three'
import type { Ring } from './walls.ts'

// A single dynamic draw per plate or attached set of tips. All heights here
// are absolute in the parent's local millimetre frame; vertices are metres.
const contours = new Map<number,readonly [number,number][]>()
function contour(count:number){
  let points=contours.get(count)
  if(!points){
    points=Array.from({length:count},(_,i)=>{
      if(count===4)return [i===0||i===3?1:-1,i<2?1:-1] as [number,number]
      const a=2*Math.PI*i/count
      return [Math.cos(a),Math.sin(a)] as [number,number]
    })
    contours.set(count,points)
  }
  return points
}

function buffers(size:number){
  const g=new BufferGeometry()
  const attribute=(width:number)=>new BufferAttribute(new Float32Array(size*width),width).setUsage(DynamicDrawUsage)
  g.setAttribute('position',attribute(3))
  g.setAttribute('color',attribute(4))
  g.setIndex(new BufferAttribute(new Uint32Array(size*6),1).setUsage(DynamicDrawUsage))
  g.boundingSphere=new Sphere()
  return g
}

// The fourth color component carries an estimate flag, never opacity.
// Read it before applying the normal material opacity used for handoff fades.
function solidFill() {
  const material=new MeshBasicMaterial({vertexColors:true,toneMapped:false,fog:false})
  material.customProgramCacheKey=()=>'flex-liquid-solid-1'
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying float vLiquidBand;\n'+shader.vertexShader.replace('#include <color_vertex>', /* glsl */ `
      #include <color_vertex>
      vLiquidBand = color.a > .5 ? dot(position, vec3(235.,320.,-235.)) : 0.;
      vColor.a = 1.0;
    `)
    // A soft hatch stays on the vessel as it moves. Fade below pixel scale
    // rather than aliasing at a distance. Known volumes have zero phase.
    shader.fragmentShader='varying float vLiquidBand;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      float footprint = fwidth(vLiquidBand);
      float band = abs(fract(vLiquidBand) - .5);
      float mask = (1. - smoothstep(.05, .19 + min(footprint, .25), band))
                 * (1. - smoothstep(.2, .55, footprint));
      float lightness = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
      vec3 accent = lightness > .38 ? vec3(.04) : vec3(.77);
      diffuseColor.rgb = mix(diffuseColor.rgb, accent, .30 * mask);
    `)
  }
  return material
}

export function createLiquidBatch(name:string) {
  let capacity=256
  const material=solidFill()
  const mesh=new Mesh(buffers(capacity),material)
  mesh.name=name
  mesh.userData.replayLiquid=true
  mesh.layers.set(1)
  mesh.renderOrder=-1
  mesh.visible=false
  mesh.frustumCulled=false
  const color=new Color()
  let vertex=0,tri=0
  function reserve(count:number){
    if(vertex+count<=capacity)return
    do capacity*=2
    while(vertex+count>capacity)
    const old=mesh.geometry, next=buffers(capacity)
    for(const key of Object.keys(old.attributes))
      next.attributes[key].array.set(old.attributes[key].array)
    next.index!.array.set(old.index!.array)
    old.dispose()
    mesh.geometry=next
  }
  function reset(){vertex=tri=0}
  function finish(){
    const g=mesh.geometry
    mesh.visible=tri>0
    g.setDrawRange(0,tri)
    if(!tri)return
    for(const key of Object.keys(g.attributes)){
      const a=g.attributes[key] as BufferAttribute
      a.clearUpdateRanges()
      a.addUpdateRange(0,vertex*a.itemSize)
      a.needsUpdate=true
    }
    g.index!.clearUpdateRanges()
    g.index!.addUpdateRange(0,tri)
    g.index!.needsUpdate=true
  }
  function paint(x:number,y:number,rings:readonly Ring[],sides:number,lo:number,hi:number,hex:string,originZ=0,estimated=false){
    if(!(hi>lo) || !Number.isFinite(hi))return
    // Rings run from bottom to rim. Draw only the slice intercepted by the
    // fluid layer, retaining flat shoulders and the actual cross-section.
    color.set(hex)
    const points=contour(sides)
    const n=points.length
    reserve((rings.length*2+2)*n)
    const {position,color:tint}=mesh.geometry.attributes
    const indices=mesh.geometry.index!.array
    function ring(w:number,d:number,h:number){
      const start=vertex
      for(const [u,v] of points){
        position.setXYZ(vertex,(x+u*w/2)*.001,(originZ+h)*.001,-(y+v*d/2)*.001)
        tint.setXYZW(vertex++,color.r,color.g,color.b,estimated?1:0)
      }
      return start
    }
    function disk(w:number,d:number,h:number,up:boolean){
      if(!w || !d)return
      const start=ring(w,d,h)
      for(let i=2;i<n;i++){
        indices[tri++]=start
        indices[tri++]=start+(up?i-1:i)
        indices[tri++]=start+(up?i:i-1)
      }
    }
    let first=true
    for(let i=1;i<rings.length;i++){
      const [w,d,z]=rings[i-1], [W,D,Z]=rings[i]
      if(z>=hi || Z<=lo)continue
      const bottom=Math.max(lo,z),top=Math.min(hi,Z)
      const a=z===Z?0:(bottom-z)/(Z-z)
      const b=z===Z?1:(top-z)/(Z-z)
      const w0=w+(W-w)*a, d0=d+(D-d)*a
      const w1=w+(W-w)*b, d1=d+(D-d)*b
      if(first){disk(w0,d0,bottom,false);first=false}
      const p=ring(w0,d0,bottom)
      const q=ring(w1,d1,top)
      for(let j=0;j<n;j++){
        const next=(j+1)%n
        indices[tri++]=p+j
        indices[tri++]=p+next
        indices[tri++]=q+next
        indices[tri++]=p+j
        indices[tri++]=q+next
        indices[tri++]=q+j
      }
      if(top===hi)disk(w1,d1,top,true)
    }
  }
  function dispose(){
    mesh.removeFromParent()
    mesh.geometry.dispose()
    material.dispose()
  }
  return {mesh,paint,reset,finish,dispose}
}
