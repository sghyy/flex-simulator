import { change } from '../../src/flex/runtime/assembly.ts'

const plateName = 'nest_96_wellplate_2ml_deep'
export function reviewAssembly(channels = 1) {
  let state = {}
  const layouts = {
    8: { left: 'eight50', C2: 'filter-50ul' },
    96: { left: 'head200', C2: 'adapter', 'C2+': 'plain-200ul' },
    1: {
      extension: 'grip',
      left: 'single50',
      B3: 'reader',
      D1: plateName,
      C2: 'plain-50ul',
      C1: 'shaker',
      'C1+': 'opentrons_96_deep_well_adapter',
    },
  }
  for (const [slot, part] of Object.entries(layouts[channels]))
    state = change(state, { kind: 'set', slot, part })
  return state
}
