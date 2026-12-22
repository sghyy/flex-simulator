import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { MeshStandardMaterial } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { createLampProjection } from '../src/flex/visual/lampProjection.ts'
import { pulseLevel } from '../src/flex/visual/indicatorClock.ts'
import { thermalDisplay, thermalLamp } from '../src/flex/playback/thermalDisplay.ts'
import { moduleIndicators } from '../src/flex/playback/moduleIndicators.ts'

test('rail switch, status preference and display-time breathing remain independent', t => {
  const callbacks = new Map()
  let id = 0, paints = 0
  t.after(() => {delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame})
  globalThis.requestAnimationFrame = fn => { callbacks.set(++id, fn); return id }
  globalThis.cancelAnimationFrame = key => callbacks.delete(key)
  const emit = at => {
    const current = [...callbacks.values()]
    callbacks.clear()
    current.forEach(fn => fn(at))
  }
  const lamp = createLampProjection(()=>paints++)
  const strip = new MeshStandardMaterial()
  strip.userData.flexVisualLamp = {kind:'robot',channel:'status',states:{
    running:['#23f153'], idle:['#f1f5f5'], paused:['#357bff','pulse'], complete:['#23f153','pulse'],
    busy:['#f1f5f5','pulse'],softwareError:['#ffd34f'],
  }}
  lamp.bind(strip)
  lamp.sync(true,'running')
  assert.equal(callbacks.size,0)
  lamp.sync(false,'paused')
  assert.equal(lamp.rails,false)
  assert.equal(strip.emissive.getHexString(),'357bff')
  assert.equal(callbacks.size,1)
  const now=performance.now()
  emit(now)
  const peak=strip.emissiveIntensity
  emit(now+1000)
  assert.ok(strip.emissiveIntensity<peak*.1)
  lamp.sync(false,'paused')
  assert.equal(callbacks.size,1)
  emit(now+2000)
  assert.equal(pulseLevel(1000),0)
  assert.ok(peak>1 && strip.emissiveIntensity>1 && paints>2)
  lamp.setStatusLights(false)
  lamp.sync(true,'completed')
  assert.equal(callbacks.size,0)
  assert.equal(strip.emissiveIntensity,0)
  lamp.setStatusLights(true)
  assert.equal(callbacks.size,1)
  assert.equal(strip.emissive.getHexString(),'23f153')
  lamp.sync(true,'busy')
  assert.equal(strip.emissive.getHexString(),'f1f5f5')
  lamp.sync(true,'failed')
  assert.equal(callbacks.size,0)
  assert.equal(strip.emissive.getHexString(),'ffd34f')
  lamp.sync(true,undefined,'off')
  assert.equal(strip.emissiveIntensity,0)
})

test('thermal readout seeks directly, joins retargets continuously and honours existing wait boundaries', () => {
  const history = [
    {at:0},{at:150,targetTemperature:63},{at:2150,targetTemperature:4},
    {at:2400,targetTemperature:4},{at:5000,targetTemperature:null},
  ]
  const waits = ['other','temp'].map((id,i)=>({
    command:{commandType:'temperatureModule/waitForTemperature',params:{moduleId:id}},
    start:2400,end:i?3900:2550,
  }))
  const read = thermalDisplay('temp', history, waits)
  const state = read(3025)
  assert.equal(read(0).digits,undefined)
  assert.equal(read(150).digits,23)
  assert.equal(read(1150).digits,33)
  assert.equal(read(2150).digits,43)
  assert.equal(read(3025).value,23.5)
  assert.equal(read(3900).digits,4)
  assert.equal(read(5000).digits,undefined)
  assert.equal(thermalLamp('temperature',read(3025)),'cooling')
  assert.equal(thermalLamp('cycler',read(3900)),'cold')
  assert.equal(thermalLamp('cycler',read(5000)),'idle')
  assert.deepEqual(read(3025),state)
  assert.equal(thermalLamp('heater',read(1150)),'heating')
  assert.equal(thermalLamp('heater',{value:50,changing:true}),'hot')
  assert.equal(thermalLamp('heater',{value:49,changing:true}),'idle')
})

test('real module lenses and two LCDs restore shared templates, independently of selection order',async()=>{
  const loader = new GLTFLoader().register(()=>({name:'skip-map',loadTexture:async()=>null}))
  const lamp = createLampProjection(()=>{})
  for(const [model,node,color] of [
    ['temperature','THERMAL_STATUS_STRIP_MESH','ff3021'],
    ['shaker','STATUS_INDICATOR_MESH','ff3021'],
    ['cycler','TC2_STATUS_LUMINOUS_CORE','ff3021'],
    ['tower','STATUS_LIGHT_MESH','23f153'],
  ]){
    const data = await readFile(new URL('../public/models/local/mod-'+model+'.glb',import.meta.url))
    const {scene}=await loader.parseAsync(new Uint8Array(data).buffer,'')
    const group=scene.clone(),other=scene.clone()
    const original=scene.getObjectByName(node).material
    const material=()=>group.getObjectByName(node).material
    const a=moduleIndicators(group,lamp.brightness), b=moduleIndicators(other,lamp.brightness)
    const hot={target:70,value:58,digits:58,changing:true}
    a.apply({},hot,'running',false)
    assert.notEqual(material(),original)
    assert.equal(material().emissive.getHexString(),color)
    assert.equal(other.getObjectByName(node).material,original)
    b.apply({identify:{color:'blue'}},{...hot,digits:8},'running',false)
    assert.equal(other.getObjectByName(node).material.emissive.getHexString(),'357bff')
    if(model==='temperature'){
      const lcd=group.getObjectByName('SIMULATED_TEMPERATURE')
      assert.equal(lcd.userData.simulatedCelsius,58)
      assert.equal(other.getObjectByName('SIMULATED_TEMPERATURE').userData.simulatedCelsius,8)
      assert.equal(lcd.geometry.drawRange.count,120)
      assert.equal(group.getObjectByName('LCD_DASH_02_MESH').visible,true)
      assert.equal(other.getObjectByName('LCD_DASH_02_MESH').visible,false)
      a.apply({}, {...hot,digits:undefined}, 'running',false)
      assert.equal(lcd.visible,false)
    } else assert.equal(group.getObjectByName('SIMULATED_TEMPERATURE'),undefined)
    if(model==='tower'){
      a.apply({},hot,'waiting',true)
      assert.equal(material().emissive.getHexString(),'357bff')
    }
    a.dispose();b.dispose()
    assert.equal(material(),original)
    assert.equal(other.getObjectByName(node).material,original)
    assert.equal(group.getObjectByName('SIMULATED_TEMPERATURE'),undefined)
    if(model==='temperature')assert.equal(other.getObjectByName('LCD_DASH_02_MESH').visible,true)
  }
})
