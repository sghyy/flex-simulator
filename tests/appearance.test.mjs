import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { appearanceId } from '../src/appearance/catalog.ts'
import { aaw } from '../src/appearance/aaw.ts'
import { binding, plates } from '../src/flex/visual/appearance/bindings.ts'
import { restoreSnapshot, saveSnapshot, sample } from '../src/bench/stock.ts'

test('only registered finish IDs travel with a layout, including stocked workbenches', () => {
  for (const initial of [sample(), { state: {}, stock: [] }]) {
    const original = saveSnapshot(initial)
    assert.equal(saveSnapshot(restoreSnapshot(original)), original)
    assert.equal(saveSnapshot({ ...initial, appearance: 'flex' }), original)
    const saved = saveSnapshot({ ...initial, appearance: 'aaw' })
    assert.deepEqual(JSON.parse(saved), { ...JSON.parse(original), appearance: { id: 'aaw' } })
    assert.equal(saveSnapshot(restoreSnapshot(saved)), saved)
    for (const id of ['__proto__', 'constructor', '../models', 'https://example.org', ['aaw'], null, 42]) {
      assert.equal(appearanceId(id), 'flex')
      const payload = JSON.stringify({ ...JSON.parse(original), appearance: { id } })
      assert.equal(saveSnapshot(restoreSnapshot(payload)), original)
    }
  }
})

test('surface sidecar matches the distributed device, cuts cover each source triangle once', () => {
  execFileSync(process.execPath, ['tools/bake-appearance.mjs', '--check'])
  const { surfaces } = JSON.parse(readFileSync('data/appearance/device.json', 'utf8'))
  for (const { slots, runs, cuts, count } of Object.values(surfaces)) {
    for (const slot of slots) assert.ok(aaw.colors[slot] || aaw.hidden.includes(slot))
    assert.equal(runs[0], 0)
    let boundaries = 0
    for (let i = 0; i < runs.length; i += 2) {
      const size = (runs[i + 2] ?? count / 3) - runs[i]
      assert.ok(size > 0)
      if (runs[i + 1] === -1) boundaries += size
      else assert.ok(slots[runs[i + 1]])
    }
    assert.equal(cuts.length, boundaries)
    for (const row of cuts) {
      let total = 0
      assert.equal(row.length % 7, 0)
      for (let i = 0; i < row.length; i += 7) {
        const [slot, x, y, u, v, p, q] = row.slice(i, i + 7)
        assert.ok(slots[slot])
        const area = ((u - x) * (q - y) - (v - y) * (p - x)) / 65535 ** 2
        assert.ok(area >= -0.00004)
        total += area
      }
      assert.ok(Math.abs(1 - total) < 0.0001)
    }
  }
})

test('ambient hardware and deck cannot inherit a finish from a shared material', () => {
  for (const asset of [
    'col1',
    'col2',
    'col3',
    'rack',
    'head200',
    'head1000',
    'ejector1',
    'ejector8',
    'mod-shaker',
  ]) {
    assert.equal(
      binding(asset, 'FLEX_BODY_MESH', 'FLEX_FRONT_LOWER_FASCIA', 'MAT_FLEX_PAINT_BLACK'),
      undefined,
    )
    assert.equal(binding(asset, 'R2_CORNER_TAMPER_FOIL', 'FRONT_LEGEND', ''), undefined)
  }
  for (const id of Object.keys(plates)) {
    assert.equal(binding(id, 'R11_NARROW_FIXED_HOUSING', '', 'MAT_FLEX_PAINT_BLACK'), 'housing')
    assert.equal(binding(id, '', 'R11_FRONT_LEGEND', ''), 'plate')
  }
})

test('production GLBs still expose the bound pane and the four correct instrument labels', async () => {
  const { printAnchors } = await import('../src/flex/visual/appearance/bindings.ts')
  function model(key) {
    const file = readFileSync('public/models/local/' + key + '.glb')
    return JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)))
  }
  for (const [key, [channels, volume]] of Object.entries(plates)) {
    const glb = model(key)
    const legend = glb.nodes.find((n) => n.name.includes('FRONT_LEGEND'))
    const mat = glb.materials[glb.meshes[legend.mesh].primitives[0].material].name
    assert.ok(mat.includes(channels + 'ch ' + volume + 'uL'), mat)
    assert.equal(binding(key, '', legend.name, mat), 'plate')
    assert.ok(glb.nodes.some((n) => n.name === 'R2_CORNER_TAMPER_FOIL'))
  }
  const glb = model('device')
  const pane = glb.nodes.find((n) => n.name === 'FRONT_DOOR_CLEAR_PC_LOWER')
  const bounds = glb.accessors[glb.meshes[pane.mesh].primitives[0].attributes.POSITION]
  for (const [target, x, y, z, w, h] of Object.values(printAnchors)) {
    if (target !== 'pane') continue
    assert.ok(Math.abs(bounds.max[2] * 1000 - z) < 0.001)
    assert.ok(x - w / 2 > bounds.min[0] * 1000 && x + w / 2 < bounds.max[0] * 1000)
    assert.ok(y - h / 2 > bounds.min[1] * 1000 && y + h / 2 < bounds.max[1] * 1000)
  }
  assert.equal(aaw.colors.worktop, aaw.colors.cabin)
})

test('AAW powder has its own grain and clearcoat without changing the original material controls', async () => {
  const { MeshPhysicalMaterial, Vector3, ShaderLib } = await import('three')
  const { applyPowder } = await import('../src/flex/visual/appearance/powder.ts')
  const params = new Vector3(55, 0.007, 0.006)
  const strength = { value: 0.5 }
  function compile(mixed, coat) {
    const material = new MeshPhysicalMaterial({ clearcoat: 0.12, roughness: 0.39 })
    material.onBeforeCompile = (shader) => {
      shader.uniforms.finishParams = { value: params }
      shader.uniforms.finishStrength = strength
    }
    const shader = { ...ShaderLib.physical, uniforms: {} }
    applyPowder(material, coat, mixed)
    material.onBeforeCompile(shader)
    assert.equal(shader.uniforms.finishStrength, strength)
    return { material, shader }
  }
  const solid = compile(false, aaw.powder)
  const housing = compile(false, aaw.housing)
  assert.equal(solid.material.roughness, 0.32)
  assert.equal(solid.material.clearcoat, 0.075)
  assert.equal(solid.shader.uniforms.finishParams.value.y, 0.0195)
  assert.ok(housing.material.roughness > solid.material.roughness)
  assert.ok(housing.material.metalness < solid.material.metalness)
  const mixed = compile(true, aaw.powder)
  assert.equal(mixed.material.clearcoat, 0.12)
  assert.equal(mixed.material.roughness, 0.39)
  assert.equal(mixed.shader.uniforms.finishParams.value, params)
  assert.ok(mixed.shader.uniforms.powderGrain.value.equals(solid.shader.uniforms.finishParams.value))
  assert.match(mixed.shader.vertexShader, /vPowder = powderMask/)
  assert.match(mixed.shader.fragmentShader, /mix\(roughnessFactor, powderPaint.x, vPowder\)/)
  assert.notEqual(mixed.material.customProgramCacheKey(), solid.material.customProgramCacheKey())
  assert.deepEqual(params.toArray(), [55, 0.007, 0.006])
})
