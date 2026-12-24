import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { FrontSide, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, ShaderLib, Texture } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import library from '../src/flex/data/labwareLibrary.json' with { type: 'json' }
import { applyLabwareFinish } from '../src/flex/visual/labwareFinish.ts'
import { finishTipRack } from '../src/flex/visual/mouldGloss.ts'
import { createSurfaceLayers } from '../src/flex/visual/surfaceLayers.ts'

async function open(id, file = 'ware-' + id.replaceAll('_', '-')) {
  const bytes = await readFile(new URL('../public/models/local/' + file + '.glb', import.meta.url))
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  return (await new GLTFLoader().parseAsync(data, '')).scene
}

function meshes(root) {
  const items = []
  root.traverse(o => { if (o.isMesh) items.push(o) })
  return items
}

function faceCount(root) {
  return meshes(root).reduce((n, mesh) => n + mesh.geometry.index.count / 3, 0)
}

test('clear floors retain black side walls, full face counts and reversible inspection', async () => {
  for (const [id, count] of [
    ['greiner_96_wellplate_340ul_chimney', 96],
    ['ibidi_96_square_well_plate_300ul', 96],
    ['nunc_384_wellplate_100ul', 384],
  ]) {
    const root = await open(id)
    const triangles = faceCount(root)
    applyLabwareFinish(root, id)
    const all = meshes(root)
    assert.equal(faceCount(root), triangles)
    assert.equal(new Set(all.map(m => m.name)).size, all.length)
    const caps = all.filter(m => m.material instanceof MeshPhysicalMaterial)
    assert.equal(caps.length, count + 1) // one optical floor per aperture, one common underside
    for (const cap of caps) {
      assert.ok(cap.material.transmission > .9)
      const { index, attributes: { position } } = cap.geometry
      const y = position.getY(index.getX(0))
      for (const i of index.array) assert.ok(Math.abs(position.getY(i) - y) < 1e-6)
    }
    const wall = all.find(m => m.name === 'Bore_A1')
    const paint = wall.material
    assert.equal(paint.transparent, false)
    assert.ok(paint.color.r < .03 && paint.color.g < .03 && paint.color.b < .03)
    assert.equal(wall.geometry.attributes.position,
      caps.find(m => m.name === 'Bore_A1_window').geometry.attributes.position)
    const layers = createSurfaceLayers()
    layers.inspect([root])
    assert.ok(all.every(m => m.material.opacity <= .20 && !m.material.depthWrite))
    layers.inspect([])
    assert.equal(wall.material, paint)
    assert.ok(all.every(m => m.material.depthWrite))
    layers.dispose()
  }
})

test('matching zones share their material, gloss and micrograin with no tint in optical wells', async () => {
  const detail = { map: new Texture(), strength: { value: 1 } }
  for (const [id, frame] of [
    ['eppendorf_96_wellplate_150ul', 'yellow'],
    ['biorad_96_wellplate_200ul_pcr', 'ivory'],
    ['corning_6_wellplate_16.8ml_flat', 'skirt'],
    ['nest_96_wellplate_2ml_deep', 'return'],
  ]) {
    const root = await open(id)
    applyLabwareFinish(root, id, detail)
    assert.equal(root.getObjectByName('Skirt_and_crown').material.name, 'Flex mould / ' + frame)
    const inside = root.getObjectByName('Bore_A1').material
    assert.equal(inside, root.getObjectByName('Bore_B1').material)
    assert.ok(inside instanceof MeshPhysicalMaterial)
    assert.ok(inside.transmission > 0)
    assert.equal(inside.transmission > .9, frame !== 'return')
    assert.equal(inside.color.getHex(), 0xffffff)
    assert.equal(inside.side, FrontSide)
    const shader = { ...ShaderLib.physical, uniforms: {} }
    inside.onBeforeCompile(shader)
    assert.equal(shader.uniforms.mouldNoise.value, detail.map)
    assert.equal(shader.uniforms.mouldStrength, detail.strength)
    assert.match(shader.vertexShader, /mouldPosition = position/)
    assert.match(shader.fragmentShader, /texture2D\(mouldNoise/)
    assert.match(shader.fragmentShader, /totalDiffuse = mix\(totalDiffuse, mouldDiffuse/)
    assert.match(shader.fragmentShader, /reflectedLight\.directSpecular \*=/)
    assert.match(shader.fragmentShader, /clearcoatSpecularDirect \/=/)
    assert.doesNotMatch(shader.fragmentShader, /bandM/)
  }
})

test('tube carriers stay black, acrylic carriers stay clear and the vials match the deep plate walls', async () => {
  const plateId = 'nest_96_wellplate_2ml_deep'
  const plate = await open(plateId)
  applyLabwareFinish(plate, plateId)
  const wall = meshes(plate).find(m => m.name.startsWith('Outer_cup')).material
  let black = 0, acrylic = 0, tubes = 0
  for (const [file, id] of Object.entries(library.files)) {
    if (!/^(base-rack-|base-acrylic-|vial-)/.test(id)) continue
    const root = await open(id, file)
    applyLabwareFinish(root, id)
    const materials = meshes(root).map(m => m.material)
    assert.ok(materials.length, id)
    if (id.startsWith('base-rack-')) {
      black++
      assert.ok(materials.every(m => !m.transparent && !m.transmission &&
        Math.max(m.color.r, m.color.g, m.color.b) < .03), id)
    } else if (id.startsWith('base-acrylic-')) {
      acrylic++
      assert.ok(materials.every(m => m.transmission > .9), id)
    } else {
      tubes++
      assert.ok(materials.every(m => m.name === wall.name &&
        m.roughness === wall.roughness && m.transmission === wall.transmission), id)
    }
  }
  assert.deepEqual([black, acrylic, tubes], [4, 3, 17])
})

function shaderFor(material) {
  const shader = { ...(material.isMeshPhysicalMaterial ? ShaderLib.physical : ShaderLib.standard), uniforms: {} }
  material.onBeforeCompile(shader)
  return shader
}

test('optical plates keep a sharper gloss than the more diffusing deep plate and reservoir', async () => {
  const paint = async id => {
    const root = await open(id)
    applyLabwareFinish(root, id)
    return ['Bore_A1', 'Skirt_and_crown'].map(name => root.getObjectByName(name).material)
  }
  const deep = await paint('nest_96_wellplate_2ml_deep')
  const trough = await paint('nest_12_reservoir_15ml')
  for (const id of ['corning_24_wellplate_3.4ml_flat', 'nest_96_wellplate_100ul_pcr_full_skirt']) {
    const clear = await paint(id)
    for (const [i, m] of clear.entries()) {
      if (i === 1 && id === 'nest_96_wellplate_100ul_pcr_full_skirt') {
        assert.equal(m.name, 'Flex mould / amber')
        assert.equal(m.color.getHex(), 0xffb702)
        assert.ok(!m.transparent && !m.transmission)
        continue
      }
      assert.ok(m.transmission > .9 && m.transmission < .99)
      const shader = shaderFor(m)
      assert.ok(m.roughness >= .10 && m.roughness < .13)
      assert.ok(m.clearcoat >= .14 && m.clearcoat < .20)
      assert.ok(m.clearcoatRoughness >= .12 && m.clearcoatRoughness <= .15)
      assert.ok(shader.uniforms.mouldOptics.value.z > m.roughness)
      assert.match(shader.fragmentShader, /fwidth\(distanceToStrip\)/)
      assert.match(shader.fragmentShader, /transformNormalByInverseViewMatrix\(reflect/)
      assert.equal(shader.fragmentShader.match(/totalSpecular \+= mouldGloss/g)?.length, 1)
      for (const pp of [deep[i], trough[i]]) {
        assert.ok(pp.transmission >= .70 && pp.transmission < m.transmission)
        assert.ok(pp.roughness > m.roughness)
        const ppShader = shaderFor(pp)
        assert.ok(pp.clearcoatRoughness > m.clearcoatRoughness)
        assert.ok(ppShader.uniforms.mouldOptics.value.z > shader.uniforms.mouldOptics.value.z)
        assert.ok(ppShader.uniforms.mouldGloss.value < shader.uniforms.mouldGloss.value)
      }
    }
  }
})

test('labelled rack and template share the same opaque finish without polishing printed ink', () => {
  for (const [name, part] of [['Base', 'base'], ['Tray_1', 'tray'], ['Print_1', null]]) {
    const item = new Mesh()
    item.name = name
    applyLabwareFinish(item, 'base-flex-96-tiprack')
    const paint = item.material
    assert.ok(!paint.transparent && !paint.transmission)
    if (!part) {
      assert.equal(shaderFor(paint).uniforms.mouldGloss, undefined)
      continue
    }
    const labelled = new MeshStandardMaterial()
    finishTipRack(labelled, part)
    assert.equal(paint.roughness, labelled.roughness)
    assert.ok(paint.roughness < (part === 'base' ? .32 : .29))
    assert.ok(shaderFor(paint).uniforms.mouldGloss.value > 0)
    assert.equal(shaderFor(paint).uniforms.mouldGloss.value, shaderFor(labelled).uniforms.mouldGloss.value)
    assert.equal(paint.customProgramCacheKey(), labelled.customProgramCacheKey())
  }
})

test('membranes and the recessed blue seal use only existing faces', async () => {
  for (const [id, role, pieces] of [
    ['millipore_96_wellplate_300ul_filter', 'membrane', 192],
    ['opentrons_vacuum_manifold_collar_short', 'gasket', 1],
    ['opentrons_vacuum_manifold_collar_tall', 'gasket', 1],
  ]) {
    const root = await open(id)
    const before = faceCount(root)
    applyLabwareFinish(root, id)
    assert.equal(faceCount(root), before)
    const selected = meshes(root).filter(m => m.name.endsWith('_' + role))
    assert.equal(selected.length, pieces)
    assert.ok(selected.every(m => m.material.name === 'Flex mould / ' + role))
  }
})

test('rack lids use ordinary transparency and shafts retain the original bore data', async () => {
  const lid = await open('lid', 'lid')
  applyLabwareFinish(lid, 'opentrons_flex_tiprack_lid')
  assert.ok(meshes(lid).every(m => m.material.transparent && !m.material.depthWrite && !m.material.transmission))
  for (const size of [20, 50, 200, 1000]) {
    for (const type of ['filter', 'plain']) {
      const id = 'tip-' + type + '-' + size + 'ul'
      const tip = await open(id, id)
      const all = meshes(tip)
      const shaft = all.find(o => o.material.name === 'Natural PP · body')
      const original = shaft.geometry
      applyLabwareFinish(tip, id)
      assert.equal(shaft.geometry.getAttribute('position'), original.getAttribute('position'))
      assert.equal(shaft.geometry.getAttribute('normal'), original.getAttribute('normal'))
      assert.ok(shaft.geometry.index.count < original.index.count)
      assert.ok(shaft.material.transmission > .70)
      assert.ok(all.some(o => o.material.transmission > .4 && o.material.transmission < .5))
      assert.equal(all.filter(o => !o.material.transmission).length, Number(type === 'filter'))
    }
  }
})

test('all catalogue adapter bodies share satin aluminium and retain independent hardware', async () => {
  for (const [file, id] of Object.entries(library.files)) {
    if (!/adapter|aluminum|base-block-|deck_riser/.test(id) || file === 'adapter') continue
    const root = await open(id, file)
    applyLabwareFinish(root, id)
    const body = meshes(root).filter(m => m.material.name === 'Flex mould / silver')
    assert.ok(body.length, id)
    for (const mesh of body) {
      assert.doesNotMatch(mesh.name, /FASTENER|SCREW|CONTACT|INSULATOR|LABEL/)
      const m = mesh.material
      assert.deepEqual([m.color.getHex(), m.roughness, m.metalness], [0xc0bfbd, .435, .70], id)
    }
  }
})
