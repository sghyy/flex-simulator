import type { MeshStandardMaterial } from 'three'
import { softenDirectHighlights } from './directHighlights.ts'

// Neutral satin aluminium for removable parts. The fixed heat block keeps
// its authored colour, roughness maps and three distinct contact surfaces.
export function adapterAlloy(material: MeshStandardMaterial) {
  material.color.set(0xc0bfbd)
  material.roughness = .435
  material.metalness = .70
  softenGlint(material)
}

type Finish = 'base' | 'rim' | 'bore'
const seat = new Map<string, Finish>([
  ['TC10_BRUSHED_ALUMINUM_HEAT_BLOCK_BASE', 'base'],
  ['TC10_BRUSHED_ALUMINUM_HEAT_BLOCK_WELLS', 'rim'],
  ['TC10_MACHINED_ALUMINUM_WELL_INTERIOR', 'bore'],
])

export function seatFinish(name: string) { return seat.get(name) }

// Classify the part separately from its surfaces. Only the silver body
// receives this finish, leaving inserts, fasteners and insulators intact.
export function adapterBody(id: string) {
  return id.includes('adapter') || id.includes('aluminum') || id.startsWith('base-block-') || id.endsWith('_deck_riser')
}

/** Shared satin aluminium. TC10's green roughness channel averages 0.820.
 * Preserve its texture, rather than multiplying by the old bare-metal factor twice. */
export function machinedAlloy(material: MeshStandardMaterial, region: Finish = 'base') {
  const target = { base: .455, rim: .426, bore: .51 }[region]
  material.roughness = target / (material.roughnessMap ? .82 : 1)
  material.metalness = region === 'rim' ? .8 : .74
  softenGlint(material)
}

function softenGlint(material: MeshStandardMaterial) {
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + '/thermal-alloy'
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.fragmentShader = softenDirectHighlights(shader.fragmentShader, 'insert')
  }
}
