import {
  availableUsbPorts,
  directUSB,
  hardwareImpact,
  fixtures,
  primary,
  towerSlots,
  usbPort,
  type Assembly,
} from './assembly.ts'

// Physical carriers supported by the simulator, including preassembled variants
// in saved layouts. The device picker offers individual items only.
export const installParts = [
  'temperature',
  'shaker',
  'magnetic',
  'cycler',
  'reader',
  'stacker',
  'vacuum',
  'vacuumShort',
  'vacuumTall',
  'trash',
  'staging',
  'stagingMagnetic',
  'chute',
  'chuteCovered',
  'chuteStaging',
  'chuteStagingCovered',
  'stackerChute',
  'stackerChuteCovered',
  'stackerMagnetic',
] as const
const legacy = ['vacuumSpacerShort', 'vacuumSpacerTall'] as const
export type InstallPart = (typeof installParts)[number] | (typeof legacy)[number]
export function isInstallPart(part: string | undefined): part is InstallPart {
  return installParts.some((id) => id === part) || legacy.some((id) => id === part)
}
export type InstallAction = 'install' | 'remove' | 'replace'

export function connections(state: Assembly, removed: string[], part: InstallPart) {
  const remaining = { ...state }
  for (const k of removed) delete remaining[k]
  const hub = towerSlots(state)[0]
  const reuse = hub && part.startsWith('stacker') ? usbPort(state, hub) : undefined
  const plug = directUSB(part) || (part.startsWith('stacker') && reuse === undefined)
  // The Stacker power/data hub uses one upstream port on the right.
  // Reuse a hub already wired in the layout, including older saved layouts.
  const ports = plug ? availableUsbPorts(remaining) : []
  return { plug, reuse, ports: part.startsWith('stacker') ? ports.filter((n) => n >= 5) : ports }
}

// Occupancy is never an implicit replacement. Both the screen and a delayed
// command resolve the same positions and the same list of affected objects.
function target(position: string, part: InstallPart) {
  if (!isInstallPart(part) || !/^[A-D][123]$/.test(position)) return
  const slot = primary(position, part)
  if (fixtures[part].slots.includes(slot)) return slot
}

export function replacement(state: Assembly, position: string, part: InstallPart) {
  const slot = target(position, part)
  if (!slot || part.startsWith('vacuumSpacer') || state[slot]?.part === part) return
  const impact = hardwareImpact(state, slot, part)
  if (!impact.removed.length) return
  const { plug, ports } = connections(state, impact.removed, part)
  if (!plug || ports.length) return impact
}

export function installTarget(
  state: Assembly,
  position: string,
  part: InstallPart,
  action: InstallAction,
): string | undefined {
  if (action === 'replace') return replacement(state, position, part)?.slot
  const slot = target(position, part)
  if (!slot) return
  if (action === 'remove') return state[slot]?.part === part ? slot : undefined
  if (
    action !== 'install' ||
    part.startsWith('vacuumSpacer') ||
    hardwareImpact(state, slot, part).removed.length
  )
    return
  const { plug, ports } = connections(state, [], part)
  if (!plug || ports.length) return slot
}

export type DeckEdit = Readonly<{
  state: Assembly
  position: string
  action: 'install' | 'remove'
  part: InstallPart
  root: string
  after: InstallPart | null
}>
