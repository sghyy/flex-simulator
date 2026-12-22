import * as T from 'three'
import { seatFinish } from './machinedAlloy.ts'

/** One projection per Flex. R stores a bounded shadow weight, G the
 * uppermost caster in light space, B a soft contact footprint at deck Z=0.
 * Orthogonal asset data and replay history never retain a neighbour's shadow. */
export function createDeckLight() {
  const target = new T.WebGLRenderTarget(1024, 1024, {
    depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter,
  })
  const chamber = new T.Vector3()
  const uniforms = {
    emitterM: { value: chamber },
    casterM: { value: target.texture },
    hasProjection: { value: false },
  }
  const layer = new T.Scene(), camera = new T.Camera()
  const flat = new T.PlaneGeometry(1, 1)
  const common = {
    side: T.DoubleSide, depthTest: false, depthWrite: false, transparent: true, forceSinglePass: true,
    blending: T.CustomBlending, blendEquation: T.MaxEquation,
    blendSrc: T.OneFactor, blendDst: T.OneFactor,
  } as const
  const contact = new T.ShaderMaterial({
    ...common,
    vertexShader: /* glsl */ `
      varying vec2 relative, halfSize;
      varying float fade;
      void main(){
        vec3 mid=modelMatrix[3].xyz;
        halfSize=vec2(modelMatrix[0].x,modelMatrix[1].y)*.5;
        relative=position.xy*(2.*halfSize+.040);
        fade=exp(-abs(mid.y)*312.5);
        vec2 uv=(vec2(mid.x,-mid.z)+relative+.03)/.57;
        gl_Position=vec4(uv*2.-1.,0.,1.);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 relative, halfSize;
      varying float fade;
      void main(){
        vec2 edge=(abs(relative)-halfSize)*1000.+2.;
        float d=max(0.,length(max(edge,0.))-2.);
        float shade=(.40*exp(-d*.60)+.19*exp(-d*.159))*fade;
        gl_FragColor=vec4(0.,0.,shade,1.);
      }`,
  })
  const inks = new Map<number,T.ShaderMaterial>()
  function ink(weight:number) {
    const saved = inks.get(weight)
    if (saved) return saved
    const paint = new T.ShaderMaterial({
      ...common,
      uniforms: { chamber: uniforms.emitterM, weight: {value:weight} },
      vertexShader: /* glsl */ `
        uniform vec3 chamber;
        varying float height;
        void main(){
          vec3 w=(modelMatrix*vec4(position,1.)).xyz;
          height=max(0.,w.y)/.12;
          vec2 q=chamber.xz+(w.xz-chamber.xz)*chamber.y/max(.01,chamber.y-w.y);
          vec2 uv=(vec2(q.x,-q.y)+.03)/.57;
          gl_Position=vec4(uv*2.-1.,0.,1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform float weight;
        varying float height;
        void main(){gl_FragColor=vec4(weight,height,0.,1.);}`,
    })
    inks.set(weight,paint)
    return paint
  }

  // The thermal block shares the deck light-space pass. Compare height
  // before shading a cavity so an empty or lifted seat has no baked plate.
  const patched=new WeakSet<T.Material>()
  function bind(root:T.Object3D) {
    root.traverse(obj=>{
      if(!(obj instanceof T.Mesh))return
      const paint=obj.material
      if(!(paint instanceof T.MeshStandardMaterial) || patched.has(paint))return
      const block=!!seatFinish(paint.name)
      if(!block && (!/STANDARD_(CHASSIS|CENTER_INSERT)_MESH/.test(obj.parent?.name??'') ||
        !['MAT_FLEX_PAINT_SILVER','MAT_FLEX_BRUSHED_METAL_INSERT'].includes(paint.name)))return
      patched.add(paint)
      const compile=paint.onBeforeCompile, key=paint.customProgramCacheKey()
      paint.customProgramCacheKey=()=>key+(block?'/thermal-cover':'/mould-contact')
      paint.onBeforeCompile=function(shader,r){
        compile.call(this,shader,r)
        Object.assign(shader.uniforms,uniforms)
        shader.vertexShader='varying vec3 deckPoint;\n'+shader.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\ndeckPoint=(modelMatrix*vec4(transformed,1.)).xyz;')
        const exposure = block ? /* glsl */ `
          if(hasProjection){
            vec2 q=emitterM.xz+(deckPoint.xz-emitterM.xz)*emitterM.y/max(.01,emitterM.y-deckPoint.y);
            vec2 uv=(vec2(q.x,-q.y)+.03)/.57;
            vec2 cover=textureLod(casterM,uv,1.5).rg;
            float above=smoothstep(.0002,.003,cover.g*.12-deckPoint.y);
            outgoingLight*=1.-.32*above*cover.r;
          }` : /* glsl */ `
          if(hasProjection && abs(deckPoint.y)<.002){
            vec2 uv=(vec2(deckPoint.x,-deckPoint.z)+.03)/.57;
            vec2 cover=vec2(textureLod(casterM,uv,2.4).r,textureLod(casterM,uv,3.85).r);
            float seat=textureLod(casterM,uv,.6).b;
            outgoingLight*=(1.-seat)*(1.-.44*mix(cover.x,cover.y,.45));
          }`
        shader.fragmentShader='varying vec3 deckPoint; uniform bool hasProjection; uniform sampler2D casterM; uniform vec3 emitterM;\n'+
          shader.fragmentShader.replace('#include <opaque_fragment>', exposure+'\n#include <opaque_fragment>')
      }
      paint.needsUpdate=true
    })
  }

  // Use copies of transforms only. In particular, never reparent animated
  // meshes or hold on to discarded replay labware in a persistent scene.
  const proxies:T.Mesh[]=[]
  const box=new T.Box3(),piece=new T.Box3(),mid=new T.Vector3(),size=new T.Vector3()
  const source=new T.Vector3()
  let dirty=false, count=0
  function add(geometry:T.BufferGeometry,material:T.Material,world:T.Matrix4){
    let mesh=proxies[count++]
    if(!mesh){
      mesh=new T.Mesh(geometry,material)
      mesh.matrixAutoUpdate=false
      mesh.frustumCulled=false
      layer.add(mesh)
      proxies.push(mesh)
      dirty=true
    }
    if(mesh.geometry!==geometry||mesh.material!==material||!mesh.matrix.equals(world)){
      mesh.geometry=geometry
      mesh.material=material
      mesh.matrix.copy(world)
      mesh.matrixWorldNeedsUpdate=true
      dirty=true
    }
  }
  const transform=new T.Matrix4()
  function collect(group:T.Object3D) {
    group.updateWorldMatrix(true,true)
    const p=group.matrixWorld.elements
    if(p[12]<-.16||p[12]>.60||p[14]>.16||p[14]<-.64||p[13]>.42)return
    box.makeEmpty()
    group.traverseVisible(o=>{
      if(!(o instanceof T.Mesh)||o instanceof T.InstancedMesh||o.userData.replayLiquid)return
      for(let owner=o.parent; owner && owner!==group; owner=owner.parent) {
        if(owner.userData.mouldCaster)return
      }
      const mat=o.material
      if(!mat.visible||mat.wireframe||mat.opacity<=.01)return
      const g=o.geometry
      if(!g.boundingBox)g.computeBoundingBox()
      piece.copy(g.boundingBox!).applyMatrix4(o.matrixWorld)
      box.union(piece)
      if(piece.max.y<0||piece.min.y>.38)return
      const weight=o.userData.mouldWeight??.74
      // Auxiliary inspection is a view toggle. Keep the physical footprint.
      add(g,ink(weight),o.matrixWorld)
    })
    if(box.isEmpty()||Math.abs(box.min.y)>.022)return
    box.getSize(size)
    box.getCenter(mid)
    if(size.x<.018||size.z<.018)return
    transform.makeScale(size.x,size.z,1).setPosition(mid.x,box.min.y,mid.z)
    add(flat,contact,transform)
  }
  function update(scene:T.Scene,renderer:T.WebGLRenderer){
    count=0
    source.set(.002,.525,-.074)
    scene.traverseVisible(o=>{
      if(o.userData.mouldCaster)collect(o)
      if(o instanceof T.SpotLight&&Math.abs(o.angle-.78)<.001)o.getWorldPosition(source)
    })
    if(!source.equals(chamber)){
      chamber.copy(source)
      dirty=true
    }
    while(proxies.length>count){
      layer.remove(proxies.pop()!)
      dirty=true
    }
    uniforms.hasProjection.value=count>0
    if(!dirty||!count)return
    const previous=renderer.getRenderTarget(),alpha=renderer.getClearAlpha()
    const background=renderer.getClearColor(new T.Color())
    const shadows=renderer.shadowMap.enabled
    try {
      renderer.shadowMap.enabled=false
      renderer.setRenderTarget(target)
      renderer.setClearColor(0,0)
      renderer.clear()
      renderer.render(layer,camera)
      dirty=false
    } finally {
      renderer.setRenderTarget(previous)
      renderer.setClearColor(background,alpha)
      renderer.shadowMap.enabled=shadows
    }
  }
  return {bind,update,uniforms}
}
export type DeckLight = Pick<ReturnType<typeof createDeckLight>, 'uniforms'>
