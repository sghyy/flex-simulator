import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Texture } from 'three'
import { deckFrameFinish } from '../src/flex/visual/deckFinish.ts'

test('only the named silver deck and Caddy panels share the calibrated frame finish', () => {
  const assets = {
    col1: 1,
    col2: 1,
    col3: 1,
    'mod-temperature': 5,
    'mod-shaker': 2,
    'mod-cycler': 2,
    'mod-reader': 1,
    'mod-stackPlate': 1,
    'mod-chutePlate': 3,
    'mod-stackChutePlate': 3,
    'mod-stagingChutePlate': 4,
    'mod-chute': 0,
    'mod-chuteCover': 0,
    'mod-tower': 7,
    'mod-staging': 2,
    'mod-trash': 1,
    'mod-magnetic': 0,
    adapter: 0,
    device: 0,
  }
  const finish = deckFrameFinish()
  for (const [key, expected] of Object.entries(assets)) {
    // Mirror GLTFLoader's single-mesh and group naming, preserving sharing.
    const bytes = readFileSync('public/models/local/' + key + '.glb')
    const glb = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)))
    const materials = glb.materials.map((spec) => {
      const Type = spec.extensions?.KHR_materials_clearcoat ? MeshPhysicalMaterial : MeshStandardMaterial
      return new Type({ name: spec.name })
    })
    let count = 0
    for (const node of glb.nodes) {
      if (node.mesh === undefined) continue
      const group = new Group()
      const parts = glb.meshes[node.mesh].primitives
      for (const part of parts) {
        const base = materials[part.material]
        if (!base) continue
        const mesh = new Mesh(undefined, base)
        group.add(mesh)
        if (parts.length > 1) group.name = node.name
        else mesh.name = node.name
        finish(mesh, key)
        if (mesh.material === base) continue
        count++
        assert.match(
          node.name,
          /^(STANDARD_CHASSIS|CADDY_(DECK_FRAME|TOP_FRAME|U_FRAME|SPAN|BASE_TRAY|LOWER_TRAY)|LOWER_CUTOUT_CHASSIS|(?:LEFT|RIGHT)_CHUTE_GUIDE_WALL|RAISED_RIGHT_STAGING_CHASSIS|SHUTTLE_ANODIZED_PALLET|SHUTTLE_CORNER_GUIDE_[1-4]|LIFT_PLATEN|TRACK_LOWER_BEAM)_MESH$|^(TRASH_FRAME_DECK_RING|FLEX_STAGING_CONTINUOUS_CARRIER)$/,
        )
        assert.match(base.name, /^(MAT_FLEX_PAINT_SILVER|R124_HARDWARE_DECK)$/)
        assert.equal(mesh.material.color.getHex(), 0xb6bcbe)
        assert.equal(mesh.material.metalness, 0.62)
        assert.equal(mesh.material.roughness, 0.38)
        assert.equal(base.color.getHex(), 0xffffff)
      }
    }
    assert.equal(count, expected, key)
  }
})

test('shared cases, handles, hardware and brushed inserts keep their original materials', () => {
  const finish = deckFrameFinish()
  const silver = new MeshPhysicalMaterial({
    name: 'MAT_FLEX_PAINT_SILVER',
    color: 0xbec1c3,
    normalMap: new Texture(),
  })
  const insert = new MeshPhysicalMaterial({ name: 'MAT_FLEX_BRUSHED_METAL_INSERT', map: new Texture() })
  const apply = (asset, name, material) => {
    const mesh = new Mesh(undefined, material)
    mesh.name = name
    finish(mesh, asset)
    const paint = mesh.material
    finish(mesh, asset)
    assert.equal(mesh.material, paint)
    return paint
  }
  const frame = apply('mod-temperature', 'CADDY_DECK_FRAME_MESH', silver)
  assert.notEqual(frame, silver)
  assert.equal(frame.normalMap, silver.normalMap)
  assert.equal(frame, apply('mod-temperature', 'CADDY_BASE_TRAY_MESH', silver))
  assert.equal(frame.clearcoat, 0.06)
  assert.equal(apply('mod-temperature', 'GEN2_CONTINUOUS_U_SHELL', silver), silver)
  assert.equal(apply('mod-temperature', 'CADDY_INBOARD_LIFT_HANDLE_MESH', silver), silver)
  assert.equal(apply('col2', 'STANDARD_CENTER_INSERT_MESH', insert), insert)
  assert.equal(apply('col2', 'STANDARD_CHASSIS_MESH', insert), insert)
  assert.equal(silver.color.getHex(), 0xbec1c3)
})

test('the external waste chute uses the two Flex shell paints, including the entire cover', () => {
  function model(key) {
    const bytes = readFileSync('public/models/local/' + key + '.glb')
    return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)))
  }
  const device = model('device')
  const [silver, black] = ['SILVER', 'BLACK'].map(colour =>
    device.materials.find(m => m.name === 'MAT_FLEX_PAINT_' + colour))
  const chute = model('mod-chute')
  const cover = model('mod-chuteCover')
  assert.deepEqual(chute.materials, [silver, black])
  assert.deepEqual(cover.materials, [black])
  assert.equal(cover.meshes.length, 5)
  for (const node of chute.nodes) {
    if (node.mesh === undefined) continue
    const paints = chute.meshes[node.mesh].primitives.map(p => chute.materials[p.material])
    if (node.name === 'FRONT_DOWNSPOUT_WALL_MESH') assert.deepEqual(new Set(paints), new Set([silver, black]))
    if (node.name === 'OUTLET_SIDE_TAB_MESH') assert.deepEqual(paints, [black])
  }
})
