import { test } from 'node:test'
import assert from 'node:assert/strict'
import { directory, inspectRuntime, markdown } from '../tools/docs/api.mjs'
import { memberCapability, memberNames } from '../src/flex/core/capabilities.ts'
import { Flex } from '../src/flex/api/flex.ts'

test('API reference covers declarations, not inherited duplicates or type-only fields', () => {
  const data = directory()
  const index = markdown(data)
  assert.match(data.members.find(m => m.key === 'ProtocolContext.capture_image').scope, /captured_images/)
  assert.match(index, /CameraUnavailable/)
  assert.equal(data.classes.length, 48)
  assert.equal(data.members.length, 408)
  assert.equal(data.classes.flatMap(c => c.fields).length, 23)
  assert.equal(data.types.length, 59)
  assert(data.types.find(t => t.id === 'APIVersion').types.some(d => d.includes('minor')))
  assert(data.types.find(t => t.id === 'Location').types.some(d => d.includes('point: Point')))
  assert.deepEqual(new Set(data.members.map(m => m.key)), new Set(memberNames))
  for (const m of data.members) {
    const capability = memberCapability(m.key)
    assert.equal(m.status, capability.status)
    assert.equal(m.minimum, capability.minimum)
    assert.match(m.summary, /\p{Script=Han}/u)
    assert(m.href.startsWith('https://github.com/Opentrons/opentrons/blob/' + data.sourceCommit + '/'))
    assert(index.includes(m.href))
  }
  assert.deepEqual(data.classes.find(c => c.id === 'MagneticBlockContext').parents, ['ModuleContext'])
  assert.equal(data.members.find(m => m.key === 'ProtocolContext.delay').params[0].default, '0')
  assert.match(data.members.find(m => m.key === 'Well.has_tip.setter').signature, /^set has_tip\(/)
})

test('API reference inspects runtime errors and named parameters without executing a method', () => {
  const inspect = inspectRuntime()
  const { members } = directory()
  assert(inspect(members.find(m => m.key === 'ProtocolContext.delay')).errors.includes('InvalidDuration'))
  assert(inspect(members.find(m => m.key === 'ProtocolContext.load_module')).types.some(type => type.includes('module_name')))
})

test('reference examples read virtual state and update the virtual rail lights', async () => {
  const flex = new Flex()
  const protocol = flex.createProtocolContext()
  assert.equal(protocol.is_simulating(), true)
  assert.equal(typeof protocol.door_closed, 'boolean')
  const initial = protocol.rail_lights_on
  await protocol.set_rail_lights({ on: !initial })
  assert.equal(protocol.rail_lights_on, !initial)
  await protocol.set_rail_lights({ on: initial })
  assert.equal(protocol.rail_lights_on, initial)
})
