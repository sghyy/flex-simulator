import type { MeshStandardMaterial } from 'three'
import { softenDirectHighlights } from './directHighlights.ts'

type Finish = 'base' | 'rim' | 'bore'
const seat = new Map<string, Finish>([
  ['TC10_BRUSHED_ALUMINUM_HEAT_BLOCK_BASE', 'base'],
  ['TC10_BRUSHED_ALUMINUM_HEAT_BLOCK_WELLS', 'rim'],
  ['TC10_MACHINED_ALUMINUM_WELL_INTERIOR', 'bore'],
])

export function seatFinish(name: string) { return seat.get(name) }

// Restrict to removable thermal hardware. Calibration fixtures, tip-rack
// adapters, insulators and stainless inserts have independent finishes.
export function thermalAdapter(id: string) {
  return /^(?:base-block-(?:24|40)|opentrons_(?:96_(?:deep_well_(?:temp_mod_)?adapter|flat_bottom_adapter|pcr_adapter|well_aluminum_block)|aluminum_flat_bottom_plate|universal_flat_adapter(?:_type_b)?|(?:1|4|12)_well_aluminumblock_tough_\d+ml))$/.test(id)
}

/** Shared satin aluminium. TC10's green roughness channel averages 0.820.
 * Preserve its texture, rather than multiplying by the old bare-metal factor twice. */
export function machinedAlloy(material: MeshStandardMaterial, region: Finish = 'base') {
  const target = { base: .455, rim: .426, bore: .51 }[region]
  material.roughness = target / (material.roughnessMap ? .82 : 1)
  material.metalness = region === 'rim' ? .8 : .74
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + '/thermal-alloy'
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.fragmentShader = softenDirectHighlights(shader.fragmentShader, 'insert')
  }
}
