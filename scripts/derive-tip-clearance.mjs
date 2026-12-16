// Reduce the visible GLBs into conservative horizontal bands. Used only by
// the animation preview. No robot limits or operating clearances are inferred.
import { readFile, writeFile } from 'node:fs/promises'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import fit from '../data/visual/tip-fit.json' with { type: 'json' }

const loader = new GLTFLoader().register(() => ({
  name: 'NO_TEXTURES',
  loadTexture: () => Promise.resolve(null),
}))
const output = {}
// Clip each triangle at both band boundaries so tall, sloped surfaces
// do not project the shoulder of the model down to the nozzle plane.
function clip(vertices, height, sign) {
  const result = []
  let a = vertices.at(-1)
  for (const b of vertices) {
    const inside = (b[2] - height) * sign >= 0
    if (inside !== (a[2] - height) * sign >= 0) {
      const u = (height - a[2]) / (b[2] - a[2])
      result.push([a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1]), height])
    }
    if (inside) result.push(b)
    a = b
  }
  return result
}

const fixtures = [
  'single50',
  'single1000',
  'eight50',
  'eight1000',
  'head200',
  'head1000',
  'ejector1',
  'ejector8',
  'ejector96',
  ...Object.keys(fit.tips).map((k) => 'tip-' + k),
]
for (const key of fixtures) {
  const bytes = await readFile(new URL('../public/models/local/' + key + '.glb', import.meta.url))
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
  scene.updateMatrixWorld(true)
  const bands = new Map()
  const depth = 10
  scene.traverse((o) => {
    if (!o.isMesh) return
    const {
      index,
      attributes: { position },
    } = o.geometry
    const points = Array.from({ length: position.count }, (_, i) => {
      const v = new Vector3()
        .fromBufferAttribute(position, i)
        .applyMatrix4(o.matrixWorld)
        .multiplyScalar(1000)
      return [v.x, -v.z, v.y]
    })
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const tri = [0, 1, 2].map((j) => points[index ? index.getX(i + j) : i + j])
      const z = tri.map((p) => p[2])
      const first = Math.floor(Math.min(...z) / depth),
        last = Math.floor(Math.max(...z) / depth)
      for (let n = first; n <= last; n++) {
        const poly = first === last ? tri : clip(clip(tri, n * depth, 1), (n + 1) * depth, -1)
        if (!poly.length) continue
        const b = bands.get(n) ?? [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
        for (const p of poly)
          for (let j = 0; j < 3; j++) {
            b[j] = Math.min(b[j], p[j])
            b[j + 3] = Math.max(b[j + 3], p[j])
          }
        bands.set(n, b)
      }
    }
  })
  if (!bands.size) throw Error('Empty mesh ' + key)
  output[key] = Array.from(bands)
    .sort(([a], [b]) => a - b)
    .map(([, b]) => b.map((v) => Number(v.toFixed(4))))
}
const dest = new URL('../data/visual/tip-clearance.json', import.meta.url)
const text =
  JSON.stringify(output, null, 2).replace(
    /\[\s+(-?[\d.]+,\s+-?[\d.]+,\s+-?[\d.]+,\s+-?[\d.]+,\s+-?[\d.]+,\s+-?[\d.]+)\s+\]/g,
    (_, coords) => '[' + coords.replace(/\s+/g, ' ') + ']',
  ) + '\n'
if (process.argv[2] === '--write') await writeFile(dest, text)
else if (process.argv[2] !== '--check' || (await readFile(dest, 'utf8')).replaceAll('\r', '') !== text)
  throw Error('Use --write to generate the visual mesh bands and --check to verify.')
console.log(fixtures.length + ' GLBs, ' + Object.values(output).flat().length + ' visual bounds')
