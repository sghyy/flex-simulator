import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import { FrontSide, Group, Mesh, MeshStandardMaterial, ShaderLib, Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import wares from '../src/flex/data/wares.json' with { type: 'json' }
import { applyPolymers, polymerRole } from '../src/flex/geometry/polymer.ts'
import { coatPlastic, finishRole } from '../src/flex/geometry/polymerFinish.ts'
import { shapeProfile } from '../src/flex/geometry/shape.ts'
import { createShapePool } from '../src/flex/geometry/shell.ts'
import { createSurfaceLayers } from '../src/flex/visual/surfaceLayers.ts'

const models = new URL('../public/models/local/', import.meta.url)

// Ask the actual loader for material factors, maps and extensions, including
// tray variants. No browser image decoder or geometry buffers are needed here.
const loader = new GLTFLoader().register(() => ({
  name: 'texture-placeholder', loadTexture: async () => new Texture(),
}))
async function readPaints(key) {
  const b = await readFile(new URL(key + '.glb', models))
  const { asset, extensionsUsed, materials, images, textures } =
    JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)))
  const gltf = await loader.parseAsync(JSON.stringify({ asset, extensionsUsed, materials, images, textures }), '')
  return gltf.parser.getDependencies('material')
}

test('authored GLB regions opt into plastic by asset and surface, never by a name alone', async () => {
  // Expectations use the asset catalogue and authored material slots, independent
  // of the name patterns in the classifier. A dash denotes a protected finish.
  const slots = {
    'ware-corning-96-wellplate-360ul-flat': '- -', // black optical plate
    'ware-nest-96-wellplate-100ul-pcr-full-skirt': '- -', // original maps
    'ware-corning-96-wellplate-360ul-lid': 'lip lid',
    'ware-opentrons-tough-universal-lid': 'lid lip',
    'ware-corning-384-wellplate-112ul-flat': 'well well well well rim',
    'ware-nest-96-wellplate-200ul-flat': 'well well well well rim',
    'ware-corning-96-wellplate-330ul': 'well well tray',
    'ware-nest-96-wellplate-2ml-deep': 'tray tray',
    'ware-opentrons-96-wellplate-200ul-pcr-full-skirt': 'tray well well',
    'ware-nest-1-reservoir-195ml': 'tray well tray',
    'ware-nest-12-reservoir-15ml': 'tray well tray',
    'ware-opentrons-tough-4-reservoir-72ml': 'tray well tray',
    lid: 'lid',
  }
  const files = (await readdir(models)).filter(f => /^(ware-|tip-|(?:rack|racks96|adapter|lid)\.)/.test(f) && f.endsWith('.glb'))
  const catalogue = new Map(wares.map(w => [w.model, w.group]))
  assert.deepEqual(new Set(files.filter(f => f.startsWith('ware-')).map(f => f.slice(0, -4))), new Set(catalogue.keys()))
  assert.equal(files.filter(f => f.startsWith('tip-')).length, 8)
  assert.ok(files.includes('lid.glb') && files.includes('rack.glb'))
  for (const file of files) {
    const key = file.slice(0, -4)
    const paints = await readPaints(key)
    const expected = slots[key] ?? (key.startsWith('tip-filter-') ? 'tip collar -' :
      key.startsWith('tip-plain-') ? 'tip collar' :
      catalogue.get(key) === '孔板' ? 'formed formed' :
      catalogue.get(key) === '储液槽' ? 'tray tray' : paints.map(() => '-').join(' '))
    const roles = paints.map(m => polymerRole(key, m) ?? '-')
    assert.equal(roles.join(' '), expected, file + ' / ' + paints.map(m => m.name).join(', '))
  }
})

test('future maps, dark finishes, metals and unrelated assets keep their authored paint', () => {
  const plate = 'ware-test-wellplate'
  const body = new MeshStandardMaterial({ name: 'MAT_LABWARE_BODY' })
  assert.equal(polymerRole(plate, body), 'formed')
  assert.equal(polymerRole('device', body), undefined)
  for (const patch of [{ color: 0x191919 }, { metalness: 1 }, { map: new Texture() },
    { roughnessMap: new Texture() }, { metalnessMap: new Texture() }, { normalMap: new Texture() }]) {
    const modified = body.clone()
    modified.setValues(patch)
    assert.equal(polymerRole(plate, modified), undefined)
  }
})

test('template coating retains baked AO, reuses shared finishes locally and keeps covers above shells', () => {
  const source = new MeshStandardMaterial({name:'FLEX_PP_CAVITY',aoMap:new Texture()})
  const group = new Group(), first = new Mesh(undefined,source), next = new Mesh(undefined,source)
  const cover = new Mesh(undefined,new MeshStandardMaterial({name:'FLEX_LID_CLEAR_CENTER'}))
  const print = new Mesh(undefined, new MeshStandardMaterial({name:'FLEX_PP_CAVITY', map:new Texture()}))
  group.add(first,next,print)
  applyPolymers(group,'ware-corning-96-wellplate-330ul')
  applyPolymers(cover,'ware-corning-96-wellplate-360ul-lid')
  assert.equal(first.material,next.material)
  assert.equal(first.material.aoMap,source.aoMap)
  assert.notEqual(first.material,source)
  assert.equal(source.transparent,false)
  assert.equal(print.material.transparent,false)
  assert.ok(first.renderOrder<cover.renderOrder && cover.renderOrder<2)
  const second = new Mesh(undefined,source)
  applyPolymers(second,'ware-nest-12-reservoir-15ml')
  assert.notEqual(second.material,first.material)
})

function variant(material) {
  const shader = { vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader, uniforms: {} }
  material.onBeforeCompile(shader)
  return shader
}

test('classify deep and reservoir walls without recoloring their rims and lids', () => {
  for (const [key, role] of [['ware-nest-96-wellplate-2ml-deep', 'deep'], ['ware-nest-12-reservoir-15ml', 'trough']]) {
    for (const region of ['well', 'formed', 'tray']) assert.equal(finishRole(region, key), role)
    for (const region of ['lip', 'lid', 'rim']) assert.equal(finishRole(region, key), region)
    const mesh = new Mesh(undefined, new MeshStandardMaterial({ name:'FLEX_PP_CAVITY' }))
    applyPolymers(mesh, key)
    assert.equal(mesh.material.opacity, coatPlastic(new MeshStandardMaterial(), role).opacity)
  }
  assert.equal(finishRole('well', 'ware-nest-96-wellplate-200ul-flat'), 'well')
})

test('inspection reuses material-space detail, active grain setting and collar aperture shader', () => {
  const depth = createSurfaceLayers()
  const detail = { map:new Texture(), strength:{ value:1 } }
  const base = coatPlastic(new MeshStandardMaterial(), 'collar', detail)
  const tube = coatPlastic(new MeshStandardMaterial(), 'tip', detail)
  const plain = coatPlastic(new MeshStandardMaterial(), 'tip')
  assert.notEqual(base.customProgramCacheKey(), tube.customProgramCacheKey())
  assert.notEqual(plain.customProgramCacheKey(), tube.customProgramCacheKey())
  assert.doesNotMatch(variant(plain).fragmentShader, /ppNoise/)
  assert.doesNotMatch(variant(coatPlastic(new MeshStandardMaterial(), 'lid', detail)).fragmentShader, /ppNoise/)
  const mesh = new Mesh(undefined, base)
  depth.inspect([mesh])
  assert.notEqual(base, mesh.material)
  const shader = variant(mesh.material)
  assert.equal(shader.uniforms.ppNoise.value, detail.map)
  assert.match(shader.vertexShader, /vBore/)
  assert.match(shader.vertexShader, /position \* vec3\(length\(ppBasis/)
  assert.match(shader.fragmentShader, /fwidth\(vResin\)/)
  detail.strength.value = 0
  assert.equal(shader.uniforms.ppStrength.value, 0)
  depth.inspect([])
  assert.equal(base, mesh.material)
  depth.dispose()
  detail.map.dispose()
})

test('shell inspection and handoff preserve the shader and cannot leave a rim at zero opacity', () => {
  const layers = createSurfaceLayers()
  for (const role of ['tip', 'collar', 'lid', 'lip', 'formed', 'well', 'rim', 'tray', 'deep', 'trough']) {
    const base = coatPlastic(new MeshStandardMaterial(), role)
    const owner = new Group(), mesh = new Mesh(undefined, base)
    owner.add(mesh)
    const alpha = base.opacity
    assert.ok(alpha > 0 && alpha < 1)
    assert.equal(base.side, FrontSide)
    assert.equal(base.metalness, 0)
    assert.equal(base.transparent, true)
    assert.equal(base.depthTest, true)
    assert.equal(base.depthWrite, false)
    layers.inspect([owner])
    const inspected = mesh.material
    assert.notEqual(inspected, base)
    assert.ok(inspected.opacity < alpha && inspected.opacity > 0)
    assert.equal(inspected.customProgramCacheKey(), base.customProgramCacheKey())
    assert.deepEqual(variant(inspected), variant(base))
    layers.fade(owner, .5)
    const clone = mesh.material
    assert.equal(clone.opacity, inspected.opacity * .5)
    layers.fade(owner, 0)
    assert.equal(mesh.material, clone)
    assert.equal(clone.opacity, 0)
    // The shader must scale incoming coverage, never add an independent rim.
    const fragment = variant(clone).fragmentShader.split('#include <opaque_fragment>')[0]
    const alphaWrites = fragment.match(/diffuseColor\.a\s*[-+*/]?=[^;]*;/g)
    assert.equal(alphaWrites?.length, 1)
    assert.match(alphaWrites[0], /^diffuseColor\.a\s*=\s*min\([^,]+,\s*diffuseColor\.a\s*\*\s*\(.+\)\s*\);$/)
    assert.equal(base.opacity, alpha)
    layers.fade()
    assert.equal(mesh.material, inspected)
    layers.inspect([])
    assert.equal(mesh.material, base)
  }
  layers.dispose()
})

test('generated shells share the formed finish and keep independent geometry and depth behavior', () => {
  const pool = createShapePool()
  const dimensions = { xDimension: 40, yDimension: 20, zDimension: 10 }
  const wells = { A: { x: 10, y: 10, z: 1, depth: 9, diameter: 12 } }
  const [shell] = pool.create(shapeProfile({ dimensions, wells })).children
  const [other] = pool.create(shapeProfile({ dimensions })).children
  assert.notEqual(shell.geometry, other.geometry)
  assert.equal(shell.material, other.material)
  assert.equal(shell.castShadow, false)
  assert.equal(shell.receiveShadow, false)
  const paint = shell.material, expected = coatPlastic(new MeshStandardMaterial(), 'formed')
  assert.equal(paint.vertexColors, true)
  assert.equal(paint.transparent, true)
  assert.equal(paint.depthWrite, false)
  assert.equal(paint.depthTest, true)
  for (const key of ['color', 'opacity', 'roughness', 'envMapIntensity']) assert.deepEqual(paint[key], expected[key])
  assert.deepEqual(variant(paint), variant(expected))
  let disposed = 0
  paint.addEventListener('dispose', () => disposed++)
  pool.dispose()
  assert.equal(disposed, 1)
})
