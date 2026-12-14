import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { Box3, Group, Line3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OBB } from 'three/addons/math/OBB.js'
import hardware from '../src/flex/data/hardware.json' with { type: 'json' }
import { buildModule } from '../src/flex/visual/modules.ts'
import { prepareInstallMotion } from '../src/flex/visual/installMotion.ts'

const file = (id) => new URL('../public/models/local/' + id + '.glb', import.meta.url)
const assets = ['mod-temperature', 'col1', 'col3', 'device', 'rack', 'lid']
const skip = assets.every((id) => existsSync(file(id))) ? false : '需要本地机身、托架及邻位耗材 GLB'
async function load(id) {
  const loader = new GLTFLoader().register(() => ({
    name: 'NO_TEXTURES',
    loadTexture: () => Promise.resolve(null),
  }))
  const result = await loader.parseAsync(new Uint8Array(await readFile(file(id))).buffer, '')
  result.scene.updateMatrixWorld(true)
  return result.scene
}

const bounds = (object) => new Box3().setFromObject(object, true)
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' ≠ ' + expected)
function sameMatrix(a, b) {
  a.elements.forEach((value, i) => close(value, b.elements[i]))
}

// The assembly rolls about Z, so a transverse section stays in the same
// plane through the entire motion. Intersect the actual exported triangles
// with that plane, retaining the concave profile of the exhaust and rails.
function section(group, z) {
  const lines = []
  group.traverseVisible((mesh) => {
    if (!mesh.isMesh) return
    const { index, attributes } = mesh.geometry
    const xyz = attributes.position
    const points = Array.from({ length: xyz.count }, (_, i) =>
      new Vector3().fromBufferAttribute(xyz, i).applyMatrix4(mesh.matrixWorld),
    )
    const vertex = (i) => points[index ? index.getX(i) : i]
    for (let i = 0; i < (index?.count ?? xyz.count); i += 3) {
      const ends = []
      for (let j = 0; j < 3; j++) {
        const a = vertex(i + j)
        const b = vertex(i + ((j + 1) % 3))
        if (a.z > z !== b.z > z) ends.push(a.clone().lerp(b, (z - a.z) / (b.z - a.z)))
      }
      if (ends.length === 2) lines.push(new Line3(...ends))
    }
  })
  return lines
}
function side(a, b, p) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
}
function crosses({ start: a, end: b }, { start: c, end: d }) {
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

test('八个温控模块位置的刚性提耳、垂直进刀、风道先入、邻位及装配终态', { skip }, async () => {
  const [source, left, right, device, rack, lid] = await Promise.all(assets.map(load))
  const files = new Map([['mod-temperature', source]])
  const original = bounds(source.getObjectByName('CADDY_OUTBOARD_LIFT_HANDLE_MESH'))
  lid.position.y = hardware.lidMm[2] / 1000
  rack.add(lid)
  for (const slot of ['A1', 'A3', 'B1', 'B3', 'C1', 'C3', 'D1', 'D3']) {
    const [x, y, z] = hardware.mounts[slot]
    const anchor = new Group()
    anchor.position.set(x / 1000, z / 1000, -y / 1000)
    anchor.updateMatrixWorld()
    const tile = (slot.endsWith('1') ? left : right).clone()
    const module = buildModule('temperature', slot, files)
    const mount = (group) => {
      anchor.add(group)
      return () => group.removeFromParent()
    }
    const motion = await prepareInstallMotion({ installPreview: () => ({ tile, module, mount }) }, slot)
    motion.sample('tighten', 1)
    const get = (name) => anchor.getObjectByName(name)
    const carrier = get('mod-temperature')
    const inverse = carrier.matrixWorld.clone().invert()
    const tray = bounds(get('CADDY_BASE_TRAY_MESH')).applyMatrix4(inverse)
    const duct = get('CADDY_EXHAUST_DUCT_MESH')
    const bars = ['INBOARD', 'OUTBOARD'].map((side) => get('CADDY_' + side + '_LIFT_HANDLE_MESH'))
    const screws = ['LEFT', 'RIGHT'].map((side) => get('DECK_INSTALL_SCREW_' + side))
    const rigid = [duct, ...bars].map((node) => [node, inverse.clone().multiply(node.matrixWorld)])
    const installed = buildModule('temperature', slot, files)
    anchor.add(installed)
    installed.updateMatrixWorld()
    for (const [node] of rigid)
      sameMatrix(node.matrixWorld, installed.getObjectByName(node.name).matrixWorld)
    anchor.remove(installed)

    // Check the full swept diameter of the screw head as it passes the bar,
    // including the interval where the driver is not yet touching the tray.
    for (const bar of bars) {
      const box = bounds(bar)
      close(box.max.x - box.min.x, 0.0048)
      const barX = bar.getWorldPosition(new Vector3()).x
      const distance = Math.min(...screws.map((s) => Math.abs(s.getWorldPosition(new Vector3()).x - barX)))
      close(distance, 0.007)
      const headRadius = bounds(screws[0]).getSize(new Vector3()).x / 2
      assert.ok(distance - headRadius - (box.max.x - box.min.x) / 2 > 0.0005)
    }

    rack.position.set(hardware.mounts[slot[0] + '2'][0] / 1000, 0, -y / 1000)
    const neighbor = bounds(rack).expandByScalar(0.003)
    const plane = anchor.position.z - 0.04301
    const frame = section(device, plane).filter((l) => Math.min(l.start.y, l.end.y) < 0.001)
    const exhaust = section(duct, plane).map((l) => l.applyMatrix4(inverse))
    assert.ok(frame.length && exhaust.length)
    motion.sample('connect', 1)
    assert.ok(bounds(duct).min.y > 0.04)
    const sockets = ['Install.DIN', 'Install.USB-B'].map((name) => {
      const plug = get(name).children[0]
      return [plug, carrier.matrixWorld.clone().invert().multiply(plug.matrixWorld)]
    })
    for (let i = 0; i <= 80; i++) {
      motion.sample('seat', i / 80)
      const pose = carrier.matrixWorld
      const check = slot + ' @ ' + i + '/80'
      for (const [node, local] of [...rigid, ...sockets]) {
        if (node.parent.visible) sameMatrix(node.matrixWorld, pose.clone().multiply(local))
      }
      // OBB.applyMatrix4 applies only translation to the center. The tray
      // is offset from the tilt pivot, so rotate that offset as well.
      const box = new OBB().fromBox3(tray).applyMatrix4(pose)
      tray.getCenter(box.center).applyMatrix4(pose)
      assert.ok(!box.intersectsBox3(neighbor), check)
      for (const line of exhaust) {
        const edge = line.clone().applyMatrix4(pose)
        assert.ok(!frame.some((wall) => crosses(edge, wall)), check)
      }
      if (i === 24) {
        assert.ok(bounds(duct).min.y < 0 && bounds(get('CADDY_BASE_TRAY_MESH')).min.y > 0)
        assert.ok(new Vector3(1, 0, 0).transformDirection(pose).y > 0.5)
      }
    }
    sameMatrix(carrier.matrixWorld, inverse.invert())
    const tool = get('Install.HexDriver')
    const vertical = new Vector3(0, 1, 0)
    for (let i = 0; i <= 100; i++) {
      motion.sample('tighten', i / 100)
      for (const [node, local] of rigid)
        sameMatrix(node.matrixWorld, carrier.matrixWorld.clone().multiply(local))
      const tip = tool.getWorldPosition(new Vector3())
      if (!tool.visible || tip.y > 0.032) continue
      close(vertical.clone().transformDirection(tool.matrixWorld).dot(vertical), 1)
      assert.ok(screws.some((s) => Math.abs(s.getWorldPosition(new Vector3()).x - tip.x) < 1e-6))
    }
    motion.dispose()
  }
  assert.ok(original.equals(bounds(source.getObjectByName('CADDY_OUTBOARD_LIFT_HANDLE_MESH'))))
})
