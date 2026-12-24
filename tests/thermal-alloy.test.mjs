import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Mesh, MeshStandardMaterial, ShaderLib, Texture } from 'three'
import { machinedAlloy, seatFinish, adapterBody } from '../src/flex/visual/machinedAlloy.ts'
import { createDeckLight } from '../src/flex/visual/mouldProjection.ts'
import { applyLabwareFinish } from '../src/flex/visual/labwareFinish.ts'

test('TC10 preserves maps and seat relief and shares a live light projection without changing fasteners', () => {
  const group = new Group(), light = createDeckLight()
  const byRegion = new Map()
  for (const name of ['TC10_BRUSHED_ALUMINUM_HEAT_BLOCK_BASE','TC10_BRUSHED_ALUMINUM_HEAT_BLOCK_WELLS',
    'TC10_MACHINED_ALUMINUM_WELL_INTERIOR','HS3_BLACKENED_FASTENER_STEEL']) {
    const map = new Texture(), normal = new Texture()
    const paint = new MeshStandardMaterial({name, roughnessMap: map, normalMap: normal})
    const finish = seatFinish(name)
    if(finish) machinedAlloy(paint,finish)
    assert.equal(paint.roughnessMap,map)
    assert.equal(paint.normalMap,normal)
    byRegion.set(finish,paint)
    group.add(new Mesh(undefined,paint))
  }
  light.bind(group)
  light.bind(group)
  assert.equal(byRegion.size,4)
  assert.ok(byRegion.get('rim').roughness < byRegion.get('base').roughness)
  assert.ok(byRegion.get('base').roughness < byRegion.get('bore').roughness)
  for (const [finish,paint] of byRegion) {
    const shader = {...ShaderLib.standard,uniforms:{}}
    paint.onBeforeCompile(shader,{})
    assert.equal(shader.fragmentShader.split('float above=').length,finish?2:1)
    assert.equal(shader.uniforms.casterM,finish?light.uniforms.casterM:undefined)
    assert.equal(shader.fragmentShader.includes('vec3 glint'),!!finish)
  }
})

test('removable thermal adapters use neutral satin alloy and preserve steel',()=>{
  for(const id of ['opentrons_96_pcr_adapter','opentrons_96_flat_bottom_adapter',
    'opentrons_96_deep_well_temp_mod_adapter','opentrons_96_well_aluminum_block',
    'opentrons_universal_flat_adapter_type_b','base-block-24','opentrons_4_well_aluminumblock_tough_72ml']){
    assert.equal(adapterBody(id),true,id)
    const assembly=new Group(), base=new Mesh(), steel=new Mesh()
    steel.name='SCREW'
    assembly.add(base,steel)
    applyLabwareFinish(assembly,id)
    assert.equal(base.material.roughness,.435)
    assert.equal(base.material.color.getHex(),0xc0bfbd)
    assert.equal(base.material.metalness,.70)
    assert.equal(steel.material.name,'Flex mould / steel')
  }
  for(const id of ['opentrons_tough_universal_lid','opentrons_flex_96_tiprack_200ul','base-rack-24'])
    assert.equal(adapterBody(id),false)
})
