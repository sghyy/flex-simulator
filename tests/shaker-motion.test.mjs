import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { Box3, DoubleSide, Group, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hardware from '../src/flex/data/hardware.json' with { type: 'json' }
import { prepareInstallMotion } from '../src/flex/visual/installMotion.ts'
import { buildModule } from '../src/flex/visual/modules.ts'

const file = (name) => new URL('../public/models/local/' + name + '.glb', import.meta.url)
const assets = ['mod-shaker', 'col1', 'col3', 'device']
const skip = assets.every((name) => existsSync(file(name))) ? false : '需要本地机身、甲板及加热振荡模块 GLB'
async function load(name) {
  const loader = new GLTFLoader().register(() => ({
    name: 'NO_TEXTURES',
    loadTexture: () => Promise.resolve(null),
  }))
  const data = await readFile(file(name))
  const { scene } = await loader.parseAsync(new Uint8Array(data).buffer, '')
  scene.updateMatrixWorld(true)
  return scene
}

const box = (node) => new Box3().setFromObject(node, true)
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, a + ' ≠ ' + b)
const up = new Vector3(0, 1, 0)

test('加热振荡模块在八个甲板位的双接头、内侧先入、垂直进刀及反向拆卸', { skip }, async () => {
  const [source, left, right, device] = await Promise.all(assets.map(load))
  const files = new Map([['mod-shaker', source]])
  const rails = []
  device.traverseVisible((mesh) => {
    if (mesh.isMesh && mesh.name.startsWith('R124_DECK_UNDERFRAME')) {
      mesh.material.side = DoubleSide
      rails.push(mesh)
    }
  })
  const original = box(source.getObjectByName('CADDY_LOWER_TRAY_MESH'))
  for (const slot of hardware.fixtures.shaker.slots) {
    const [x, y, z] = hardware.mounts[slot]
    const anchor = new Group()
    anchor.position.set(x / 1000, z / 1000, -y / 1000)
    const fixed = buildModule('shaker', slot, files)
    anchor.add(fixed)
    anchor.updateMatrixWorld(true)
    const final = fixed.getObjectByName('mod-shaker').matrixWorld.clone()
    const local = final.clone().invert()
    anchor.remove(fixed)
    const tile = (slot.endsWith('1') ? left : right).clone()
    const module = buildModule('shaker', slot, files)
    const mount = (preview) => {
      anchor.add(preview)
      return () => preview.removeFromParent()
    }
    const machine = { installPreview: () => ({ tile, module, mount }) }
    const motion = await prepareInstallMotion(machine, slot, 'shaker')
    const get = (name) => anchor.getObjectByName(name)
    motion.sample('tighten', 1)
    const carrier = get('mod-shaker')
    const tray = get('CADDY_LOWER_TRAY_MESH')
    const handle = get('CADDY_LIFT_HANDLE_MESH')
    const grip = local.clone().multiply(handle.matrixWorld)
    const inner = new Vector3(1, 0, 0).transformDirection(final)
    // Measure the two opposing faces directly on the GLBs. A vertical drop
    // would fail here even though the fully seated position fits.
    const origin = new Vector3(0, -0.007, -0.043).applyMatrix4(final)
    const rail = new Raycaster(origin, inner).intersectObjects(rails)[0].point.applyMatrix4(local)
    const probe = new Vector3(0.155, -0.051, -0.043).applyMatrix4(final)
    const edge = new Raycaster(probe, inner.clone().negate())
      .intersectObject(tray)[0]
      .point.applyMatrix4(local)
    assert.ok(edge.x - rail.x > 0.002)
    assert.ok(box(tray).getSize(new Vector3()).z < 0.096)
    const a = get('CADDY_DECK_SOCKET_HEADS_R12')
    const b = get('CADDY_DECK_SCREW_POSX_OPTIONAL')
    const seats = [a, b].map((s) => box(s).getCenter(new Vector3()))
    assert.ok(a.visible && b.visible)
    motion.sample('connect', 1)
    const connections = [
      ['Install.DIN', 'POWER_CONNECTOR_BEZEL_MESH'],
      ['Install.USB-B', 'USB_SOCKET_RIM_MESH'],
    ].map(([name, rim]) => {
      const cable = get(name)
      assert.ok(cable.visible)
      const socket = box(get(rim)).getCenter(new Vector3())
      const tip = cable.children[0].getWorldPosition(new Vector3())
      near(socket.y, tip.y, 0.00005)
      near(socket.z, tip.z, 0.00005)
      near(tip.x, inner.x > 0 ? box(get(rim)).min.x : box(get(rim)).max.x, 0.00015)
      return [cable, carrier.matrixWorld.clone().invert().multiply(cable.children[0].matrixWorld)]
    })
    let crossings = 0
    for (let i = 0; i <= 100; i++) {
      motion.sample('seat', i / 100)
      const inverse = carrier.matrixWorld.clone().invert()
      const side = edge.clone().applyMatrix4(carrier.matrixWorld).applyMatrix4(local)
      if (side.y < -0.0062 && side.y > -0.0152) {
        crossings++
        assert.ok(side.x < rail.x - 0.001, slot + ' tray intersects deck boss')
      }
      const handles = inverse.clone().multiply(handle.matrixWorld)
      grip.elements.forEach((v, j) => near(handles.elements[j], v))
      for (const [cable, reference] of connections) {
        if (!cable.visible) continue
        const m = inverse.clone().multiply(cable.children[0].matrixWorld)
        reference.elements.forEach((v, j) => near(m.elements[j], v))
      }
      assert.ok(!a.visible && !b.visible)
    }
    assert.ok(crossings > 0)
    const tool = get('Install.HexDriver')
    for (const t of [0.2, 0.8]) {
      motion.sample('tighten', t)
      const p = tool.getWorldPosition(new Vector3())
      near(up.clone().transformDirection(tool.matrixWorld).dot(up), 1)
      assert.ok(seats.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < 1e-6))
      assert.ok(!box(tool).intersectsBox(box(handle)))
    }
    motion.sample('tighten', 1)
    final.elements.forEach((v, i) => near(carrier.matrixWorld.elements[i], v))
    assert.ok(a.visible && b.visible && !tool.visible && !tile.visible)
    for (const step of ['tighten', 'seat', 'connect', 'align', 'lift', 'loosen']) motion.sample(step, 0)
    assert.ok(tile.visible && !module.visible && !tool.visible)
    assert.ok(connections.every(([cable]) => !cable.visible))
    motion.dispose()
    assert.equal(anchor.children.length, 0)
  }
  assert.ok(original.equals(box(source.getObjectByName('CADDY_LOWER_TRAY_MESH'))))
})
