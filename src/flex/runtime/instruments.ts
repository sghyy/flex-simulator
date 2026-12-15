import { create, heads, reservedBy, type Assembly, type Change } from './assembly.ts'

export type InstrumentMount = 'left' | 'right' | 'extension'
export const singleMountParts = ['single50', 'single1000', 'eight50', 'eight1000'] as const
export const dualMountParts = ['head200', 'head1000'] as const
export type InstrumentPart = (typeof singleMountParts)[number] | (typeof dualMountParts)[number] | 'grip'
export type InstrumentAction =
  | 'front'
  | 'front96'
  | 'lower96'
  | 'home'
  | 'unlockCarriage'
  | 'lockCarriage'
  | 'fitPlate'
  | 'removePlate'
  | 'attach'
  | 'attach96'
  | 'detach'
  | 'check'
  | 'attachProbe'
  | 'removeProbe'
  | 'removeChute'
  | 'returnChute'
  | 'calibrate'
  | 'frontPin'
  | 'rearPin'
  | 'storePin'
  | 'calibrateFront'
  | 'calibrateRear'

export type InstrumentControls = {
  canStart?: () => boolean
  assembly: () => Assembly
  play: (action: InstrumentAction, mount: InstrumentMount) => Promise<InstrumentPart | null>
  end: () => void
}

export function instrumentAt(state: Assembly, mount: InstrumentMount) {
  return (state[mount]?.part ?? null) as InstrumentPart | null
}

export function selectableTools(
  state: Assembly,
  mount: InstrumentMount,
  dual: boolean,
): readonly InstrumentPart[] {
  if (state[mount] || reservedBy(state, mount)) return []
  if (dual) return mount === 'left' && !state.right ? dualMountParts : []
  return mount === 'extension' ? ['grip'] : singleMountParts
}

// The app receives an identity only once a real change has been verified.
// Calibration, probing and the temporary plate cannot produce assembly edits.
export function instrumentChange(
  state: Assembly,
  mount: InstrumentMount,
  part: InstrumentPart,
  remove: boolean,
): Change {
  if (remove) {
    if (instrumentAt(state, mount) !== part) throw new Error('Instrument changed before release')
    return { kind: 'set', slot: mount, part: null, expected: state }
  }
  if (!selectableTools(state, mount, heads.includes(part)).includes(part))
    throw new Error('Instrument mount unavailable')
  return { kind: 'install', slot: mount, item: create(part), expected: state }
}
