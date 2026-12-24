// Authoring only. Cut paint boundaries on the indexed GLB once. Coordinates
// below are in the device drawing's mm frame. No runtime position tests.
// The sidecar stores face runs and barycentric cuts in original face order,
// which survives AO UV unwrapping. No GLB, normal or UV data is duplicated.
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
const file = readFileSync(new URL('../public/models/local/device.glb', import.meta.url))
const length = file.readUInt32LE(12)
const gltf = JSON.parse(file.subarray(20, 20 + length))
function read(i) {
  const a = gltf.accessors[i],
    view = gltf.bufferViews[a.bufferView]
  assert(!view.byteStride && !a.sparse)
  const Type = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType]
  return new Type(
    file.buffer,
    file.byteOffset + 28 + length + (view.byteOffset || 0) + (a.byteOffset || 0),
    a.count * (a.type === 'VEC3' ? 3 : 1),
  )
}
const cabin = ['cabin', [-175, 640], [-5, 740], [-650, -504]]
const drawings = [
  [
    'FLEX_BODY_MESH',
    'MAT_FLEX_PAINT_BLACK.001',
    'frame',
    [
      cabin,
      ['hinge', [-148, -100], [609, 642], [84.42, 110]],
      ['hinge', [565, 615], [609, 642], [84.42, 110]],
      ['screen', [603, 690], [267, 423], [12, 120]],
      ['pullWell', [0, 464], [-91, -55], [65, 120]],
    ],
  ],
  [
    'FLEX_BODY_MESH',
    'MAT_FLEX_PAINT_SILVER',
    'shell',
    [cabin, ['screen', [610, 690], [267, 423], [15, 120]]],
  ],
  ['FLEX_BODY_MESH', 'MAT_FLEX_ENCLOSURE_INK_R10', 'ink', [['wordmark', [-200, 650], [640, 700], [80, 100]]]],
  ['FLEX_FRONT_LOWER_FASCIA', 'MAT_FLEX_PAINT_BLACK', 'fascia', [['pull', [1, 463], [-86, -40], [70, 100]]]],
]
function bake([name, material, id, regions]) {
  const node = gltf.nodes.find((n) => n.name === name)
  assert(!node.rotation && !node.scale && !node.matrix)
  const p = gltf.meshes[node.mesh].primitives.find((p) => gltf.materials[p.material].name === material)
  const pos = read(p.attributes.POSITION),
    indices = read(p.indices)
  const slots = [...new Set([id, ...regions.map((r) => r[0])])]
  const runs = [],
    cuts = []
  const unit = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]
  for (let face = 0; face < indices.length; face += 3) {
    const xyz = unit.map((_, i) =>
      unit.map((_, j) => (pos[indices[face + i] * 3 + j] + (node.translation?.[j] ?? 0)) * 1000),
    )
    const fragments = []
    let rest = [unit]
    for (const [slot, ...bounds] of regions) {
      if (bounds.some(([lo, hi], axis) => xyz.every((v) => v[axis] < lo) || xyz.every((v) => v[axis] > hi)))
        continue
      const outside = []
      for (let poly of rest) {
        for (let axis = 0; axis < 3 && poly.length; axis++) {
          for (const [side, limit] of bounds[axis].entries()) {
            const distance = (v) => (v.reduce((n, w, i) => n + w * xyz[i][axis], 0) - limit) * (side ? -1 : 1)
            const inside = [],
              off = []
            for (const [i, a] of poly.entries()) {
              const b = poly[(i + 1) % poly.length],
                da = distance(a),
                db = distance(b)
              if (da >= 0) inside.push(a)
              if (da <= 0) off.push(a)
              if (da * db < 0) {
                const cut = a.map((x, j) => x + ((b[j] - x) * da) / (da - db))
                inside.push(cut)
                off.push(cut)
              }
            }
            if (off.length >= 3 && off.some((v) => distance(v) < 0)) outside.push(off)
            poly = inside
          }
        }
        if (poly.length >= 3) fragments.push([slot, poly])
      }
      rest = outside
    }
    for (const poly of rest) fragments.push([id, poly])
    const first = fragments[0][0]
    // Whole faces require just the index of the first face of each run.
    const split = fragments.some(([slot]) => slot !== first)
    const code = split ? -1 : slots.indexOf(first)
    if (runs.at(-1) !== code) runs.push(face / 3, code)
    if (split) {
      const cut = []
      for (const [slot, poly] of fragments) {
        for (let i = 2; i < poly.length; i++) {
          cut.push(slots.indexOf(slot))
          for (const v of [poly[0], poly[i - 1], poly[i]])
            cut.push(Math.round(v[0] * 65535), Math.round(v[1] * 65535))
        }
      }
      cuts.push(cut)
    }
  }
  return [id, { count: indices.length, slots, runs, cuts }]
}
const path = new URL('../data/appearance/device.json', import.meta.url)
const data = JSON.stringify({
  source: createHash('sha256').update(file).digest('hex'),
  surfaces: Object.fromEntries(drawings.map(bake)),
})
if (process.argv.includes('--check'))
  assert(readFileSync(path, 'utf8').trim() === data, 'Stale appearance bindings')
else writeFileSync(path, data + '\n')
console.log('Device paint regions:', data.length, 'bytes')
