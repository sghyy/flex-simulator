import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Group, Matrix4, Raycaster, Vector3 } from 'three'
import { benchOrigin, furniture } from '../src/world/worktop.ts'
import { hexDriver } from '../src/flex/visual/installProps.ts'
import { spots } from '../src/bench/layout.ts'

function fixture() {
  const room = new Group()
  room.position.copy(benchOrigin)
  const drawer = furniture(room, false)
  return { room, drawer }
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' vs ' + b)
const at = (point, x, y, z) => near(point.distanceTo(new Vector3(x, y, z)), 0)

test('tool drawer is exclusive to the lab, clamps to its actual runner stroke and reports world-space bounds', () => {
  const gallery = new Group()
  assert.equal(furniture(gallery, true), undefined)
  assert.equal(gallery.getObjectByName('Tool drawer'), undefined)
  const { drawer } = fixture()
  const slide = drawer.root.getObjectByName('Tool drawer')
  for (const [input, t] of [
    [-5, 0],
    [0.1, 0.1],
    [0.6, 0.6],
    [1, 1],
    [2, 1],
    [0.5, 0.5],
    [0, 0],
    [NaN, 0],
  ]) {
    drawer.setOpen(input)
    assert.equal(drawer.openness, t)
    at(drawer.handle(), -1.2405, -0.276, 0.107 + 0.32 * t)
    at(drawer.tray(), -1.1965, -0.294, -0.034 + 0.32 * t)
    at(drawer.pad(), -0.521, -0.137, -0.019)
    const { left, right, back, front } = drawer.clearance
    const bounds = new Box3().setFromObject(slide, true)
    near(left, bounds.min.x)
    near(right, bounds.max.x)
    near(front, bounds.max.z)
    near(back, 0.066)
  }
})

test('solid worktop hides the closed tray, then exposes it through the cabinet opening', () => {
  const { room, drawer } = fixture()
  const top = new Vector3(0, 1, 0)
  const ray = new Raycaster()
  for (const isOpen of [false, true]) {
    drawer.setOpen(Number(isOpen))
    room.updateMatrixWorld(true)
    const p = drawer.tray()
    ray.set(p.clone().add(top), top.clone().negate())
    const first = ray.intersectObject(room, true).find((hit) => !hit.object.material.transparent)
    if (isOpen) {
      near(first.point.y, p.y - 0.0115)
      assert.equal(first.object.parent.name, 'Hex tray')
    } else {
      near(first.point.y, benchOrigin.y - 0.0005)
      assert.equal(first.object.parent, room)
    }
  }
  // With the drawer open, a horizontal ray just above the divider can
  // see the back of the well. No solid island volume remains in the slot.
  ray.set(new Vector3(-1.24, benchOrigin.y - 0.096, 0.24), new Vector3(0, 0, -1))
  const back = ray.intersectObject(room, true)[0]
  assert.ok(back.point.z < -0.37)
})

test('both cradles accommodate the actual tool and the pad clears every stocked place', () => {
  const { room, drawer } = fixture()
  drawer.setOpen(1)
  room.updateMatrixWorld(true)
  const tool = hexDriver()
  const normal = new Vector3(0, 1, 0)
  tool.quaternion.setFromRotationMatrix(
    new Matrix4().makeBasis(new Vector3(0, 0, 1), new Vector3(1, 0, 0), normal),
  )
  for (const [name, p] of [
    ['tray', drawer.tray()],
    ['pad', drawer.pad()],
  ]) {
    const rest = room.getObjectByName('Hex ' + name)
    tool.position.copy(p).add(new Vector3(-0.133, 0, 0))
    tool.updateMatrixWorld(true)
    const bounds = new Box3().setFromObject(tool, true)
    const base = rest.getWorldPosition(new Vector3())
    near(p.x - base.x, 0.044)
    near(bounds.max.x - bounds.min.x, 0.179)
    assert.ok(bounds.min.x > base.x - 0.13 && bounds.max.x < base.x + 0.13)
    // Less than 0.1 mm between the rounded grip and the rubber base.
    assert.ok(Math.abs(bounds.min.y - (base.y - 0.0115)) < 0.0001)
    const sample = new Raycaster()
    sample.layers.enable(1)
    for (const x of [-0.062, -0.006, 0.066]) {
      sample.set(new Vector3(base.x + x, base.y + 0.075, base.z), normal.clone().negate())
      const surface = sample.intersectObject(rest, true).find((hit) => !hit.object.material.transparent)
      sample.set(new Vector3(base.x + x, base.y - 0.075, base.z), normal)
      const bottom = sample.intersectObject(tool, true)[0]
      const gap = bottom.point.y - surface.point.y
      assert.ok(gap >= -0.0001 && gap <= 0.00065, name + ' seat ' + x + ' gap ' + gap)
    }
  }
  const pad = room.getObjectByName('Hex pad').getWorldPosition(new Vector3()).sub(benchOrigin)
  for (const spot of spots('lab')) {
    assert.ok(
      Math.abs(pad.x * 1000 - spot.x) > 130 + spot.w / 2 ||
        Math.abs(pad.z * 1000 - spot.z) > 40 + spot.h / 2,
    )
  }
})

test('highlight and hand-off shadows affect just one part and never move the assembly', () => {
  const { drawer } = fixture()
  drawer.setOpen(1)
  for (const kind of ['tray', 'handle', 'pad', undefined]) {
    const held = kind === 'handle' ? undefined : kind
    drawer.highlight(kind)
    drawer.setTool(held)
    let lit = 0
    drawer.root.traverse((mesh) => {
      if (mesh.material?.emissive?.getHex()) lit++
      if (mesh.material?.vertexColors && mesh.parent.name.startsWith('Hex '))
        assert.equal(mesh.visible, mesh.parent.name === 'Hex ' + held)
    })
    assert.equal(lit, kind ? 1 : 0)
    at(drawer.tray(), -1.1965, -0.294, 0.286)
  }
})
