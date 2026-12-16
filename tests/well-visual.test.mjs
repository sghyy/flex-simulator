import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { Box3, Ray, Triangle, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Flex } from '../src/flex/api/flex.ts'
import { wares } from '../src/flex/runtime/assembly.ts'
import { createProtocolRun } from '../src/flex/runtime/protocolRun.ts'
import { ejectorRiseMm } from '../src/flex/data/tipFit.ts'
import spatial from '../src/flex/data/spatial.json' with { type: 'json' }
import art from '../data/visual/well-openings.json' with { type: 'json' }

const xyz = ([x, y, z]) => new Vector3(x, z, -y).multiplyScalar(0.001)
const loader = new GLTFLoader().register(() => ({
  name: 'NO_TEXTURES',
  loadTexture: () => Promise.resolve(null),
}))

async function model(key) {
  const path = '../public/models/local/' + (wares.get(key)?.model ?? key) + '.glb'
  const bytes = await readFile(new URL(path, import.meta.url))
  const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
  scene.updateMatrixWorld(true)
  const faces = []
  scene.traverse((mesh) => {
    if (!mesh.isMesh) return
    const {
      index,
      attributes: { position },
    } = mesh.geometry
    const vertices = Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld),
    )
    const point = (i) => vertices[index ? index.getX(i) : i]
    for (let i = 0; i < (index?.count ?? vertices.length); i += 3)
      faces.push(new Triangle(point(i), point(i + 1), point(i + 2)))
  })
  return { faces, box: new Box3().setFromObject(scene, true) }
}

// Clip the actual tapered GLB triangles at the visible lip. The box around
// this fragment sweeps the whole final downward motion, not just its end.
function fragment(shell) {
  const box = new Box3()
  const rim = shell.box.min.y + art.occludedFraction * shell.box.getSize(new Vector3()).y
  for (const { a, b, c } of shell.faces) {
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (p.y <= rim) box.expandByPoint(p)
      if (p.y <= rim !== q.y <= rim) box.expandByPoint(p.clone().lerp(q, (rim - p.y) / (q.y - p.y)))
    }
  }
  assert.ok(!box.isEmpty())
  return box
}

const shell = await model('tip-' + art.shell)
const inset = fragment(shell)
const displays = new Map()
for (const name of [...art.plates, art.trough]) displays.set(name, await model(name))

test('all 204 artwork markers have an open rim, solid bottom and unobstructed tip silhouette', () => {
  let verified = 0
  for (const [name, { faces, box }] of displays) {
    const def = spatial.definitions[name]
    assert.ok(Math.abs(box.max.y - xyz(def.size).y) < 1e-8)
    const span = name === art.trough ? (def.size[1] * 0.001 * art.centralSpanFraction) / 2 : 0
    for (const [id, x, y] of def.wells) {
      const place = xyz([x, y, 0])
      place.y = box.max.y - inset.max.y
      const swept = inset.clone().translate(place)
      swept.min.z -= span
      swept.max.z += span
      const label = name + ' ' + id
      const center = swept.getCenter(new Vector3())
      const down = new Ray(center, new Vector3(0, -1, 0))
      const hit = new Vector3()
      // A point outside the model would also clear all faces. A real
      // recess must have a floor below and a wall on either side.
      const hits = (ray) => faces.some(({ a, b, c }) => ray.intersectTriangle(a, b, c, false, hit))
      assert.ok(hits(down) && hit.y < swept.min.y, label)
      for (const sign of [-1, 1]) assert.ok(hits(new Ray(center, new Vector3(sign, 0, 0))), label)
      for (const face of faces) {
        if (face.a.y < swept.min.y && face.b.y < swept.min.y && face.c.y < swept.min.y) continue
        if (
          Math.min(face.a.x, face.b.x, face.c.x) > swept.max.x ||
          Math.max(face.a.x, face.b.x, face.c.x) < swept.min.x
        )
          continue
        if (swept.intersectsTriangle(face)) assert.fail('Mesh blocks the opening: ' + label)
      }
      verified++
    }
  }
  assert.equal(verified, 204)
})

// Prove a blocked view using triangle-edge intersections on the *empty*
// neighbouring rack, independent of the runtime clearance bands.
function pierces(tool, translation, rack) {
  const edge = new Ray()
  const point = new Vector3()
  const bounds = tool.box.clone().translate(translation)
  const rackFaces = rack.faces.filter((f) => bounds.intersectsTriangle(f))
  for (const f of tool.faces) {
    const moved = f.clone()
    for (const v of [moved.a, moved.b, moved.c]) v.add(translation)
    if (!rack.box.intersectsTriangle(moved)) continue
    for (const [a, b] of [
      [moved.a, moved.b],
      [moved.b, moved.c],
      [moved.c, moved.a],
    ]) {
      edge.origin.copy(a)
      edge.direction.subVectors(b, a).normalize()
      if (
        rackFaces.some(
          (t) =>
            edge.intersectTriangle(t.a, t.b, t.c, false, point) &&
            point.distanceToSquared(a) < a.distanceToSquared(b),
        )
      )
        return true
    }
  }
  return false
}

test('the default presentation accounts for every shell, including genuine neighbour occlusions', async () => {
  const flex = new Flex({})
  const { engine } = flex
  const { devices } = engine
  const { read, act, tick } = createProtocolRun(flex)
  const send = (type) => act({ type })
  engine.setManualTime(true)
  await send('analyze')
  await send('apply')
  await send('play')
  const [body, ejector, rack] = await Promise.all(['eight1000', 'ejector8', 'rack'].map(model))
  const labels = []
  let inside = 0,
    blocked = 0
  for (let step = 0; step < read().steps.length * 3; step++) {
    await new Promise((resolve) => setImmediate(resolve))
    if (read().phase === 'waiting') await send('resume')
    else if (engine.busy) {
      if (engine.command === 'moveToWell') {
        const { command } = flex.runSession.history.at(-1)
        for (let i = 0; i < 1600 && engine.busy && engine.progress.kind !== 'wait'; i++) engine.tick(20)
        assert.equal(engine.progress?.kind, 'wait')
        const tool = devices.byId(command.id)
        const held = devices.spatial.heldTips(tool)
        const ware = devices.at(command.slot).labware
        const origin = xyz(ware.worldMm())
        const display = displays.get(ware.device.part)
        const rim = display.box.max.y
        const named = ware.wells_by_name()[command.well]
        const trough = ware.device.part === art.trough
        const claimed = new Set()
        const obstructed = trough && held.length === 1
        labels.push(obstructed ? 'hover:obstructed' : 'mesh-mouth')
        for (const { nozzle, tip } of held) {
          assert.equal(tip.origin.parent.device.part, art.shell)
          const local = xyz(tip.worldMm()).sub(origin)
          const bottom = local.y + shell.box.min.y
          const marker = trough
            ? named
            : ware
                .wells()
                .find(
                  (w) =>
                    Math.abs(xyz(w.localMm).x - local.x) < 1e-8 &&
                    Math.abs(xyz(w.localMm).z - local.z) < 1e-8,
                )
          assert.ok(marker)
          if (!trough) assert.ok(!claimed.has(marker))
          claimed.add(marker)
          if (nozzle === command.nozzle) assert.equal(marker, named)
          assert.ok(Math.abs(xyz(marker.localMm).x - local.x) < 1e-8)
          if (trough)
            assert.ok(
              Math.abs(xyz(named.localMm).z - local.z) <=
                (ware.sizeMm[1] * 0.001 * art.centralSpanFraction) / 2,
            )
          if (obstructed) {
            assert.ok(bottom > rim)
            assert.ok(Math.abs(xyz(named.localMm).z - local.z) < 1e-8)
            const offset = xyz(devices.spatial.worldMm(tool)).sub(xyz(devices.at('C2').labware.worldMm()))
            offset.y += rim - (local.y + inset.max.y)
            assert.ok(pierces(body, offset, rack))
            offset.y += ejectorRiseMm(tool) * 0.001
            assert.ok(pierces(ejector, offset, rack))
            blocked++
          } else {
            assert.ok(bottom < rim && local.y + shell.box.max.y > rim)
            assert.ok(Math.abs(local.y + inset.max.y - rim) < 1e-8)
            inside++
          }
        }
      }
      if (engine.busy) engine.tick(Infinity)
      tick()
    } else if (read().phase !== 'running') break
  }
  assert.equal(read().phase, 'completed', read().message)
  assert.deepEqual([labels.length, inside, blocked], [48, 172, 12])
  assert.deepEqual(
    engine.history.filter((e) => e.commandType === 'moveToWell').map((e) => e.params.contact),
    labels,
  )
})
