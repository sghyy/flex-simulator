import test from 'node:test'
import assert from 'node:assert/strict'
import { home, travel } from '../src/flex/motion/gantry.ts'
import { Engine } from '../src/flex/engine/engine.ts'
import { Devices } from '../src/flex/runtime/devices.ts'

test('mount withdrawal keeps the horizontal carriage fixed, including a coupled bridge', () => {
  for (const linked of [false, true]) {
    const start = { x: -90, y: -105, left: -13, right: linked ? -13 : -19, extension: -27 }
    const path = travel(start, 'retract', linked)
    assert.deepEqual(path.at(0), start)
    for (let ms = 0; ms < path.duration; ms += 8) {
      const pose = path.at(ms)
      assert.equal(pose.x, start.x)
      assert.equal(pose.y, start.y)
      if (linked) assert.equal(pose.left, pose.right)
    }
    assert.deepEqual(path.end, { ...home, x: start.x, y: start.y })
    assert.equal(travel(path.end, 'retract', linked).duration, 0)
    assert.deepEqual(travel(path.end, 'home', linked).end, home)
  }
})

const offset = Object.freeze({ x: -33, y: -20, left: -7, right: -11, extension: -18 })
const projected = { rightZ: 'right', leftZ: 'left', extensionZ: 'extension', x: 'x', y: 'y' }

test('home filters the physical order against every subset, preserving independent slides and carriage', async () => {
  const e = new Engine(new Devices())
  const all = Object.keys(projected)
  for (let mask = 0; mask < 32; mask++) {
    const wanted = all.filter((_, i) => mask & (1 << i))
    const homeAxes = wanted.toReversed()
    const expected = { ...offset }
    if (!wanted.length) wanted.push(...all) // OT3API.home treats an empty list like no filter.
    for (const key of wanted) expected[projected[key]] = 0
    e.observe(0, offset)
    e.setManualTime(true)
    const pending = e.execute({ commandType: 'home', homeAxes })
    const order = []
    while (e.busy) {
      const current = e.progress.pose
      for (const [axis,key] of Object.entries(projected)) {
        if (current[key] !== offset[key] && !order.includes(key)) order.push(key)
        if (!wanted.includes(axis)) assert.equal(current[key], offset[key])
      }
      e.tick(8)
    }
    await pending
    assert.deepEqual(order, wanted.map(axis => projected[axis]))
    assert.deepEqual(e.pose, expected)
    assert.deepEqual(e.history.at(-1).params.axes, homeAxes)
    assert.equal(e.history.at(-1).motion.intent.kind, 'home')
  }
})

test('conditional home keeps a valid virtual pose but clears the source position reference', async () => {
  const e = new Engine(new Devices())
  e.observe(0, offset)
  e.setManualTime(true)
  const command = { commandType:'home', homeAxes:['leftZ'], skipIfMountPositionOk:'left' }
  await e.execute(command)
  assert.equal(e.locationRevision,1)
  assert.deepEqual(e.pose,offset)
  assert.equal(e.history.at(-1).motion,undefined)
  assert.deepEqual(e.history.at(-1).params,{axes:['leftZ'],skipIfMountPositionOk:'left'})
  await assert.rejects(e.execute({...command,skipIfMountPositionOk:'missing'}),{name:'InvalidMount'})
  assert.equal(e.locationRevision,1)
})

test('retractAxis is atomic across pause, cancel and skip and invalidates old targets even at rest', async () => {
  const e = new Engine(new Devices())
  e.setManualTime(true)
  for (const axis of ['leftZ','rightZ','extensionZ']) {
    e.observe(0, offset)
    const command = { commandType: 'retractAxis', axis }
    const rev = e.locationRevision
    const cancel = e.execute(command)
    e.tick(50)
    const partial = e.devices.pose
    assert.notDeepEqual(partial, offset)
    e.pause()
    e.tick(500)
    assert.deepEqual(e.devices.pose, partial)
    e.cancel()
    await assert.rejects(cancel, {name:'Cancelled'})
    assert.deepEqual(e.devices.pose, offset)
    assert.equal(e.locationRevision, rev)
    const skip = e.execute(command)
    e.skip()
    await skip
    assert.deepEqual(e.pose, {...offset, [projected[axis]]:0})
    assert.equal(e.locationRevision, rev + 1)
    assert.deepEqual(e.history.at(-1).motion.intent, {kind:'retract',reason:'explicit'})
    assert.deepEqual(e.history.at(-1).params,{axis})
    await e.execute(command)
    assert.equal(e.busy,false)
    assert.equal(e.locationRevision, rev + 2)
  }
})

test('unrecognized or malformed axis requests never become a full home', async () => {
  const e = new Engine(new Devices())
  e.observe(0, offset)
  for (const homeAxes of ['x',null,[null],['invalid'],['x','unknown'],new Array(3)]) {
    await assert.rejects(e.execute({commandType:'home',homeAxes}), {name:'InvalidHomeAxes'})
  }
  await assert.rejects(e.execute({commandType:'home',axes:{X:0}}), {name:'InvalidHomeAxes'})
  for (const axis of ['X','x',undefined,'unknown']) {
    await assert.rejects(e.execute({commandType:'retractAxis',axis}),{name:'UnsupportedAxis'})
  }
  assert.deepEqual(e.pose, offset)
  assert.equal(e.history.length,0)
  assert.equal(e.locationRevision,0)
})

test('selected right-only home does not split a linked visual bridge', () => {
  const start = {...offset,right:offset.left}
  const right = travel(start,'home',true,true,['rightZ'])
  assert.equal(right.duration,0)
  assert.deepEqual(right.end,start)
  const left = travel(start,'home',true,true,['leftZ'])
  for (let t=0; t<=left.duration; t+=5) assert.equal(left.at(t).left,left.at(t).right)
  assert.deepEqual(left.end,{...start,left:0,right:0})
})
