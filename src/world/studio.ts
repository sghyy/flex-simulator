import { gallery, podiumMark } from './gallery'
import { laboratory } from './laboratory'
import { coating } from './coating'
import { benchOrigin, worktopGeometry, furniture } from './worktop'
import { receptacle } from './receptacle'
import { makeBenchPlan } from './benchPlan'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
import * as T from 'three'
import { hdr, texture } from './assets'

export type Environment = 'show' | 'lab'
type StudioQuality = { shadow: number; reflection: boolean; exposure: number }
type Triplet = [number, number, number]
type Preset = {
  exposure: number
  ambient: number
  background: number
  lightmap: number
  top: number
  roughness: number
  key: Triplet
  power: number
  rim: Triplet
  edge: number
  interior: number
  blur: number
}
const settings: Record<Environment, Preset> = {
  show: {
    exposure: 1.13,
    ambient: 0.405,
    background: 0.54,
    lightmap: 1,
    top: 0x383b41,
    roughness: 0.355,
    key: [-1.37, 2.55, 1.55],
    power: 10.1,
    rim: [1.34, 2.38, -1.17],
    edge: 16.1,
    interior: 34,
    blur: 1.45,
  },
  lab: {
    exposure: 1.12,
    ambient: 0.83,
    background: 0.84,
    lightmap: 1.04,
    top: 0x9ea4a3,
    roughness: 0.41,
    key: [-3.6, 1.76, 0.05],
    power: 14.8,
    rim: [1.25, 2.12, -1.15],
    edge: 4.4,
    interior: 35,
    blur: 0,
  },
}
RectAreaLightUniformsLib.init()
// Images are captured from a stationary probe. Intersect the view ray with
// the room around it so nearby counters and the floor move with the orbit.
function backdrop(map: T.Texture, show: boolean, p: Preset) {
  const mat = new T.ShaderMaterial({
    defines: show ? { CIRCULAR_WALL: 1 } : {},
    uniforms: {
      panorama: { value: map },
      radiance: { value: p.background },
      blur: { value: p.blur },
      room: { value: show ? new T.Vector3(5.67, 3.7, 5.67) : new T.Vector3(3.58, 1.75, 3.22) },
      eyeHeight: { value: show ? 1.385 : 1.3 },
    },
    side: T.BackSide,
    depthWrite: false,
    depthTest: true,
    vertexShader: `
      varying vec3 world;
      void main(){
        world=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
        gl_Position.z=gl_Position.w;
      }
    `,
    fragmentShader: `
      varying vec3 world;
      uniform sampler2D panorama;
      uniform vec3 room;
      uniform float eyeHeight;
      uniform float radiance;
      uniform float blur;
      void main(){
        vec3 dir=normalize(world-cameraPosition);
        vec3 eye=cameraPosition-vec3(.232,.247,-.254);
        vec3 nearCorner=vec3(-room.x,-eyeHeight,-room.z);
        vec3 pos=clamp(eye,nearCorner+.18,room-.18);
        vec3 plane=mix(nearCorner,room,step(vec3(0.),dir));
        vec3 farHit=(plane-pos)/dir;
        #ifdef CIRCULAR_WALL
          // The gallery is a round cyclorama. Solve the exit through its
          // curved wall before clipping the ray at the ceiling or floor.
          float a=max(dot(dir.xz,dir.xz),1e-7);
          float b=dot(pos.xz,dir.xz);
          float c=dot(pos.xz,pos.xz)-room.x*room.x;
          float d=min((-b+sqrt(max(0.,b*b-a*c)))/a,farHit.y);
        #else
          float d=min(min(farHit.x,farHit.z),farHit.y);
        #endif
        vec3 sampleDir=normalize(pos+dir*d);
        vec2 uv=vec2(atan(sampleDir.x,-sampleDir.z)*.159154943 + .5,
                     asin(clamp(sampleDir.y,-1.,1.))*.318309886+.5);
        float mip=blur;
        #ifdef CIRCULAR_WALL
          // Retain the wall reveals while softening the thin floor cove.
          mip+=1.6*(1.-smoothstep(-.17,.01,sampleDir.y));
        #endif
        vec3 col=textureLod(panorama,uv,mip).rgb;
        gl_FragColor=vec4(col*radiance,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const sky = new T.Mesh(new T.BoxGeometry(16, 16, 16), mat)
  sky.renderOrder = 50
  sky.name = 'Room projection'
  sky.frustumCulled = false
  return sky
}

// A Cycles irradiance pass on a white diffuse receiver contains all static
// direct and bounced diffuse lighting. Preserve real-time view-dependent specular.
function workSurface(bake: T.Texture, grain: T.Texture, show: boolean, p: Preset) {
  const w = show ? 1.68 : 3.6,
    h = show ? 1.68 : 1.44
  const mat = new T.MeshStandardMaterial({
    color: p.top,
    metalness: show ? 0.21 : 0.04,
    roughness: p.roughness,
    envMapIntensity: show ? 0.55 : 0.72,
  })
  if (!show) mat.defines = { ...mat.defines, LAB_QUARTZ: 1 }
  mat.onBeforeCompile = (program) => {
    program.uniforms.irrMap = { value: bake }
    program.uniforms.grade = { value: p.lightmap }
    program.uniforms.spacing = { value: new T.Vector2(w, h) }
    program.uniforms.grainMap = { value: grain }
    program.vertexShader =
      'varying vec3 surfaceP;\n' +
      program.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      surfaceP=position;
    `,
      )
    program.fragmentShader =
      `
      varying vec3 surfaceP;
      uniform sampler2D irrMap;
      uniform sampler2D grainMap;
      uniform vec2 spacing;
      uniform float grade;
    ` +
      program.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          `
      #include <roughnessmap_fragment>
      vec4 texel=texture2D(grainMap,surfaceP.xz * 12.);
      roughnessFactor=clamp(roughnessFactor+(texel.b-.5)*.11,.12,1.);
    `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      vec2 coords=vec2(surfaceP.x,-surfaceP.z)/spacing+.5;
      vec3 response=texture2D(irrMap,coords).rgb;
      #ifdef LAB_QUARTZ
        // Fine stone aggregate shares the mip-filtered finish sampler.
        // The broader component breaks the tiled pattern in the polish.
        vec3 stone = texture2D(grainMap, surfaceP.xz * mat2(2.,-1.,1.,2.)).rgb - .5;
        float speckle = dot(stone, vec3(.12,.105,.095));
        response *= 1. + speckle;
        // Keep the directional component of the window's soft spill
        // near the exposed end of the island, out of the machine shadow.
        float west = 1. - smoothstep(-1.79,-.65,surfaceP.x);
        float slat = surfaceP.x + .22 * surfaceP.z;
        response *= 1. + west * (.046 * cos(slat * 30.) + .019 * cos(slat * 60.));
      #endif
      outgoingLight=diffuseColor.rgb*(1.-metalnessFactor)*grade*response+totalSpecular*smoothstep(.0,.38,response.g)*.46;
      #include <opaque_fragment>
    `,
        )
  }
  // Crop in the original local frame. Keep the irradiance bake at its
  // original texel scale and keep the contact patch aligned to the feet.
  const mesh = new T.Mesh(worktopGeometry(show).rotateX(-Math.PI / 2), mat)
  mesh.name = 'Baked worktop'
  return mesh
}

export function makeStudio(scene: T.Scene, renderer: T.WebGLRenderer,
  replaySet?: typeof import('./replaySet.ts').replaySet) {
  const groups = new Map<Environment, ReturnType<typeof prepare>>()
  const rooms = new Map<Environment, Awaited<ReturnType<typeof prepare>>>()
  let quality: StudioQuality = { shadow: 2048, reflection: true, exposure: 100 }
  const branding = new T.Group()
  const bin = new T.Group()
  bin.name = 'External receptacle'
  bin.position.copy(benchOrigin)
  bin.visible = false
  const plan = makeBenchPlan()
  scene.add(bin, plan.root)
  function setChute(value: boolean) {
    if (replaySet) return
    bin.visible = value
    if (value && !bin.children.length) bin.add(receptacle())
  }
  let active: Environment | undefined
  let pmrem = new T.PMREMGenerator(renderer)
  let surfaceGrain: Promise<T.Texture> | undefined
  async function furnished(group:T.Group, id:Environment, p:Preset) {
    const show = id === 'show'
    surfaceGrain ??= texture('finish-powder.png').then(t=>{
      t.wrapS = t.wrapT = T.RepeatWrapping
      t.anisotropy = 4
      return t
    })
    const [map,bake,grain,room] = await Promise.all([
      hdr(show ? 'gallery.hdr' : 'lab.hdr'),
      hdr(id + '-light.hdr'),
      surfaceGrain,
      show ? gallery() : laboratory(surfaceGrain),
    ])
    group.name = show ? 'Gallery' : 'Laboratory'
    const sky = backdrop(map, show, p)
    group.add(sky, workSurface(bake, grain, show, p), room)
    if (show) group.add(branding)
    const drawer = furniture(group, show)
    const mirror = renderer.extensions.has('EXT_color_buffer_float') ? coating(show) : null
    if (mirror) group.add(mirror)
    return {map,sky,drawer,mirror}
  }

  async function prepare(id: Environment) {
    const show = id === 'show'
    const p: Preset = replaySet ? {
      ...settings.show, exposure:1.08, ambient:.78, power:8.2, edge:10, interior:37,
      key:[-.87,2.18,1.83], rim:[1.27,2.1,-1.25],
    } : settings[id]
    const group = new T.Group()
    group.position.copy(benchOrigin)
    const {map,sky,drawer,mirror} = replaySet
      ? {...replaySet(group),drawer:undefined,mirror:null}
      : await furnished(group,id,p)
    map.mapping = T.EquirectangularReflectionMapping
    map.wrapS = T.RepeatWrapping
    const reflection = pmrem.fromEquirectangular(map)
    const key = new T.SpotLight(show ? 0xffedda : 0xeff6ff, p.power, 0, show ? 0.429 : 0.89, 0.84, 2)
    key.position.fromArray(p.key)
    key.target.position.set(0, 0.18, 0)
    key.castShadow = true
    key.shadow.camera.near = 0.35
    key.shadow.camera.far = 6.5
    // Keep the normal offset commensurate with the PCF footprint. A shadow
    // disk extending back into its own receiver leaves a regular stipple on
    // otherwise smooth painted metal as the camera moves.
    key.shadow.normalBias = show ? 0.00175 : 0.0024
    key.shadow.bias = -0.000035
    const rim = new T.SpotLight(show ? 0xb4ddff : 0xfff1df, p.edge, 0, 0.414, 0.86, 2)
    rim.position.fromArray(p.rim)
    rim.target.position.set(0.1, 0.28, 0)
    rim.castShadow = true
    rim.shadow.camera.near = 0.3
    rim.shadow.camera.far = 5
    rim.shadow.normalBias = 0.0022
    rim.shadow.bias = -0.00008
    group.add(key, key.target, rim, rim.target)
    // Match the front bounce and strip rectangles used by the worktop bake.
    const fill = new T.RectAreaLight(show ? 0xeaf5ff : 0xfff1e1, show ? 4.6 : 2.65, show ? 0.7 : 1.6, 2.18)
    fill.position.set(1.42, 0.9, 2.08)
    fill.lookAt(0, 0.47, 0)
    const strip = new T.RectAreaLight(0xe8f5ff, show ? 2.35 : 2.85, 0.36, 1.7)
    strip.position.set(-1.57, 0.85, 0.24)
    strip.lookAt(0, 0.44, 0)
    group.add(fill, strip)
    // Two elongated diffusers under the roof spread light across the tools.
    // A point source here creates a hard hotspot reflected in the front panel.
    const rails = new T.Group()
    rails.name = 'Flex cabin lighting'
    group.add(rails)
    const diffusers = [-0.393, 0.393].map(x => {
      const led = new T.RectAreaLight(0xe6f6ff, p.interior, 0.456, 0.016)
      led.position.set(x, 0.779, -0.009)
      led.lookAt(0, 0.15, -0.009)
      rails.add(led)
      return led
    })
    const chamber = new T.SpotLight(0xf4fbff, show ? 0.37 : 0.32, 0, 0.78, 0.72, 2)
    chamber.position.set(-0.23, 0.678, 0.18)
    chamber.target.position.set(0.055, 0.147, -0.016)
    chamber.castShadow = true
    chamber.shadow.camera.near = 0.08
    chamber.shadow.camera.far = 1.3
    chamber.shadow.bias = -0.00016
    chamber.shadow.normalBias = 0.00125
    rails.add(chamber, chamber.target)
    // The light count is part of the WebGL program key. Keep it invariant
    // across device commands, replay seeks and the showroom entrance.
    const spotPower = chamber.intensity
    function cabin(gain: number) {
      for (const led of diffusers) led.intensity = p.interior * gain
      chamber.intensity = spotPower * gain
    }
    return { group, key, rim, map, reflection, mirror, sky, p, fill, strip, chamber, cabin, drawer }
  }

  function tune(room: Awaited<ReturnType<typeof prepare>>) {
    const size = quality.shadow
    function resize(light: T.SpotLight, resolution: number, radius: number) {
      // PCF radius is in texels. Preserve the footprint and the world-space bias.
      light.shadow.radius = radius * (size / 2048)
      light.shadow.mapSize.set(resolution, resolution)
      // Release the previous buffers even for the room currently off screen.
      // Three allocates the resized target on its next shadow pass.
      light.shadow.map?.setSize(resolution, resolution)
    }
    resize(room.key, size, 1.4)
    resize(room.rim, size / 2, 1.25)
    resize(room.chamber, size / 2, 1.45)
    if (room.mirror) room.mirror.visible = quality.reflection
  }

  function configure({ shadow, reflection, exposure }: StudioQuality) {
    shadow = Math.min(shadow, renderer.capabilities.maxTextureSize)
    const resize = shadow !== quality.shadow
    const update = resize || reflection !== quality.reflection
    quality = { shadow, reflection, exposure }
    if (update) rooms.forEach(tune)
    if (active) {
      illuminate(rooms.get(active)!)
      if (resize) renderer.shadowMap.needsUpdate = true
    }
  }

  let railLights = true
  let ambientGain = 1, cabinGain = 1
  function illuminate(room: Awaited<ReturnType<typeof prepare>>) {
    renderer.toneMappingExposure = room.p.exposure * (quality.exposure / 100) * ambientGain
    room.cabin(railLights ? cabinGain : 0)
  }
  function setRailLights(on: boolean) {
    if (railLights === on) return
    railLights = on
    if (active) rooms.get(active)!.cabin(on ? cabinGain : 0)
  }
  function setEntrance(ambient: number, cabin: number) {
    ambientGain = ambient
    cabinGain = cabin
    if (active) illuminate(rooms.get(active)!)
  }

  function bind(room: Awaited<ReturnType<typeof prepare>>) {
    illuminate(room)
    scene.environment = room.reflection.texture
    scene.environmentRotation.set(0, Math.PI / 2, 0)
    scene.environmentIntensity = room.p.ambient
    renderer.shadowMap.needsUpdate = true
  }

  let released = false
  function releaseTargets() {
    // Dispose against the old context. After restoration its WebGL handles
    // would be invalid even for deleteTexture / deleteFramebuffer.
    if (released) return
    released = true
    pmrem.dispose()
    for (const room of rooms.values()) {
      room.reflection.dispose()
      room.mirror?.getRenderTarget().dispose()
      for (const light of [room.key, room.rim, room.chamber]) {
        light.shadow.dispose()
        light.shadow.map = null
      }
    }
  }
  renderer.domElement.addEventListener('webglcontextlost', releaseTargets)

  async function restore(): Promise<void> {
    // Only the HDR source survived. Rebuild the filtered cube faces and mips
    // for both rooms, including the one that is currently off screen.
    releaseTargets()
    pmrem = new T.PMREMGenerator(renderer)
    released = false
    for (const room of rooms.values()) {
      room.reflection = pmrem.fromEquirectangular(room.map)
      tune(room)
    }
    if (active) bind(rooms.get(active)!)
  }

  async function preload(id: Environment) {
    if (!groups.has(id))
      groups.set(
        id,
        prepare(id).catch((e) => {
          groups.delete(id)
          throw e
        }),
      )
    const next = await groups.get(id)!
    if (!rooms.has(id)) {
      tune(next)
      rooms.set(id, next)
    }
    return next
  }
  async function prepareRoom(id: Environment) {
    const next = await preload(id)
    return () => activate(id, next)
  }
  function activate(id: Environment, next: Awaited<ReturnType<typeof preload>>) {
    if (active === id) return
    if (active) scene.remove(rooms.get(active)!.group)
    scene.add(next.group)
    bind(next)
    active = id
    plan.environment(id)
    bin.position.y = benchOrigin.y - (id === 'show' ? 0.969 : 0.9)
  }
  return {
    async select(id: Environment) {
      const activateRoom = await prepareRoom(id)
      activateRoom()
    },
    prepareRoom,
    preload,
    configure,
    restore,
    setChute,
    setRailLights,
    setEntrance,
    brandPodium(device: T.Object3D) {
      const mark = podiumMark(device)
      if (mark) branding.add(mark)
    },
    setPlan: plan.set,
    setFocus: plan.setFocus,
    get active() {
      return active
    },
    get drawer() {
      return active === 'lab' ? rooms.get(active)?.drawer : undefined
    },
    get current() {
      return active && groups.get(active)
    },
  }
}
