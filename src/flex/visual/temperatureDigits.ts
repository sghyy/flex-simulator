import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, type Object3D } from 'three'

// Authored digit package in mod-temperature.glb. Looking from the outboard
// edge, local +X is up and +Z is right. A right-hand installation rotates
// the entire display, so no slot-specific offsets or mirrored UVs are needed.
const codes = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg']

export function temperatureDigits(group: Object3D) {
  const screen = group.getObjectByName('TEMPERATURE_DISPLAY')
  const dashes = [1, 2].map(i => screen?.getObjectByName('LCD_DASH_0' + i + '_MESH')).reverse()
  let segments: Mesh | undefined
  screen?.traverse(node => {
    if (node instanceof Mesh && node.material.name === 'R125_THERMAL_LCD_UNPOWERED_SEGMENTS')
      segments = node
  })
  if (!screen || !segments || !dashes[0] || !dashes[1]) return
  const positions = segments.geometry.getAttribute('position')
  if (positions.count !== 72) return
  const original = dashes.map(d => d!.visible)
  // Six hexagons per digit are already present, the seventh is its centre
  // dash. Reuse their outlines exactly, one small indexed overlay per LCD.
  const segmentsAt = ['d', 'a', 'c', 'b', 'e', 'f']
  const geo = new BufferGeometry()
  geo.setAttribute('position', positions.clone())
  const triangles = new BufferAttribute(new Uint16Array(144), 1)
  geo.setIndex(triangles)
  const lit = new Mesh(geo, new MeshBasicMaterial({ color: 0xecffd8, side: DoubleSide, toneMapped: false }))
  lit.layers.mask = segments.layers.mask
  lit.name = 'SIMULATED_TEMPERATURE'
  lit.userData.screen = true
  lit.visible = false
  lit.position.y = dashes[0].position.y - positions.getY(0)
  segments.add(lit)
  let last: number | undefined
  return {
    apply(value: number | undefined) {
      const next = value !== undefined && Number.isInteger(value) && value >= 0 && value < 100 ? value : undefined
      if (next === last) return
      last = next
      lit.visible = next !== undefined
      lit.userData.simulatedCelsius = next
      let count = 0
      for (let i = 0; i < 2; i++) {
        const number = next === undefined ? -1 : i ? next % 10 : Math.floor(next / 10)
        const code = next === undefined ? 'g' : !i && !number ? '' : codes[number]
        dashes[i]!.visible = code.includes('g')
        for (const [j, part] of segmentsAt.entries()) {
          if (!code.includes(part)) continue
          const base = (6 * i + j) * 6
          for (let k = 1; k < 5; k++) {
            triangles.array[count++] = base
            triangles.array[count++] = base + k
            triangles.array[count++] = base + k + 1
          }
        }
      }
      triangles.needsUpdate = true
      geo.setDrawRange(0, count)
    },
    dispose() {
      dashes.forEach((d, i) => { d!.visible = original[i] })
      lit.removeFromParent()
      geo.dispose()
      lit.material.dispose()
    },
  }
}
