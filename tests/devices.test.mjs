import test from 'node:test'
import assert from 'node:assert/strict'
import { Devices, definitionFor } from '../src/flex/runtime/devices.ts'
import {change} from '../src/flex/runtime/assembly.ts'

test('assembly and object identity are linked; no scene is required',()=>{
  const devices = new Devices()
  let s = change({},{kind:'preset', name:'full'})
  devices.reconcile(s)
  assert.equal(devices.deck.A1.module,devices.deck.B1.module)
  assert.equal(devices.deck.A1.reservedBy,'B1')
  assert.equal(devices.deck.C1.module.children[0].parent, devices.deck.C1.module)
  assert.equal(devices.at('left').anchors.A1.length,3)
  assert.equal(devices.at('extension').model,'gripperV1.3')
  assert.equal(devices.deck.C1.module.definition,definitionFor('temperature'))
  assert.ok(Object.isFrozen(devices.at('left').anchors.A1))
  const tc=devices.deck.B1.module
  devices.reconcile(change(s, {kind:'usb',slot:'B1',port:tc.usbPort}))
  assert.equal(tc,devices.deck.B1.module)
  devices.reconcile({})
  assert.throws(()=>tc.state,/Detached/)
  devices.reconcile(s)
  assert.equal(tc.valid,false)
})
test('moving a module retains the instance and extant USB binding',()=>{
  const devices=new Devices()
  const s=change({}, {kind:'set',slot:'D1',part:'temperature'})
  devices.reconcile(s)
  const m=devices.deck.D1.module, port=m.usbPort
  devices.reconcile(change(s,{kind:'move', from:'D1',to:'C1'}))
  assert.equal(devices.deck.C1.module,m)
  assert.equal(m.mount,'C1')
  assert.equal(m.usbPort,port)
})
