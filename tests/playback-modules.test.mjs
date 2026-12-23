import { createModuleView } from '../src/flex/playback/modulesView.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Group, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { buildModule, moduleFiles } from '../src/flex/visual/modules.ts'
import { createModuleTrack } from '../src/flex/playback/modules.ts'
import { createLampProjection } from '../src/flex/visual/lampProjection.ts'

const ref = JSON.parse(await readFile(new URL('fixtures/analyses.json', import.meta.url)))
const loader = new GLTFLoader().register(() => ({
  name: 'NO_TEXTURES', loadTexture: async () => null,
}))
const files = new Map()
async function fixture(parts) {
  const root = new Group(), installed = new Map(), modules = new Map()
  const assembly = {}, wares = new Map(), lights = []
  for (const [id, slot, part] of parts) {
    for (const name of moduleFiles(part, slot)) {
      if (files.has(name)) continue
      const raw = await readFile(new URL('../public/models/local/' + name + '.glb', import.meta.url))
      const {scene, animations} = await loader.parseAsync(new Uint8Array(raw).buffer, '')
      scene.animations = animations
      files.set(name,scene)
    }
    const model = buildModule(part, slot, files)
    model.name = part
    const instance = 'assembly/' + slot
    root.add(model)
    installed.set(instance,model)
    modules.set(id,slot)
    assembly[slot] = { part, id: instance }
  }
  const layout = { assembly, modules, wares }
  const track = createModuleTrack(layout)
  const lamps = createLampProjection(() => {})
  const machine = { root, installed, lamps, lampBrightness: lamps.brightness,
    syncLamps(...args) { lights.push(args); lamps.sync(...args) } }
  return {
    track, lights, machine, layout,
    at: slot => installed.get(assembly[slot].id),
    view: () => createModuleView(machine, layout, track, () => {}),
  }
}
const near = (a,b) => assert.ok(a.distanceTo(b) < 1e-7, a.toArray()+' != '+b.toArray())
const world = node => node.getWorldPosition(new Vector3())
const command = (commandType,moduleId,params={},result={}) => ({commandType,params:{moduleId,...params},result})

test('官方已保存开盖与锁扣记录，按模块 ID 绑定，重复开合与倒序定位稳定', async () => {
  for (const [name,part] of [['lid','cycler'],['pair','shaker']]) {
    const { commands } = ref.cases.find(c => c.name === name).analysis
    const modules = commands.filter(c=>c.commandType==='loadModule').map(c=>[c.result.moduleId,c.params.location.slotName,part])
    const {track,view,at} = await fixture(modules)
    const [id,slot] = modules[0]
    const joint = at(slot).getObjectByName(part==='cycler'?'LID_HEATED_FACE_MESH':'LATCH_INBOARD_JAW')
    let ms = 0, start = 0
    for (const c of commands) {
      start = ms
      ms += track.decode(c,ms) ?? 90
    }
    const projection = view()
    const mid = (start+ms)/2
    const opening = t => track.sample(t).modules.get(id).opening
    assert.equal(opening(start),0)
    assert.equal(opening(mid),0.5)
    assert.equal(opening(ms),1)
    if (modules[1]) assert.equal(track.sample(ms).modules.get(modules[1][0]).opening,0)
    projection.apply(start)
    joint.updateWorldMatrix(true,false)
    const before = joint.matrixWorld.clone()
    projection.apply(mid)
    joint.updateWorldMatrix(true,false)
    const half = joint.matrixWorld.clone()
    projection.apply(ms)
    joint.updateWorldMatrix(true,false)
    assert.ok(!joint.matrixWorld.equals(before))
    projection.apply(mid)
    joint.updateWorldMatrix(true,false)
    assert.ok(joint.matrixWorld.equals(half))
    assert.equal(track.decode(commands.at(-1), ms),120)
    assert.equal(opening(ms+60),1)
    projection.dispose()
  }
})

test('振荡与停止均由绝对时间驱动，两个模块独立，挂载件与平台同步且无偏移积累', async () => {
  const {track,view,at,layout,machine} = await fixture([['a','D1','shaker'],['b','D3','shaker']])
  const platform = at('D3').getObjectByName('SHAKER_PLATFORM')
  const other = at('D1').getObjectByName('SHAKER_PLATFORM')
  const load = new Group()
  load.position.set(.04,.033,-.025)
  at('D3').add(load)
  load.name = 'empty display piece'
  layout.wares.set('x',{instance:'x'})
  machine.installed.set('x',load)
  const seat = load.position.clone()
  const offset = world(load).sub(world(platform))
  const root = at('D3').position.clone()
  const original = platform.position.clone(), idle = other.position.clone()
  track.decode(command('heaterShaker/setShakeSpeed','b',{rpm:600}),100)
  track.decode(command('heaterShaker/setAndWaitForShakeSpeed','b',{rpm:300}),1075)
  track.decode(command('heaterShaker/deactivateShaker','b'),1530)
  const projection = view(), saved = new Map()
  assert.equal(track.sample(1075).modules.get('b').turns,9.75)
  assert.equal(track.sample(1125).modules.get('b').turns,10)
  for(const ms of [0,130,600,1125,1400,1540,1620,1880,2500,1400,1400,130,0,1620,600,1880,0]){
    projection.apply(ms)
    near(world(load).sub(world(platform)),offset)
    near(at('D3').position,root)
    near(other.position,idle)
    if(saved.has(ms)) near(platform.position,saved.get(ms))
    saved.set(ms,platform.position.clone())
    if(ms>=1880 || !ms){near(platform.position,original); near(load.position,seat)}
  }
  assert.ok(saved.get(600).distanceTo(original)>0)
  assert.equal(track.sample(1880).modules.get('b').rpm,0)
  projection.apply(600)
  load.removeFromParent()
  load.position.set(1,2,3)
  projection.apply(1400)
  projection.dispose()
  near(load.position,new Vector3(1,2,3))
  near(platform.position,original)
})

test('堆栈滑台复用 GLB，手动库存变更不触发滑台，识别灯和机身灯无实时计时器', async () => {
  const {track,at,view,machine,lights,layout}=await fixture([['s','A3','stacker']])
  const carriage=at('A3').getObjectByName('SHUTTLE_X_CARRIAGE')
  const lamp=at('A3').getObjectByName('STATUS_LIGHT_MESH')
  const mat=lamp.material, rest=carriage.position.clone()
  const robot=new MeshStandardMaterial()
  robot.userData.flexVisualLamp={kind:'robot',channel:'status',states:{success:['#ff0000']}}
  machine.lamps.bind(robot)
  machine.root.add(new Mesh(undefined,robot))
  track.decode(command('setRailLights','',{on:false}),110)
  track.decode(command('setStatusBar','',{animation:'confirm'}),300)
  assert.equal(track.decode(command('setStatusBar','',{animation:'unknown'}),330),undefined)
  track.decode(command('identifyModule','s',{start:true,color:'blue'}),1100)
  track.decode(command('identifyModule','s',{start:false}),1500)
  assert.throws(()=>track.decode(command('flexStacker/retrieve','s'),1600))
  const item=new Group()
  at('A3').add(item)
  machine.installed.set('payload',item)
  layout.wares.set('object',{instance:'payload'})
  const duration=track.decode(command('flexStacker/retrieve','s',{},{labwareId:'object'}),1600)
  track.decode(command('flexStacker/store','s',{strategy:'manual'},{primaryLabwareId:'object'}),1600+duration)
  assert.match(track.summary(2500),/^A4 .*送出载具/)
  assert.match(track.summary(1600+duration+300,true),/^A4 .*Manual placement/)
  const projection=view()
  projection.apply(350)
  assert.equal(robot.emissive.getHex(),0xff0000)
  assert.equal(lights.at(-1)[0],false)
  projection.apply(555)
  assert.equal(lights.at(-1)[2],'off')
  assert.equal(robot.emissive.getHex(),0)
  projection.apply(1100)
  assert.notEqual(lamp.material,mat)
  const intensity=lamp.material.emissiveIntensity
  projection.apply(0)
  assert.equal(lights.at(-1)[0],true)
  assert.equal(lamp.material,mat)
  projection.apply(1100)
  assert.equal(lamp.material.emissiveIntensity,intensity)
  projection.apply(1600+duration/2)
  const raised=carriage.position.clone()
  assert.ok(rest.distanceTo(raised)>0.001)
  projection.apply(1600+duration+50)
  near(carriage.position,rest)
  projection.apply(1600+duration/2)
  near(carriage.position,raised)
  projection.dispose()
  assert.equal(lamp.material,mat)
  near(carriage.position,rest)
})

test('状态键按已有结果查阅，未知操作不生成伪动作，未登记模块显式停止',async()=>{
  const {track}=await fixture([['t','A1','temperature']])
  const cmd=command('temperatureModule/setTargetTemperature','t',{celsius:0},{targetTemperature:1})
  track.decode(cmd,100)
  track.decode(command('temperatureModule/deactivate','t'),400)
  const state=t=>track.sample(t).modules.get('t')
  assert.equal(state(500).targetTemperature,null)
  assert.equal(state(220).targetTemperature,1)
  assert.equal(state(0).targetTemperature,undefined)
  assert.equal(track.decode(command('temperatureModule/unsupported','t'),500),undefined)
  assert.throws(()=>track.decode(command('temperatureModule/deactivate','missing'),600))
})

test('API 2.31 vacuum events report status only, with deterministic backward seeking',()=>{
  const track=createModuleTrack({modules:new Map([['v','A3']]),assembly:{A3:{part:'vacuum'}}})
  const read=ms=>track.sample(ms).modules.get('v')
  const cases=[
    ['openVent','ventOpen',true],['closeVent','ventOpen',false],
    ['startRunProfile','pump','profile'],['startSetVacuumPower','pump','power'],
    ['startSetVacuumPressure','pump','pressure'],['stopVacuum','pump','off'],
  ]
  cases.forEach(([type],i)=>assert.ok(track.decode(command('vacuumModule/'+type,'v'),(i+1)*1000)>0))
  for(let i=cases.length-1;i>=0;i--){
    const [,field,value]=cases[i]
    assert.equal(read((i+1)*1000)[field],value)
    assert.match(track.summary((i+1)*1000,true),/Vent status|status only/)
  }
  assert.equal(read(0).pump,undefined)
  assert.equal(read(0).ventOpen,undefined)
})
