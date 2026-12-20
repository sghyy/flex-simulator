import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { BufferGeometry, Float32BufferAttribute, FrontSide, Group, InstancedMesh,
  Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import hw from '../src/flex/data/hardware.ts'
import { tipBore } from '../src/flex/geometry/tipBore.ts'
import { tipExterior } from '../src/flex/geometry/tipExterior.ts'

const face = new MeshBasicMaterial({ side: FrontSide })

// Cast in the mesh's local metres. Adjacent triangles on a shared edge may
// report the same surface twice. Merge coincident hits within a nanometre.
function hits(mesh, from, direction, far) {
  return new Raycaster(from, direction, 0, far).intersectObject(mesh, false)
    .map(hit => hit.distance)
    .filter((d, i, a) => i === 0 || d - a[i - 1] > 1e-9)
}

function checkShell(original, exterior) {
  const before = new Mesh(original, face), after = new Mesh(exterior, face)
  const { min, max } = original.boundingBox
  const p = original.attributes.position
  const end = []
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) === min.y) end.push(Math.hypot(p.getX(i), p.getZ(i)))
  }
  const lip = (Math.min(...end) + Math.max(...end)) / 2
  const up = new Vector3(0, 1, 0)
  for (let i = 0; i < 8; i++) {
    // Offset the octants to avoid sampling just the longitudinal mesh seams.
    const angle = .071 + i * Math.PI / 4
    const x = Math.cos(angle), z = Math.sin(angle)
    for (const fraction of [.25, .5, .75]) {
      const from = new Vector3(.01*x, min.y + fraction*(max.y - min.y), .01*z)
      const towardAxis = new Vector3(-x, 0, -z)
      const full = hits(before, from, towardAxis, .02)
      assert.equal(full.length, 2)
      assert.ok(full[0] < .01 && full[1] > .01)
      assert.deepEqual(hits(after, from, towardAxis, .02), [full[0]], 'keep only the near outer wall')
    }
    // The lower lip is flat. The upper shoulder slopes below the collar
    // and spans radius 3.23–3.72 mm on all eight authored bodies.
    for (const [radius, y] of [[lip, min.y - .001], [.00345, max.y - .0015]]) {
      const below = new Vector3(x*radius, y, z*radius)
      const full = hits(before, below, up, .002)
      assert.equal(full.length, 1)
      assert.deepEqual(hits(after, below, up, .002), full, 'preserve the annular end face')
      assert.deepEqual(hits(after, new Vector3(0, y, 0), up, .002), [], 'leave the opening clear')
    }
  }
}

function bore(part, meshes, body, geometry) {
  const rack = new Group()
  const [x, y, z] = hw.seatsMm[0]
  for (const source of meshes) {
    const batch = new InstancedMesh(source === body ? geometry : source.geometry, source.material, 1)
    batch.name = 'tips.' + part
    batch.setMatrixAt(0, new Matrix4().makeTranslation(x*.001, z*.001, -y*.001).multiply(source.matrixWorld))
    rack.add(batch)
  }
  return tipBore(rack, part)
}

for (const kind of ['plain', 'filter']) for (const size of [20, 50, 200, 1000]) {
  const part = kind + '-' + size + 'ul'
  test(part + ' draws one shaft contour without changing its bore or end faces', async () => {
    const data = await readFile(new URL('../public/models/local/tip-' + part + '.glb', import.meta.url))
    const { scene } = await new GLTFLoader().parseAsync(new Uint8Array(data).buffer, '')
    scene.updateMatrixWorld(true)
    const meshes = []
    scene.traverse(o => { if (o.isMesh) meshes.push(o) })
    const body = meshes.find(o => o.material.name === 'Natural PP · body')
    const original = body.geometry
    const index = original.index, indices = index.array.slice()
    const attributes = { ...original.attributes }
    const source = bore(part, meshes, body, original)
    assert.equal(source.estimated, false)

    const exterior = tipExterior(original)
    assert.equal(original.index, index)
    assert.deepEqual(index.array, indices)
    assert.ok(exterior.index.count < index.count)
    for (const [name, attr] of Object.entries(attributes)) {
      assert.equal(exterior.getAttribute(name), attr)
    }
    checkShell(original, exterior)
    const displayed = bore(part, meshes, body, exterior)
    assert.equal(displayed.estimated, false)
    assert.deepEqual(displayed.rings, source.rings)
    for (const amount of [0, size / 2, size]) assert.equal(displayed.heightAt(amount), source.heightAt(amount))
  })
}

test('skip meshes without an index or positions', () => {
  const geometry = new BufferGeometry()
  assert.equal(tipExterior(geometry), geometry)
  geometry.setIndex([0, 1, 2])
  assert.equal(tipExterior(geometry), geometry)
  geometry.setIndex(null)
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 1, 0, 1, 0, 1, 0, 0], 3))
  assert.equal(tipExterior(geometry), geometry)
})
