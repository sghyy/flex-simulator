// Rebuild: node --experimental-strip-types tools/bake-mould-light.mjs
// Audit shipped bytes and source meshes without tracing again: append --check.
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Matrix3, Vector3 } from 'three'
import { mouldKey, attachMouldLight } from '../src/flex/visual/mouldKey.ts'
import { bake } from './mould-light-worker.mjs'
import { pack } from './mould-light-pack.mjs'

const dir = import.meta.dirname
const { files } = JSON.parse(readFileSync(resolve(dir, '../src/flex/data/labwareLibrary.json'), 'utf8'))
// Only these two authored GLBs already have their own hardware atlas.
const list = Object.entries(files).filter(([file]) => file !== 'rack' && file !== 'adapter')
const path = resolve(dir, '../public/models/local')
const output = resolve(path, 'mould-light.bin')
const hash = (value) => createHash('sha256').update(value).digest('hex')
const cache = resolve(dir, '../.cache/mould-light')
const recipe = hash(readFileSync(resolve(dir, 'mould-light-worker.mjs'))).slice(0, 16)

async function load(file) {
  const raw = readFileSync(resolve(path, file + '.glb'))
  const { scene } = await new GLTFLoader().parseAsync(
    raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length),
    '',
  )
  return { scene, digest: hash(raw) }
}

function geometry(scene) {
  const meshes = [],
    xyz = [],
    norm = [],
    faces = [],
    v = new Vector3()
  scene.updateMatrixWorld(true)
  scene.traverse((m) => {
    if (!m.isMesh) return
    const g = m.geometry,
      offset = xyz.length / 3
    const { position, normal } = g.attributes
    const matrix = new Matrix3().getNormalMatrix(m.matrixWorld)
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(m.matrixWorld).multiplyScalar(1e3)
      xyz.push(v.x, v.y, v.z)
      v.fromBufferAttribute(normal, i).applyMatrix3(matrix).normalize()
      norm.push(v.x, v.y, v.z)
    }
    const start = faces.length
    if (g.index) for (const index of g.index.array) faces.push(offset + index)
    else for (let i = 0; i < position.count; i++) faces.push(offset + i)
    if (m.matrixWorld.determinant() < 0) {
      for (let i = start; i < faces.length; i += 3)
        [faces[i + 1], faces[i + 2]] = [faces[i + 2], faces[i + 1]]
    }
    meshes.push({ key: mouldKey(g, m.matrixWorld), offset, count: position.count })
  })
  return { meshes, xyz, norm, faces }
}

// Key the cache by transformed geometry and ray-tracing recipe, not file
// names. A colour or label variant may share all geometry and visibility.
async function generate() {
  mkdirSync(cache, { recursive: true })
  const records = []
  const sources = {}
  for (const [file, id] of list) {
    const { scene, digest } = await load(file)
    sources[id] = digest
    const model = geometry(scene)
    const { meshes, xyz, faces } = model
    const signature = createHash('sha256')
    for (const a of [xyz, model.norm, faces]) signature.update(Buffer.from(new Float64Array(a).buffer))
    const name = resolve(cache, recipe + '-' + signature.digest('hex') + '.rgb')
    const cached = existsSync(name) && statSync(name).size === xyz.length
    if (!cached) writeFileSync(name, await bake(model))
    records.push({ id, meshes, name })
    console.log(records.length, id, cached ? 'cached' : 'baked', xyz.length / 3)
  }
  return pack(records, sources)
}

async function check(atlas) {
  const ids = list.map(([, id]) => id).sort()
  assert.deepEqual(Object.keys(atlas.assets).sort(), ids)
  assert.deepEqual(Object.keys(atlas.sources).sort(), ids)
  let parts = 0,
    vertices = 0,
    triangles = 0
  for (const [file, id] of list) {
    const { scene, digest } = await load(file)
    assert.equal(atlas.sources[id], digest, 'Source changed: ' + file)
    const count = attachMouldLight(scene, id, atlas)
    assert.ok(count > 0, 'Missing or invalid lighting: ' + file)
    const keys = new Set()
    scene.traverse((m) => {
      if (!m.isMesh) return
      const g = m.geometry
      const { position, light8 } = g.attributes
      keys.add(mouldKey(g, m.matrixWorld))
      assert.equal(light8.count, position.count)
      assert.equal(light8.itemSize, 3)
      assert.ok(light8.normalized)
      for (let j = 0; j < light8.array.length; j += 3) {
        const a = light8.array
        if (a[j] > a[j + 1] || a[j + 2] > a[j + 1]) throw Error('Inconsistent visibility in ' + file)
      }
      parts++
      vertices += position.count
      triangles += (g.index?.count ?? position.count) / 3
    })
    assert.equal(keys.size, Object.keys(atlas.assets[id].parts).length)
  }
  console.log({ assets: ids.length, parts, vertices, triangles })
}
const auditOnly = process.argv.includes('--check')
const atlas = auditOnly ? JSON.parse(readFileSync(output, 'utf8')) : await generate()
await check(atlas)
if (!auditOnly) writeFileSync(output, JSON.stringify(atlas))
