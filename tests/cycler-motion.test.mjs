import assert from 'node:assert/strict'
import test from 'node:test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OBB } from 'three/addons/math/OBB.js'
import hardware from '../src/flex/data/hardware.json' with { type: 'json' }
import { buildModule } from '../src/flex/visual/modules.ts'
import { prepareInstallMotion } from '../src/flex/visual/installMotion.ts'

const file = (id) => new URL('../public/models/local/' + id + '.glb', import.meta.url)
const assets = ['mod-cycler', 'col1', 'cover', 'device', 'gantry', 'rack', 'lid']
const skip = assets.every((id) => existsSync(file(id))) ? false : '需要本地机身、热循环模块、后盖及邻位 GLB'
async function load(id) {
  const loader = new GLTFLoader().register(() => ({
    name: 'NO_TEXTURES',
    loadTexture: () => Promise.resolve(null),
  }))
  const result = await loader.parseAsync(new Uint8Array(await readFile(file(id))).buffer, '')
  result.scene.animations = result.animations
  result.scene.updateMatrixWorld(true)
  return result.scene
}

const bounds = (object) => new Box3().setFromObject(object, true)
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, actual + ' ≠ ' + expected)
function sameMatrix(a, b) {
  a.elements.forEach((value, i) => close(value, b.elements[i]))
}

// Slice against a fixed X plane. The cycler shifts sideways as it rolls,
// so the section through its tray must be recomputed as X changes.
function sectionAt(group, pattern) {
  const triangles = []
  group.traverseVisible((mesh) => {
    if (!mesh.isMesh || !pattern.test(mesh.name)) return
    const { index, attributes } = mesh.geometry
    const xyz = attributes.position
    const points = Array.from({ length: xyz.count }, (_, i) =>
      new Vector3().fromBufferAttribute(xyz, i).applyMatrix4(mesh.matrixWorld),
    )
    const vertex = (i) => points[index ? index.getX(i) : i]
    for (let i = 0; i < (index?.count ?? xyz.count); i += 3) {
      const vertices = [vertex(i), vertex(i + 1), vertex(i + 2)]
      const xs = vertices.map((p) => p.x)
      triangles.push({ vertices, min: Math.min(...xs), max: Math.max(...xs) })
    }
  })
  const cache = new Map()
  return (x) => {
    if (cache.has(x)) return cache.get(x)
    const lines = []
    for (const { vertices, min, max } of triangles) {
      if (x < min || x > max) continue
      const ends = []
      for (let j = 0; j < 3; j++) {
        const a = vertices[j],
          b = vertices[(j + 1) % 3]
        if (a.x > x !== b.x > x) ends.push(a.clone().lerp(b, (x - a.x) / (b.x - a.x)))
      }
      if (ends.length === 2) lines.push(ends)
    }
    cache.set(x, lines)
    return lines
  }
}
function side(a, b, p) {
  return (b.z - a.z) * (p.y - a.y) - (b.y - a.y) * (p.z - a.z)
}
function crosses(a, b, [c, d]) {
  return side(a, b, c) * side(a, b, d) < -1e-20 && side(c, d, a) * side(c, d, b) < -1e-20
}

test('热循环模块双位拆装、后盖、刚性风道、接头和开盖终态', { skip }, async () => {
  const [source, tile, cover, device, gantry, rack, lid] = await Promise.all(assets.map(load))
  const files = new Map([['mod-cycler', source]])
  const module = buildModule('cycler', 'B1', files)
  const rearTile = tile.clone()
  const offsetZ = (id) => (hardware.mounts.B1[1] - hardware.mounts[id][1]) / 1000
  rearTile.position.z = offsetZ('A1')
  device.position.z = cover.position.z = offsetZ('D1')
  device.updateMatrixWorld(true)
  gantry.position.z = offsetZ('gantry')
  lid.position.y = hardware.lidMm[2] / 1000
  rack.add(lid)
  rack.position.z = offsetZ('C1')
  const obstacles = [rack, gantry].map((node) => bounds(node).expandByScalar(0.002))
  let preview
  const mount = (group) => {
    preview = group
    return () => {
      preview = undefined
    }
  }
  const { sample, dispose } = await prepareInstallMotion(
    { installPreview: () => ({ tile, rearTile, cover, module, mount }) },
    'B1',
    'cycler',
  )
  sample('loosen', 0)
  const get = (name) => preview.getObjectByName(name)
  const tool = get('Install.HexDriver')
  const screws = preview.children.filter((n) => n.name.startsWith('DECK_INSTALL_SCREW_'))
  const plates = [tile, rearTile, cover]
  const home = preview.children.map((node) => [node, node.visible, node.matrixWorld.clone()])
  assert.equal(screws.length, 6)
  assert.ok(plates.every((node) => node.visible) && !module.visible)
  const engaged = (screw) => {
    assert.ok(tool.visible && screw.visible)
    close(tool.position.x, screw.position.x)
    close(tool.position.z, screw.position.z)
    close(screw.position.y - tool.position.y, 0.00345)
    close(new Vector3(0, 1, 0).transformDirection(tool.matrixWorld).y, 1)
  }
  for (let i = 0; i < 6; i++) {
    sample('loosen', (i + 0.34) / 5.8)
    engaged(screws[i])
    close(tool.position.z, [-0.043, -0.15, -0.24325][Math.floor(i / 2)])
  }
  sample('lift', 0)
  assert.ok(screws.every((s) => !s.visible) && !tool.visible)
  sample('lift', 0.4)
  assert.ok(tile.position.y > rearTile.position.y && rearTile.position.y > cover.position.y)
  sample('tighten', 0)
  assert.ok(plates.every((node) => !node.visible) && module.visible)
  assert.ok(bounds(module).max.y < 0.073)
  const duct = get('CADDY_REAR_EXHAUST_DUCT_MESH_1')
  const rigid = [duct, get('CADDY_LIFT_HANDLE_01_MESH'), get('CADDY_LIFT_HANDLE_02_MESH')].map((node) => [
    node,
    node.matrixWorld.clone(),
  ])
  const shapes = []
  module.traverseVisible((mesh) => {
    if (mesh.isMesh) shapes.push(new OBB().fromBox3(bounds(mesh)))
  })
  const frame = sectionAt(device, /R124_DECK|FLEX_BODY_MESH_-_detail_mesh$|DECK_TOP_SURROUND/)
  const tray = sectionAt(module, /CADDY_BASE_TRAY|CADDY_REAR_EXHAUST/)
  const cuts = [0.0413, 0.1083, 0.1345].map((x) => [
    x,
    frame(x).filter(([a, b]) => Math.min(a.y, b.y) < 0.001),
  ])
  assert.ok(cuts.every(([x, lines]) => lines.length && tray(x).length))

  sample('connect', 1)
  const sockets = [
    ['Install.USB-B', [-0.0414, -0.05385, -0.1602]],
    ['Install.DIN', [-0.052, -0.0573, -0.132]],
  ]
  for (const [name, at] of sockets) {
    const plug = get(name).children[0]
    assert.ok(plug.parent.visible)
    const local = module.matrixWorld.clone().invert().multiply(plug.matrixWorld)
    close(new Vector3().setFromMatrixPosition(local).distanceTo(new Vector3(...at)), 0)
    rigid.push([plug, local])
  }
  for (let i = 0; i <= 80; i++) {
    sample('seat', i / 80)
    const pose = module.matrixWorld
    if (i === 20) assert.ok(bounds(duct).min.y < 0 && bounds(get('CADDY_BASE_TRAY_MESH_2')).min.y > 0)
    for (const [node, local] of rigid)
      if (node.parent.visible) sameMatrix(node.matrixWorld, pose.clone().multiply(local))
    for (const shape of shapes) {
      const moved = shape.clone().applyMatrix4(pose)
      moved.center.copy(shape.center).applyMatrix4(pose)
      assert.ok(!obstacles.some((box) => moved.intersectsBox3(box)), 'C1 / gantry @ ' + i)
    }
    for (const [x, walls] of cuts) {
      for (const [p, q] of tray(x - module.position.x)) {
        const a = p.clone().applyMatrix4(pose),
          b = q.clone().applyMatrix4(pose)
        assert.ok(!walls.some((line) => crosses(a, b, line)), 'rail @ ' + x + ' frame ' + i)
      }
    }
  }
  for (const i of [1, 0]) {
    sample('tighten', 0.7 * (1 - (i + 0.34) / 1.8))
    engaged(screws[i])
    const handle = get('CADDY_LIFT_HANDLE_0' + (i + 1) + '_MESH')
    assert.ok(bounds(handle).max.z < bounds(screws[i]).min.z)
    assert.ok(screws.slice(2).every((s) => !s.visible))
  }
  sample('tighten', 0.35)
  assert.ok(tool.visible && bounds(tool).min.y > bounds(module).max.y)
  sample('tighten', 1)
  const installed = buildModule('cycler', 'B1', files)
  installed.updateMatrixWorld(true)
  assert.ok(bounds(module).max.y > 0.22 && screws.every((s) => !s.visible))
  const clip = source.animations.find((clip) => clip.name === 'R10_TC_Lid_Open')
  for (const track of clip.tracks) {
    const name = track.name.split('.')[0]
    sameMatrix(get(name).matrixWorld, installed.getObjectByName(name).matrixWorld)
  }
  for (const side of ['LEFT', 'RIGHT']) assert.ok(get('TC2_B1_DECK_SOCKET_HEAD_' + side).visible)
  sample('tighten', 0)
  assert.ok(bounds(module).max.y < 0.073)
  sample('loosen', 0)
  for (const [node, visible, matrix] of home) {
    assert.equal(node.visible, visible)
    sameMatrix(node.matrixWorld, matrix)
  }
  dispose()
  assert.equal(preview, undefined)
})
