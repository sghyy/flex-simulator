import { labwareModel } from '../src/flex/geometry/labwareLibrary.ts'
import { mountMould } from '../src/flex/visual/labwareMesh.ts'
// Rebuild the 3D scene's contact and interference envelopes from its own GLBs.
// node --experimental-strip-types scripts/derive-carry.mjs --check | --write
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { hardware, fixtures, wares } from '../src/flex/runtime/assembly.ts'
import { buildModule, moduleFiles } from '../src/flex/visual/modules.ts'
import { projectJoint } from '../src/flex/visual/jointProjection.ts'
import spatial from '../src/flex/data/spatial.json' with { type: 'json' }
import anchors from '../data/kinematics/anchors.json' with { type: 'json' }

const mode = process.argv[2]
assert.ok(mode === '--write' || mode === '--check', 'Expected --check or --write')
const url = new URL('../data/visual/carry.json', import.meta.url)
const loader = new GLTFLoader().register(() => ({
  name: 'SKIP_TEXTURES',
  loadTexture: () => Promise.resolve(null),
}))
async function load(key) {
  const bytes = await readFile(new URL('../public/models/local/' + key + '.glb', import.meta.url))
  const { scene, animations } = await loader.parseAsync(Uint8Array.from(bytes).buffer, '')
  scene.animations = animations
  scene.updateMatrixWorld(true)
  return scene
}
function round(n) {
  assert.ok(Number.isFinite(n), 'Non-finite visual coordinate')
  const value = Math.round(n * 10000)
  return value === 0 ? 0 : value / 10000
}
function bounds(object) {
  const { min, max } = new Box3().setFromObject(object, true)
  return [min.x, -max.z, min.y, max.x, -min.z, max.y].map((n) => round(n * 1000))
}

function jawParts(group) {
  const blocks = []
  let pad
  group.traverseVisible((o) => {
    if (!o.isMesh) return
    const box = bounds(o)
    blocks.push(box)
    if (o.material.name === 'R11_GRIPPER_PADDLE') pad = box
  })
  assert.ok(pad)
  return { blocks, pad }
}
const front = jawParts(await load('jawLeft'))
const rear = jawParts(await load('jawRight'))
assert.equal(front.pad[4], 0)
assert.equal(rear.pad[1], 0)
const footprint = (a) => [a[0], a[2], a[3], a[5]]
assert.deepEqual(footprint(front.pad), footprint(rear.pad))

// A centre ray misses recessed walls. Clip every triangle to the rectangular
// XZ footprint of a visual pad and measure the outermost two Y faces instead.
function clip(poly, axis, limit, sign) {
  const result = []
  let prev = poly.at(-1)
  for (const p of poly) {
    const before = sign * (prev[axis] - limit)
    const now = sign * (p[axis] - limit)
    if ((before < 0 && now >= 0) || (before >= 0 && now < 0)) {
      const t = before / (before - now)
      result.push(p.map((v, i) => prev[i] + t * (v - prev[i])))
    }
    if (now >= 0) result.push(p)
    prev = p
  }
  return result
}

function contactRange(scene, [x, , z], part) {
  const [x0, z0, x1, z1] = footprint(part)
  let lo = Infinity,
    hi = -Infinity
  const p = new Vector3()
  scene.traverseVisible((o) => {
    if (!o.isMesh) return
    const {
      index,
      attributes: { position },
    } = o.geometry
    const vertex = (i) => {
      p.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(o.matrixWorld)
      return [p.x * 1000 - x, -p.z * 1000, p.y * 1000 - z]
    }
    for (let i = 0; i < (index ?? position).count; i += 3) {
      const tri = [vertex(i), vertex(i + 1), vertex(i + 2)]
      if (
        tri.every((p) => p[0] < x0) ||
        tri.every((p) => p[0] > x1) ||
        tri.every((p) => p[2] < z0) ||
        tri.every((p) => p[2] > z1)
      )
        continue
      const covered = clip(clip(clip(clip(tri, 0, x0, 1), 0, x1, -1), 2, z0, 1), 2, z1, -1)
      for (const [, y] of covered) {
        lo = Math.min(lo, y)
        hi = Math.max(hi, y)
      }
    }
  })
  return lo <= hi ? [round(lo), round(hi)] : null
}
function seat(scene, center) {
  const pad = contactRange(scene, center, front.pad)
  const [min, max] = anchors.parts.grip.joints.jaws.rangeMm
  if (!pad || pad[1] - pad[0] < min || pad[1] - pad[0] > max) return null
  // Check secondary silver brackets and the guide rail, too. A recessed pad
  // contact is impossible if the adjacent trim already crosses the mesh.
  for (const [i, jaw] of [front, rear].entries())
    for (const body of jaw.blocks) {
      if (body === jaw.pad) continue
      const range = contactRange(scene, center, body)
      if (!range) continue
      if (!i && pad[0] + body[4] > range[0] + 0.0001) return null
      if (i && pad[1] + body[1] < range[1] - 0.0001) return null
    }
  return [round(center[0]), pad[0], pad[1], round(center[2])]
}
// Some open frames have a grip marker below the shell. If the pad and
// bracket cannot seat there, use the centre of a full-width rim in the GLB.
function rimSeat(group, center, box) {
  const rims = []
  group.traverseVisible((o) => {
    if (!o.isMesh) return
    const b = bounds(o)
    if (b[1] === box[1] && b[4] === box[4]) rims.push((b[2] + b[5]) / 2)
  })
  rims.sort((a, b) => Math.abs(a - center[2]) - Math.abs(b - center[2]))
  for (const height of rims) {
    const contact = seat(group, [center[0], center[1], height])
    if (contact) return contact
  }
  return null
}
const shapes = {}
for (const key of [...wares.keys(), 'rack', 'lid', 'adapter']) {
  const mould = labwareModel(key)
  const group = mould
    ? mountMould(mould, new Map(await Promise.all(mould.files.map(async f => [f, await load(f)]))))
    : await load(key)
  group.updateMatrixWorld(true)
  const box = bounds(group)
  const def = key === 'rack' ? spatial.sharedRack : spatial.definitions[key]
  const origin = def.grip?.centerMm ?? def.size.map((v) => v / 2)
  const center = [key === 'lid' ? (box[0] + box[3]) / 2 : origin[0], origin[1], origin[2]]
  const contact =
    seat(group, center) ??
    seat(group, [center[0], center[1], box[5] - front.pad[5]]) ??
    // In a kit the tallest vertex can belong to a tube. Test the shared
    // carrier's top edge against the complete assembled mesh as well.
    (mould?.inserts.length
      ? seat(group, [center[0], center[1], bounds(group.children[0])[5] - front.pad[5]])
      : null) ??
    (def.grip ? rimSeat(group, center, box) : null)
  shapes[key] = { box, contact }
}

// Keep surfaces that can rise above the deck. Split a fixture into boxes so
// a tall part outside the deck never inflates the whole neighbouring cell.
function solidBoxes(group) {
  const blocks = []
  group.traverseVisible((o) => {
    if (!o.isMesh) return
    const b = bounds(o)
    if (b[5] <= 0) return
    blocks.push(b)
  })
  const contains = (a, b) => [0, 1, 2].every((i) => a[i] <= b[i] && a[i + 3] >= b[i + 3])
  const result = []
  for (const b of blocks) {
    if (result.some((a) => contains(a, b))) continue
    for (let i = result.length - 1; i >= 0; i--) if (contains(b, result[i])) result.splice(i, 1)
    result.push(b)
  }
  return result
}

const modules = {}
for (const part of hardware) {
  const files = new Map()
  for (const name of moduleFiles(part)) if (!files.has(name)) files.set(name, await load(name))
  const slot = fixtures[part].slots[0]
  const group = buildModule(part, slot, files)
  // The shared side panel is stationary and outside the deck. The tower,
  // which follows the slot and can overhang its neighbours, stays included.
  for (const child of group.children) {
    if (child.name === 'mod-side' || child.name.startsWith('mod-cover-')) child.visible = false
  }
  group.name = part
  const motion = part === 'shaker' ? 'latch' : part === 'reader' || part === 'cycler' ? 'lid' : null
  if (motion) projectJoint(group, motion, 0)
  group.updateMatrixWorld(true)
  modules[part] = { closed: solidBoxes(group) }
  if (motion) {
    projectJoint(group, motion, 1)
    group.updateMatrixWorld(true)
    modules[part].open = solidBoxes(group)
  }
}
const data = { units: 'mm', axes: 'XYZ, Z up', front: front.blocks, rear: rear.blocks, shapes, modules }
const serialized = JSON.stringify(data) + '\n'
if (mode === '--write') await writeFile(url, serialized)
else assert.ok((await readFile(url, 'utf8')) === serialized, 'Rebuild visual/carry.json after asset changes')
console.log('Checked visible meshes', Object.keys(shapes).length, Object.keys(modules).length)
