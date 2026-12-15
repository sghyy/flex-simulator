// Local, offline extraction only. Run from the repository with
// node scripts/reader-lid-anchors.mjs --write after reviewing a replacement GLB.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const file = new URL('../data/kinematics/reader-lid.json', import.meta.url)

export async function measureReaderLid() {
  const src = 'public/models/local/mod-readerLid.glb'
  const bytes = await readFile(new URL('../' + src, import.meta.url))
  const loader = new GLTFLoader().register(() => ({
    name: 'NO_TEXTURES',
    loadTexture: () => Promise.resolve(null),
  }))
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, '')
  scene.updateMatrixWorld(true)
  function mm(name) {
    const anchors = scene.getObjectsByProperty('name', name)
    assert.equal(anchors.length, 1, 'Expected one ' + name)
    const point = anchors[0].getWorldPosition(new Vector3())
    return [point.x, -point.z, point.y].map((value) => Math.round(value * 1e6) / 1e3 || 0)
  }
  // The simulator translates the whole lid asset by the seating origin.
  assert.deepEqual(mm('LID_SEATING_ORIGIN_ANCHOR'), [0, 0, 0])
  const markers = Object.fromEntries(
    ['PICKUP_CENTER', 'DROP_CENTER', 'FRONT_CONTACT', 'REAR_CONTACT'].map((key) => {
      const name = 'GRIPPER_' + key + '_ANCHOR'
      return [name, mm(name)]
    }),
  )
  return {
    source: src,
    coordinates: 'Device XYZ, mm relative to seated lid origin, Z up. Visual contact estimates only.',
    markers,
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = await measureReaderLid()
  if (process.argv[2] === '--write') await writeFile(file, JSON.stringify(data, null, 2) + '\n')
  else assert.deepEqual(data, JSON.parse(await readFile(file, 'utf8')))
}
