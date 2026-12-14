import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { doorPoses } from '../src/flex/visual/door.ts'
import { updateFixtures } from '../src/flex/visual/modules.ts'

// Sample from the split R6.21 device, in scene axes and millimetres.
// Keep the test independent of the local model bundle and WebGL.
function fixture() {
  const device = new T.Group()
  function part(name, position, angle = 0) {
    const node = new T.Group()
    node.name = name
    node.position.fromArray(position).multiplyScalar(0.001)
    node.rotation.x = T.MathUtils.degToRad(angle)
    device.add(node)
    return node
  }
  const top = -81.32221317
  const bottom = 146.95015943
  part('R12_ROOF_HINGE_MOVING_LEAVES', [232.212, 620.754, 89.454703], top)
  part('R12_MIDDLE_HINGE_UPPER_LEAVES_AND_PINS', [232.212, 621.373177, 85.397691], top)
  const hinge = part('R12_MIDDLE_HINGE_LOWER_LEAVES', [232.212, 589.688897, 292.993695], bottom)
  const upper = part('FRONT_DOOR_CLEAR_PC_UPPER', [232, 613.485277, 94.165936], top)
  const lower = part('FRONT_DOOR_CLEAR_PC_LOWER', [232, 597.875357, 295.391798], bottom)
  const pull = part('R12_FRONT_DOOR_PULL', [232.212, 593.12886, 290.75551], bottom)
  part('FLEX_INTERLOCK_BUSH', [278, -36, 81.54])
  const plunger = part('FLEX_INTERLOCK_PLUNGER', [278, -36, 84.24])
  return { device, upper, lower, hinge, pull, plunger, set: doorPoses(device) }
}

function check(node, mm, degrees) {
  const p = node.getWorldPosition(new T.Vector3()).multiplyScalar(1000)
  assert.ok(p.distanceTo(new T.Vector3(...mm)) < 0.001, node.name + ' ' + p.toArray())
  const q = node.getWorldQuaternion(new T.Quaternion())
  const expected = new T.Quaternion().setFromEuler(new T.Euler(T.MathUtils.degToRad(degrees), 0, 0))
  assert.ok(q.angleTo(expected) < 1e-6, node.name)
}

test('前窗反复开关保持 R12 原动画端点，上下板闭合时同深', () => {
  const { upper, lower, hinge, pull, plunger, set } = fixture()
  for (const open of [false, true, true, false, false, true, false]) {
    set(open)
    if (open) {
      check(upper, [232, 613.7133, 94.5004], -84)
      check(lower, [232, 607.6229, 295.7593], 141)
      check(hinge, [232.212, 599.232, 294.2228], 141)
      check(pull, [232.212, 602.4214, 291.64], 141)
    } else {
      check(upper, [232, 615, 82.98], 0)
      check(lower, [232, 409.304, 82.98], 0)
      check(hinge, [232.212, 414.858, 89.4547], 0)
      check(pull, [232.212, 410.754, 89.4547], 0)
    }
    assert.equal(plunger.position.z, open ? 0.08424 : 0.08154)
  }
})

test('双铰链运动时上铰链中心固定，中间铰链随上扇转动，多轮反转不漂移', () => {
  const { device, upper, lower, hinge, set } = fixture()
  const roof = device.getObjectByName('R12_ROOF_HINGE_MOVING_LEAVES')
  const midpoint = []
  for (let i = 0; i < 6; i++) {
    for (const t of [0, 0.15, 0.34, 0.5, 0.7, 0.86, 1, 0.86, 0.7, 0.5, 0.34, 0.15]) {
      set(t)
      assert.ok(roof.position.distanceTo(new T.Vector3(0.232212, 0.620754, 0.089454703)) < 1e-7)
      assert.ok(Math.abs(hinge.position.distanceTo(roof.position) - 0.205896) < 1e-6)
      if (t === 0.5) {
        check(upper, [232, 612.23356, 87.89508], -38)
        check(lower, [232, 454.19199, 223.5763], -109)
        midpoint.push(lower.position.toArray())
      }
    }
  }
  for (const p of midpoint) assert.deepEqual(p, midpoint[0])
})

test('废料槽半板使用 R03 闭合定位并跟随下扇，拆卸后恢复原板及拉手', () => {
  const { device, upper, lower, pull, set } = fixture()
  const mount = new T.Group()
  mount.position.x = 0.328
  const panel = new T.Group()
  panel.name = 'mod-front'
  mount.add(panel)
  const groups = new Map([['D3', mount]])
  for (const open of [true, false, true]) {
    set(open)
    updateFixtures(device, new T.Group(), new Map(), { D3: 'chute' }, groups)
    assert.ok(upper.visible && !lower.visible && !pull.visible)
    if (open) check(panel, [142.212, 602.4205, 291.6404], 141)
    else check(panel, [142.212, 410.755, 89.455], 0)
  }
  updateFixtures(device, new T.Group(), new Map(), {}, new Map())
  assert.ok(upper.visible && lower.visible && pull.visible)
})
