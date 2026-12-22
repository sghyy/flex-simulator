import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { BoxGeometry, BufferAttribute, Group, Mesh, MeshStandardMaterial, Scene, ShaderLib, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import library from '../src/flex/data/labwareLibrary.json' with { type: 'json' }
import { applyLabwareFinish } from '../src/flex/visual/labwareFinish.ts'
import { batchMould } from '../src/flex/visual/labwareMesh.ts'
import { mouldSurfaces } from '../src/flex/visual/mouldSurfaces.ts'
import { createDeckLight } from '../src/flex/visual/mouldProjection.ts'
import { createSurfaceLayers } from '../src/flex/visual/surfaceLayers.ts'

const uniforms = { hasProjection: { value: false }, casterM: { value: null }, emitterM: { value: new Vector3() } }
const prepare = mouldSurfaces({ uniforms })

function meshes(root) {
  const parts = []
  root.traverse(node => { if (node.isMesh) parts.push(node) })
  return parts
}

function triangleCounts(parts) {
  const counts = new Map()
  for (const { material, geometry } of parts) {
    const count = geometry.index?.count ?? geometry.attributes.position.count
    counts.set(material, (counts.get(material) ?? 0) + count / 3)
  }
  return counts
}

// Run the actual Three shader hooks. The headless test checks source
// assembly, not GLSL compilation, which is exercised in the browser.
function variant(material, baked = false) {
  const shader = { ...(material.isMeshPhysicalMaterial ? ShaderLib.physical : ShaderLib.standard), uniforms: {} }
  material.onBeforeCompile(shader)
  const { vertexShader, fragmentShader, uniforms: u } = shader
  assert.ok(u.mouldResponse.value.toArray().every(Number.isFinite))
  assert.equal(u.hasProjection, uniforms.hasProjection)
  assert.equal(u.casterM, uniforms.casterM)
  assert.equal(u.emitterM, uniforms.emitterM)
  assert.equal(vertexShader.includes('attribute vec3 light8'), baked)
  assert.equal(vertexShader.includes('bakedM=light8'), baked)
  assert.equal(vertexShader.match(/#include <project_vertex>/g)?.length, 1)
  assert.equal(fragmentShader.match(/#include <opaque_fragment>/g)?.length, 1)
  assert.equal(fragmentShader.match(/float mouldLight\s*=/g)?.length, 1)
  assert.doesNotMatch(vertexShader + fragmentShader, /\$\{|__[A-Z0-9_]+__|\b(?:undefined|NaN)\b/)
  const family = material.customProgramCacheKey().split('/mould/').at(-1).split('/')[0]
  if (family === 'standard') {
    assert.match(fragmentShader, /#include <lights_physical_fragment>/)
    assert.match(fragmentShader, /outgoingLight\s*\*=\s*mouldLight/)
  } else {
    assert.ok(['diffusing','pcr','tip','cell'].includes(family))
    if (family === 'tip') assert.match(vertexShader, /instanceMatrix\s*\*\s*mouldPoint/)
    assert.doesNotMatch(fragmentShader, /#include <lights_physical_fragment>/)
    assert.match(fragmentShader, /getShadow\(spotShadowMap/)
    assert.match(fragmentShader, /textureLod\(transmissionSamplerMap/)
    if (family === 'diffusing') {
      assert.ok(u.grainM.value.isDataTexture)
      assert.ok(u.gridM.value.toArray().every(Number.isFinite))
      assert.match(fragmentShader, /body\s*\*=\s*mouldLight/)
    } else {
      assert.ok(u.optResinM.value.every(Number.isFinite))
      assert.match(fragmentShader, /bodyM\s*\*\s*mouldLight/)
    }
  }
  return { family, vertexShader, fragmentShader }
}

// Actual authoring regions, before and after per-material batching.
const reference = {
  nest_96_wellplate_100ul_pcr_full_skirt: [
    ['amber', 'standard', 0, 0xffb702], ['lettering', 'standard', 0, 0xa76c04], ['optical', 'pcr', 1],
  ],
  'corning_6_wellplate_16.8ml_flat': [['skirt', 'cell', 0], ['optical', 'cell', 1]],
  nest_96_wellplate_2ml_deep: [['return', 'diffusing', 0], ['cup', 'diffusing', 1]],
  nest_12_reservoir_15ml: [['return', 'diffusing', 0], ['trough', 'diffusing', 1]],
  nest_1_reservoir_290ml: [['return', 'diffusing', 0], ['trough', 'diffusing', 1]],
  opentrons_flex_tiprack_lid: [['lid', 'standard', 0]],
  'ev-cone': [['vial', 'diffusing', 1]],
  millipore_96_wellplate_300ul_filter: [['cup', 'diffusing', 1], ['membrane', 'standard', 0]],
  'tip-filter-20ul': [['tip', 'tip', 1], ['collar', 'tip', 1], ['filter', 'standard', 0]],
}

function checkRegions(id, parts, paints) {
  for (const [role, family, transmission, color] of reference[id] ?? []) {
    const found = parts.find(({ material: m }) => m.name === 'Flex mould / ' + role &&
      paints.get(m).family === family && (m.transmission ?? 0) === transmission)
    assert.ok(found, [id,role,family,transmission].join('/'))
    const m = found.material
    if (role === 'lid') assert.ok(m.transparent && !m.depthWrite)
    if (color != null) {
      assert.ok(!m.transparent && m.depthWrite)
      assert.equal(m.color.getHex(), color)
    }
  }
}

function inspect(root, parts, paints) {
  const layers = createSurfaceLayers()
  const originals = parts.map(m => m.material)
  layers.inspect([root])
  for (const mesh of parts) {
    assert.ok(mesh.material.transparent && !mesh.material.depthWrite && !mesh.material.transmission)
    assert.ok(mesh.material.opacity <= .2)
    assert.equal(mesh.castShadow, false)
  }
  const copies = new Map(parts.map((m, i) => [originals[i], m.material]))
  for (const [material, copy] of copies) {
    assert.notEqual(material, copy)
    assert.deepEqual(variant(copy), paints.get(material))
  }
  layers.inspect([])
  parts.forEach((m, i) => assert.equal(m.material, originals[i]))
  layers.dispose()
}

test('the whole authored labware library keeps face roles through light, batching and inspection', async () => {
  // The labelled rack and adapter are machine hardware. Their GLBs keep
  // the hardware path, including their existing texture maps.
  const loader = new GLTFLoader()
  const families = {}, programs = new Map()
  let files = 0, before = 0, after = 0
  for (const [file, id] of Object.entries(library.files)) {
    if (file === 'rack' || file === 'adapter') continue
    const bytes = await readFile(new URL('../public/models/local/' + file + '.glb', import.meta.url))
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    const root = (await loader.parseAsync(data, '')).scene
    applyLabwareFinish(root, id, undefined, prepare)
    const pieces = meshes(root)
    assert.ok(pieces.length, id)
    const counts = triangleCounts(pieces)
    const paints = new Map()
    for (const material of counts.keys()) {
      const program = variant(material)
      const key = material.customProgramCacheKey()
      if (programs.has(key)) assert.deepEqual(program, programs.get(key), 'shader cache key collision in ' + id)
      else programs.set(key, program)
      paints.set(material, program)
    }
    const kinds = new Set([...paints.values()].map(p => p.family))
    for (const kind of kinds) families[kind] = (families[kind] ?? 0) + 1
    checkRegions(id, pieces, paints)
    batchMould(root)
    const batched = meshes(root)
    const retained = triangleCounts(batched)
    assert.equal(retained.size, counts.size, id)
    for (const [m, triangles] of counts) assert.equal(retained.get(m), triangles, id + '/' + m.name)
    checkRegions(id, batched, paints)
    assert.ok(batched.every(m => paints.has(m.material) && m.receiveShadow && m.layers.isEnabled(1)), id)
    inspect(root, batched, paints)
    files++
    before += pieces.length
    after += batched.length
  }
  // Mixed parts (e.g. a filter and its tip) count in both families.
  assert.deepEqual(families, { diffusing: 49, standard: 69, pcr: 8, cell: 15, tip: 8 })
  assert.equal(files, 130)
  assert.ok(after < before)
})

test('baked and unbaked variants stay distinct even on identical meshes', () => {
  const root = new Group()
  for (const baked of [true, false]) {
    const geometry = new BoxGeometry()
    if (baked) geometry.setAttribute('light8', new BufferAttribute(new Uint8Array(3 * geometry.attributes.position.count), 3, true))
    const item = new Mesh(geometry, new MeshStandardMaterial())
    item.name = 'Bore_A1'
    root.add(item)
  }
  applyLabwareFinish(root, 'nest_96_wellplate_2ml_deep', undefined, prepare)
  const [baked, raw] = root.children.map(m => m.material)
  assert.notEqual(baked.customProgramCacheKey(), raw.customProgramCacheKey())
  assert.equal(variant(baked, true).family, 'diffusing')
  assert.equal(variant(raw).family, 'diffusing')
})

test('projection collects a nested plate once, follows lifting and releases hidden casters', () => {
  const light = createDeckLight()
  const scene = new Scene()
  const base = new Group(), plate = new Group()
  base.userData.mouldCaster = plate.userData.mouldCaster = true
  base.position.set(.2, 0, -.2)
  plate.position.y = .032
  const box = new Mesh(new BoxGeometry(.10,.032,.08).translate(0,.016,0), new MeshStandardMaterial())
  const lid = new Mesh(new BoxGeometry(.12,.006,.08).translate(0,.003,0), new MeshStandardMaterial())
  const liquid = new Mesh(new BoxGeometry(.01,.001,.01), new MeshStandardMaterial())
  liquid.userData.replayLiquid = true
  scene.add(base)
  base.add(box,plate)
  plate.add(lid,liquid)
  const original = {}
  let active = original, passes = 0, proxies = []
  const renderer = {
    shadowMap: { enabled: true },
    getClearAlpha: () => 1, getClearColor: c => c, setClearColor() {}, clear() {},
    getRenderTarget: () => active, setRenderTarget(target) { active = target },
    render(layer) {
      assert.equal(this.shadowMap.enabled, false)
      assert.notEqual(active, original)
      passes++
      proxies = layer.children.map(m => ({ geometry: m.geometry, height: m.matrix.elements[13] }))
    },
  }
  const draw = () => light.update(scene, renderer)
  draw()
  assert.equal(active, original)
  assert.equal(renderer.shadowMap.enabled, true)
  assert.equal(light.uniforms.hasProjection.value, true)
  assert.equal(proxies.length, 3) // two silhouettes, one contact at deck height
  assert.equal(proxies.filter(p => p.geometry === lid.geometry).length, 1)
  assert.equal(proxies.filter(p => p.geometry === box.geometry).length, 1)
  assert.ok(!proxies.some(p => p.geometry === liquid.geometry))
  draw()
  assert.equal(passes, 1)
  base.position.y = .04
  draw()
  assert.equal(passes, 2)
  assert.equal(proxies.length, 2)
  assert.equal(proxies.find(p => p.geometry === lid.geometry).height, base.position.y + plate.position.y)
  assert.equal(lid.parent, plate)
  base.visible = false
  draw()
  assert.equal(light.uniforms.hasProjection.value, false)
  base.visible = true
  draw()
  assert.equal(light.uniforms.hasProjection.value, true)
  assert.equal(passes, 3)
})
