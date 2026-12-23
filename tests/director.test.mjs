import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { PerspectiveCamera, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { doorPoses } from '../src/flex/visual/door.ts'
import { eyeFor } from '../src/world/replayFraming.ts'
import { replayDirector } from '../src/world/replayDirector.ts'
import { labelLayout } from '../src/world/replayLabel.ts'
import { viewController } from '../src/world/camera.ts'
import { replayPresentation } from '../src/flex/playback/observers.ts'
import { setLocale } from '../src/i18n.ts'

// Deliberately expose only the projection and the read-only presentation port.
function fixture(mode = 'show', onboard, viewer=false) {
  setLocale('zh-CN')
  globalThis.window = new EventTarget()
  globalThis.document = new EventTarget()
  const noop = () => {}
  const paint = { scale: noop, clearRect: noop, beginPath: noop, roundRect: noop, moveTo: noop,
    lineTo: noop, fill: noop, stroke: noop, arc: noop, fillText: noop,
    measureText: text => ({ width: text.length * 8 }) }
  document.createElement = () => ({ getContext: () => paint })
  const motion = { matches: false }
  globalThis.matchMedia = () => motion
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: document, style: {}, clientWidth: 1280, clientHeight: 800,
  })
  let frames = 0
  const invalidate = () => { frames++ }
  const camera = new PerspectiveCamera(32, 1.6, .007, 18)
  const view = viewController(camera, canvas, invalidate, () => false)
  view.enter(mode, 0, 0)
  const ids = { left: 'p1', right: 'p2', extension: 'gr' }
  const sample = { parents: {}, modules: {}, history: {} }
  const marks = []
  const action = { step: 12, route: 'motion', objects: ['box', 'p2'], label: '当前动作', en: 'Current action',
    subject: 'box', well: 'F1', actor: 'p2' }
  let phase = 'seat', diagnostics = true
  const clock = { time: 20, speed: 1, playing: false }
  const query = {
    get moduleIds() { return Object.keys(sample.modules) },
    getAction: step => sample.history[step],
    getCurrentAction: () => ({ ...action }), getCurrentPhase: () => ({ kind: phase, label: '分段', en: 'Phase' }),
    eventsBetween: () => [], getHardwareId: key => ids[key], getHardwarePart: () => undefined,
    getDiagnostics: () => sample.warnings ?? [{ step: 12, subject: 'box', severity: 'warning', detail: '有偏差', detailEn: 'Difference' }],
    getLiquid: (id, well, ms) => {
      assert.equal(id, 'box')
      assert.equal(well, 'F1')
      return { volume: ms, estimated: true }
    },
    durationMs: 10000,
    spaceAt: ms => ({
      ...sample.spatial,
      getInstance: id => ({ name: id, part: id, parent: sample.parents[id], slot: 'B2' }),
      getAnchor(id, name) {
        if (sample.anchor) return sample.anchor
        if (id === 'gr' && name === 'jawCenter') return [200, 55, ms]
        if (id === 'p2' && name === 'A1') return [ms, 120, 70]
        if (id === 'p2' && name === 'H1') return [ms, 60, 70]
        if (id === 'p1' && name === 'A1') return [170, 120, 30]
      },
    }),
  }
  const { port, publish } = replayPresentation(() => ({
    clock, query, highlight: id => { marks.push(id); return !!id },
    locate: (id, well) => sample.subject ?? sample.modules[id] ?? (id === 'box'
      ? { x: .16 + clock.time / 1000, y: well ? .05 : 0, z: -.245 } : undefined),
  }), invalidate, e => { throw e })
  const director = replayDirector({ onboard, viewer, view, camera, canvas, port, invalidate,
    changed: () => view.lock(director.active), diagnostics: () => diagnostics,
    name: id => id === 'box' ? 'Specimen' : id, toWorld: v => v.add(new Vector3(.01, 0, 0)) })
  let t = 0
  function run(n = 60) {
    for (let i = 0; i < n; i++) {
      t += 16
      view.animate(t)
      director.tick(t)
    }
  }
  const jump = (ms, next = phase) => {
    phase = next
    clock.time = ms
    publish('seek')
  }
  function overlay() {
    let drawn
    director.render({ render(scene, camera) { assert.ok(camera.isOrthographicCamera); drawn = scene } })
    return drawn
  }
  return { director, run, jump, publish, frames: () => frames, camera, canvas, overlay, motion, view, clock, ids,
    marks, action, sample, diagnostics: on => { diagnostics = on } }
}
function near(v, values) {
  const other = new Vector3(...values)
  assert.ok(v.distanceTo(other) < 1e-7, v.toArray() + ' vs ' + values)
}

for (const mode of ['lab', 'show']) {
  test(mode + ' preserves the same bookmark across shots, including entry from behind', () => {
    const { director: d, run, view, camera, frames, publish } = fixture(mode)
    const target = view.controls.target
    const initial = [-.54, mode === 'lab' ? view.eyeHeight : .53, -1.2]
    camera.position.set(...initial)
    const looking = [-.55, .2, -1.92]
    target.set(...looking)
    camera.lookAt(target)
    const zoom = camera.zoom
    d.choose('deck')
    assert.equal(d.active, false)
    d.enter()
    run(1)
    assert.equal(d.mode, 'auto')
    near(target, [.18, .05, -.245])
    d.choose('robot')
    run(12)
    assert.ok(d.active && !view.controls.enabled && camera.position.z < .8)
    d.enter()
    assert.equal(d.mode, 'robot')
    d.choose('deck')
    run()
    near(target, [.239, .002, -.212])
    const settled = frames()
    run()
    assert.equal(frames(), settled)
    d.leave()
    near(camera.position, initial)
    near(target, looking)
    assert.equal(d.active, false)
    assert.equal(view.controls.enabled, mode === 'show')
    assert.equal(camera.zoom, zoom)
    d.enter()
    d.choose('target')
    run(9)
    d.leave()
    assert.equal(d.mode, 'auto')
    near(camera.position, initial)
    near(target, looking)
    d.enter()
    run(42)
    publish('exit')
    near(camera.position, initial)
    near(target, looking)
    assert.equal(d.active, false)
    assert.equal(d.available('deck'), false)
    d.dispose()
  })
}

test('tools ease during continuous playback, seek without stale travel, and obey reduced motion', () => {
  const { director: d, view, run, jump, clock, motion, ids, frames, publish } = fixture()
  const focus = view.controls.target
  d.enter()
  d.choose('pipette')
  run()
  assert.equal(d.selected, 'p2')
  near(focus, [.03, .07, -.09])
  clock.time = 132
  publish('tick')
  run(1)
  assert.ok(focus.x > .03 && focus.x < .142)
  run()
  near(focus, [.142, .07, -.09])
  d.choose('robot')
  run(12)
  d.choose('pipette')
  jump(20)
  run(1)
  near(focus, [.03, .07, -.09])
  assert.deepEqual(clock, { time: 20, speed: 1, playing: false })
  d.choose('gripper')
  motion.matches = true
  run(1)
  near(focus, [.21, .02, -.055])
  assert.equal(d.selected, 'gr')
  delete ids.extension
  jump(30)
  run()
  assert.ok(d.fallback && !d.available('gripper'))
  near(focus, [.239, .002, -.212])
  const idle = frames()
  run()
  assert.equal(frames(), idle)
  d.dispose()
})

test('auto tracks travel vs contact and falls back to the deck on missing targets', () => {
  const { director: d, view, run, jump, action, marks, publish } = fixture()
  d.enter()
  d.setHighlight(true)
  jump(20, 'xy')
  run()
  assert.equal(d.selected, 'p2')
  jump(20, 'seat')
  run()
  near(view.controls.target, [.18, .05, -.245])
  assert.deepEqual(marks, ['p2', 'box'])
  delete action.actor
  delete action.subject
  jump(21)
  run()
  assert.ok(d.fallback)
  near(view.controls.target, [.239, .002, -.212])
  assert.deepEqual(marks, ['p2', 'box', undefined])
  publish('error')
  assert.equal(d.active, false)
  assert.equal(d.fallback, false)
  d.dispose()
})

test('hiding the player drops all overlays and the next entry uses the latest paused frame', () => {
  const { director: d, view, run, jump, marks, overlay } = fixture()
  const first = view.controls.target.toArray()
  d.enter()
  d.setInfo(true)
  d.setHighlight(true)
  d.choose('pipette')
  run(1)
  assert.ok(overlay())
  d.leave()
  d.leave()
  assert.deepEqual(marks, ['p2', undefined])
  assert.ok(!d.info && !d.highlight && !d.caption && !overlay() && !d.selected)
  d.setInfo(true)
  d.setHighlight(true)
  d.choose('deck')
  jump(64, 'xy')
  run(1)
  near(view.controls.target, first)
  assert.ok(!d.info && !d.highlight && !d.active)
  view.controls.target.set(.1, .2, -.5)
  d.enter()
  run(1)
  assert.equal(d.mode, 'auto')
  near(view.controls.target, [.074, .07, -.09])
  d.dispose()
  near(view.controls.target, [.1, .2, -.5])
})

test('module shots follow the addressed module or a nested carrier, with a stable wait and deterministic seeks', () => {
  const { director: d, view, run, jump, sample, action, camera, frames } = fixture()
  d.enter()
  d.choose('module')
  assert.equal(d.mode, 'auto')
  assert.ok(!d.available('free') && !d.available('module'))
  sample.modules.first = new Vector3(.05, .08, -.18)
  sample.modules.second = new Vector3(.27, .108, -.21)
  sample.parents = { box: 'holder', holder: 'second' }
  assert.ok(d.available('module'))
  d.choose('module')
  run(1)
  assert.equal(d.selected, 'second')
  near(view.controls.target, sample.modules.second.toArray())
  Object.assign(action, { route: 'module', subject: 'first', objects: ['first'] })
  jump(50)
  run(1)
  assert.equal(d.selected, 'first')
  near(view.controls.target, sample.modules.first.toArray())
  const eye = camera.position.toArray()
  sample.history[12] = { ...action }
  sample.history[13] = { step: 13, route: 'annotation' }
  Object.assign(action, { step: 14, route: 'clock', subject: undefined, actor: undefined, objects: [] })
  const before = frames()
  jump(65)
  run()
  near(camera.position, eye)
  assert.equal(frames(), before)
  d.choose('deck')
  run()
  d.choose('auto')
  jump(4000)
  run(1)
  near(camera.position, eye)
  assert.equal(d.selected, 'first')
  d.dispose()
})

test('tracking shots look through the front pane at the parked anchor and deck edges', async () => {
  const data = await readFile(new URL('../public/models/local/device.glb', import.meta.url))
  const loader = new GLTFLoader().register(() => ({ name: 'NO_TEXTURES', loadTexture: async () => null }))
  const device = (await loader.parseAsync(new Uint8Array(data).buffer, '')).scene
  doorPoses(device)(false)
  device.position.x = .01 // same nonzero world transform used by the fixture
  device.updateMatrixWorld(true)
  const ray = new Raycaster()
  const { director, run, view, camera, motion, sample, jump } = fixture('lab')
  motion.matches = true
  director.enter()
  sample.modules.base = new Vector3()
  for (const mode of ['gripper', 'pipette', 'target', 'auto', 'module']) {
    director.choose(mode)
    for (const x of [20, 226, 433, 581.25]) for (const y of [41, 255, 406.725]) for (const z of [16, 166.025]) {
      sample.anchor = [x, y, z]
      sample.subject = new Vector3(x / 1000 + .01, z / 1000, -y / 1000)
      jump(0)
      run(1)
      near(view.controls.target, sample.subject.toArray())
      for (const angle of mode==='auto' ? ['front','left','right','high'] : ['front']) {
        const eye = eyeFor(angle,camera.position,device.position)
        const to = sample.subject.clone().sub(eye)
        ray.far = to.length()
        ray.set(eye, to.normalize())
        const hit = ray.intersectObject(device, true)
          .find(({ object }) => !/CLEAR|GLASS|VIEW_PC|FRONT_PMMA/.test(object.material.name))
        assert.equal(hit?.object.name, undefined, mode + ' '+angle+' ' + sample.anchor + ' blocked by ' + hit?.object.name)
      }
    }
  }
  director.dispose()
})

test('independent overlays are localized, distinguish estimates, suppress disabled diagnostics and release resources', () => {
  const { director: d, overlay, camera, view, run, jump, marks, frames, diagnostics, publish } = fixture()
  d.enter()
  run(1)
  const eye = camera.position.clone()
  d.setInfo(true)
  run()
  assert.deepEqual(marks, [])
  assert.match(d.caption, /当前动作.*Specimen.*B2.*F1.*估算 20 µL.*有偏差/s)
  assert.equal(overlay().children.length, 3)
  near(camera.position, eye.toArray())
  const texture = overlay().children[2].material.map
  const revision = texture.version
  const before = frames()
  run()
  assert.equal(texture.version, revision)
  assert.equal(frames(), before)
  d.setHighlight(true)
  setLocale('en-US')
  jump(16)
  run()
  assert.deepEqual(marks, ['box'])
  assert.match(d.caption, /Current action.*Est. 16 µL.*Difference/s)
  diagnostics(false)
  run()
  assert.doesNotMatch(d.caption, /Difference/)
  d.setInfo(false)
  assert.equal(overlay(), undefined)
  assert.equal(d.caption, undefined)
  assert.deepEqual(marks, ['box'])
  d.setInfo(true)
  d.setHighlight(false)
  run()
  assert.deepEqual(marks, ['box', undefined])
  camera.lookAt(eye.clone().sub(view.controls.target).add(eye))
  run(1)
  assert.equal(d.caption, undefined)
  camera.lookAt(view.controls.target)
  run(1)
  assert.ok(d.caption)
  publish('exit')
  assert.equal(overlay(), undefined)
  assert.equal(d.info, false)
  assert.equal(d.highlight, false)
  let disposed = 0
  texture.addEventListener('dispose', () => disposed++)
  d.dispose()
  d.dispose()
  assert.equal(disposed, 1)
  publish('mount')
  run()
  assert.equal(overlay(), undefined)
})

test('readout stays inside the usable viewport across landscape, portrait and 4K', () => {
  for (const [w, h] of [[390, 844], [844, 390], [3840, 2160], [1280, 800]]) {
    for (const fx of [.02, .5, .98]) for (const fy of [.02, .5, .98]) {
      const box = labelLayout(w, h, w * fx, h * fy, 4)
      assert.ok(box.left >= 10 && box.left + box.w <= w - 9)
      assert.ok(box.upper >= Math.min(h * .18, 72) && box.upper + box.h <= h - Math.min(h * .31, 158) + .1)
    }
  }
})

test('director framing keeps the point of interest clear of the timeline and releases lens shift on leave', () => {
  const { director: d, run, camera, canvas, view, motion } = fixture()
  const previous = camera.view
  motion.matches = true
  d.enter()
  for (const [w, h] of [[390, 844], [844, 390], [3840, 2160], [1280, 800]]) {
    canvas.clientWidth = w
    canvas.clientHeight = h
    camera.aspect = w / h
    view.fit(camera.aspect, true)
    run(1)
    const p = view.controls.target.clone().project(camera)
    const y = (1 - p.y) * h / 2
    assert.ok(Math.abs(p.x) < 1e-6 && Math.abs((y-58)-(h-y-158)) < .01)
  }
  d.leave()
  assert.deepEqual(camera.view, previous)
  d.dispose()
})

test('onboard is a fixed cut, retains lens roll on seek and restores the previous camera', () => {
  const lens = new PerspectiveCamera(46,16/9,.009,5)
  lens.position.set(-.05,.52,-.15)
  lens.up.set(0,0,-1)
  lens.lookAt(.21,.01,-.23)
  const {director:d,run,camera,jump,canvas} = fixture('show', () => lens)
  const home = camera.position.clone()
  const up = camera.up.clone()
  d.enter()
  run()
  d.choose('onboard')
  run(1)
  assert.ok(camera.position.equals(lens.position) && camera.quaternion.equals(lens.quaternion))
  assert.equal(camera.view.offsetY,0)
  d.setHighlight(true)
  jump(250)
  canvas.clientWidth = 390
  run()
  assert.ok(camera.position.equals(lens.position) && camera.quaternion.equals(lens.quaternion))
  assert.ok(camera.up.equals(up))
  d.choose('robot')
  run(1)
  assert.ok(camera.position.z > 1)
  d.leave()
  near(camera.position,home.toArray())
  const other = fixture().director
  other.enter()
  assert.equal(other.available('onboard'),false)
})

test('fixed replay angles clear the closed enclosure and keep the working area between controls',async()=>{
  const data=await readFile(new URL('../public/models/local/device.glb',import.meta.url))
  const loader=new GLTFLoader().register(()=>({name:'NO_TEXTURES',loadTexture:async()=>null}))
  const device=(await loader.parseAsync(new Uint8Array(data).buffer,'')).scene
  doorPoses(device)(false)
  device.position.x=.01
  device.updateMatrixWorld(true)
  const {director:d,camera,run,canvas,jump,clock}=fixture('show',()=>new PerspectiveCamera(),true)
  const axes={top:[0,-1,0],front:[0,0,-1],left:[1,0,0],right:[-1,0,0]}
  const ray=new Raycaster()
  d.enter()
  for(const [width,height] of [[1280,800],[360,740],[720,360]]){
    canvas.clientWidth=width
    canvas.clientHeight=height
    for(const [mode,axis] of Object.entries(axes)){
      const time=clock.time
      d.choose(mode)
      run(1)
      camera.near=d.sectionNear
      camera.updateProjectionMatrix()
      assert.equal(clock.time,time)
      assert.equal(d.fallback,false)
      near(camera.getWorldDirection(new Vector3()),axis)
      near(camera.up,[0,1,0])
      if(mode==='top')near(new Vector3(0,1,0).applyQuaternion(camera.quaternion),[0,0,-1])
      const pose=camera.matrixWorld.clone()
      jump(time+5)
      run(2)
      assert.ok(camera.matrixWorld.equals(pose))
      for(const x of [0,.23,.45,.58])for(const y of [.02,.15,.3])for(const z of [-.03,-.235,-.435]){
        const point=new Vector3(x+.01,y,z)
        const screen=point.clone().project(camera)
        const py=height*(1-screen.y)/2
        assert.ok(Math.abs(screen.x)<1 && Math.abs(screen.z)<1 && py>58 && py<height-130,
          mode+' '+width+' '+point.toArray()+' y='+py)
        if(width!==1280)continue
        const to=point.clone().sub(camera.position)
        ray.far=to.length()
        ray.set(camera.position,to.normalize())
        ray.near=camera.near/to.dot(camera.getWorldDirection(new Vector3()))
        const hit=ray.intersectObject(device,true)[0]
        assert.ok(!hit,mode+' '+point.toArray()+' obstructed by '+hit?.object.name)
      }
    }
  }
  d.choose('deck')
  run(1)
  assert.equal(d.sectionNear,undefined)
  d.dispose()
})

test('viewer enables labels, widens auto shots and suppresses small reversals without affecting seeks',()=>{
  const {director:d,run,jump,publish,camera,clock,view,sample}=fixture('show',undefined,true)
  d.enter()
  run(1)
  assert.ok(d.info && d.caption)
  const eye=camera.position.clone(), aim=view.controls.target.clone(), zoom=camera.zoom
  clock.playing=true
  for(const dx of [.005,-.012,.018,-.009,.003]){
    sample.subject=aim.clone().add(new Vector3(dx,0,0))
    publish('tick')
    run(5)
    near(camera.position,eye.toArray())
    near(view.controls.target,aim.toArray())
  }
  const point=sample.subject=aim.clone().add(new Vector3(.21,.01,.01))
  publish('tick')
  run(1)
  const moved=aim.distanceTo(view.controls.target)
  assert.ok(moved>0 && moved<.025)
  run(160)
  assert.ok(point.distanceTo(view.controls.target)<.036)
  jump(860)
  run(1)
  near(view.controls.target,point.toArray())
  d.setInfo(false)
  d.choose('target')
  sample.subject=aim
  jump(20)
  run(1)
  near(view.controls.target,aim.toArray())
  assert.ok(Math.abs(zoom/camera.zoom-.8)<1e-8)
  assert.equal(d.info,false)
  d.dispose()
})

test('warning detail stays off the master shot, throttles rendering and releases on exit',()=>{
  const {director:d,run,clock,sample,diagnostics,canvas,camera,publish,jump,view}=fixture('show',undefined,true)
  sample.spatial={ids:()=>[],getWell:()=>undefined,getBounds:()=>undefined}
  sample.warnings=[{step:12,severity:'info',subject:'box',detail:'信息',detailEn:'Info'}]
  d.enter()
  run(1)
  assert.equal(d.inset,false)
  const eye=camera.position.clone()
  const initialDistance=eye.distanceTo(view.controls.target)
  const initialZoom=camera.zoom
  sample.warnings[0].severity='warning'
  clock.playing=true
  publish('play')
  run(3)
  assert.equal(d.inset,false)
  assert.notEqual(d.shot,'alert')
  run(10)
  assert.equal(d.shot,'alert')
  assert.equal(d.inset,true)
  const prior={}, scene={}
  let target=prior, scenes=0, overlays=0, disposed=false
  const renderer={
    getRenderTarget:()=>target,setRenderTarget:t=>{target=t},clear(){},
    render(s,c){
      if(s===scene) {
        assert.equal(target.width,384)
        target.addEventListener('dispose',()=>disposed=true)
        assert.ok(c.position.y>eye.y)
        scenes++
      } else {
        assert.ok(c.isOrthographicCamera)
        assert.equal(target,prior)
        overlays++
      }
    },
  }
  d.renderDetail(renderer,scene)
  run(1)
  d.renderDetail(renderer,scene)
  assert.equal(scenes,1)
  assert.equal(overlays,2)
  run(6)
  assert.throws(()=>d.renderDetail({...renderer,render(){throw Error('render failed')}},scene))
  assert.equal(target,prior)
  diagnostics(false)
  run(1)
  assert.equal(d.inset,false)
  diagnostics(true)
  clock.playing=false
  jump(20)
  run(1)
  assert.ok(d.inset)
  assert.equal(camera.zoom,initialZoom)
  assert.ok(camera.position.distanceTo(view.controls.target)<initialDistance*.85)
  canvas.clientWidth=390
  run(1)
  assert.equal(d.inset,false)
  canvas.clientWidth=1280
  run(1)
  assert.ok(d.inset)
  d.setInfo(false)
  assert.equal(d.inset,false)
  d.setInfo(true)
  run(1)
  d.choose('top')
  run()
  assert.equal(d.inset,false)
  d.dispose()
  assert.equal(disposed,true)
})

test('sustained obstruction steers around a foreground object, a brief pass and manual shots do not',()=>{
  const {director:d,clock,sample,run,publish,camera,jump}=fixture('show',undefined,true)
  sample.subject=new Vector3(.242,.05,-.24)
  sample.warnings=[] // Exercise the obstruction independently of diagnostic focus.
  sample.anchor=[232,240,50]
  let blocked=false
  sample.spatial={ids:()=>blocked?['other']:[],getWell:()=>undefined,
    getBounds:id=>id==='other'?{min:[225,70,60],max:[265,100,180]}:undefined}
  clock.playing=true
  publish('play')
  d.enter()
  d.setInfo(false)
  run(1)
  const before=camera.position.clone()
  const hit=()=>{
    const to=sample.subject.clone().sub(camera.position)
    const z=-.08
    const x=camera.position.x+to.x*(z-camera.position.z)/to.z
    return x>.235 && x<.275
  }
  assert.ok(hit())
  blocked=true
  run(14)
  blocked=false
  run(14)
  near(camera.position,before.toArray())
  blocked=true
  run(65)
  assert.equal(d.angle,'left')
  assert.equal(hit(),false)
  blocked=false
  run(140)
  assert.equal(d.angle,'left')
  jump(20)
  run(1)
  near(camera.position,before.toArray())
  d.choose('target')
  run(50)
  blocked=true
  publish('tick')
  run(50)
  assert.equal(d.mode,'target')
  assert.equal(d.angle,'front')
  d.dispose()
})

test('on small screens a localized alert tightens the master without covering it, and manual views remain untouched',()=>{
  const {director:d,run,clock,sample,canvas,view,camera,publish,jump}=fixture('show',undefined,true)
  sample.spatial={ids:()=>[],getWell:()=>undefined,getBounds:()=>undefined}
  canvas.clientWidth=390
  canvas.clientHeight=760
  sample.warnings=[]
  sample.subject=new Vector3(.242,.05,-.24)
  sample.anchor=[232,240,50]
  d.enter()
  jump(10,'seat')
  run(1)
  const distance=()=>camera.position.distanceTo(view.controls.target)
  const contact=distance(), lens=camera.zoom
  assert.equal(d.shot,'detail')
  sample.warnings=[{step:12,severity:'error',subject:'box',detail:'异常',detailEn:'Error'}]
  jump(10)
  run(1)
  assert.equal(d.shot,'alert')
  assert.ok(distance()<contact*.8)
  assert.equal(camera.zoom,lens)
  assert.ok(!d.inset)
  d.choose('front')
  run(1)
  const eye=camera.position.clone()
  clock.playing=true
  publish('play')
  run(50)
  near(camera.position,eye.toArray())
  assert.equal(d.shot,undefined)
  assert.equal(d.mode,'front')
  d.dispose()
})
