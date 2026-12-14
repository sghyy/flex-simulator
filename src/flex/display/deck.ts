import type { DeckEdit } from '../runtime/deckConfiguration.ts'
import { branch, reservedBy, usbPort, type Assembly } from '../runtime/assembly.ts'
import {
  installTarget,
  isInstallPart,
  replacement,
  type InstallPart,
} from '../runtime/deckConfiguration.ts'

export type DeckControls = {
  assembly: () => Assembly
  start: (edit: DeckEdit) => void
}

// The LCD addresses two positions. The saved assembly has one physical carrier.
// Do not expose combined part keys or the carrier update as picker operations.
type Outer = 'stacker' | 'staging'
type Inner = 'magnetic' | 'chute' | 'chuteCovered'
const pairs = [
  ['magnetic', 'stacker', 'stackerMagnetic'],
  ['magnetic', 'staging', 'stagingMagnetic'],
  ['chute', 'stacker', 'stackerChute'],
  ['chute', 'staging', 'chuteStaging'],
  ['chuteCovered', 'stacker', 'stackerChuteCovered'],
  ['chuteCovered', 'staging', 'chuteStagingCovered'],
] as const satisfies readonly (readonly [Inner, Outer, InstallPart])[]
const innerParts: InstallPart[] = [
  'reader',
  'magnetic',
  'cycler',
  'temperature',
  'shaker',
  'vacuum',
  'trash',
  'chute',
  'chuteCovered',
]
const outerParts: Outer[] = ['staging', 'stacker']

export function carrierSlot(position: string) {
  return position.endsWith('4') ? position[0] + '3' : position
}

export function deckPosition(state: Assembly, slot: string) {
  const seat = carrierSlot(slot)
  const owner = reservedBy(state, seat)
  const root = owner ?? seat
  const part = state[root]?.part
  const pair = pairs.find(([, , key]) => key === part)
  const outside = seat !== slot
  const outer = pair?.[1] ?? (part === 'stacker' || part === 'staging' ? part : undefined)
  const inner = pair?.[0] ?? (!outer && isInstallPart(part) ? part : undefined)
  const fixture = outside ? outer : inner
  // In 10.1.0 only the uncovered standalone chute exposes an empty D4.
  const blocked =
    !!owner ||
    (!!part && !isInstallPart(part)) ||
    (outside
      ? !!inner && inner !== 'magnetic' && inner !== 'chute' && !outer
      : !!outer && !inner && !!state[seat + '+'])
  return { slot, owner, fixture, blocked, root, inner, outer, port: usbPort(state, root) }
}

export function hardwareChoices(state: Assembly, position: string) {
  const { fixture, blocked, root, inner, outer } = deckPosition(state, position)
  if (fixture || blocked || !/^[A-D][1-4]$/.test(position)) return []
  const outside = position.endsWith('4')
  const choices: { part: InstallPart; target: string; combined?: InstallPart }[] = []
  for (const part of outside ? outerParts : innerParts) {
    if (part.startsWith('vacuum') && position !== 'A3') continue
    if (!inner && !outer) {
      const target = installTarget(state, root, part, 'install')
      if (target) choices.push({ part, target })
      continue
    }
    const combined = pairs.find(([a, b]) => a === (inner ?? part) && b === (outer ?? part))?.[2]
    if (!combined) continue
    const plan = replacement(state, root, combined)
    // The carrier record may change. No other item can be evicted by a +.
    if (plan && plan.removed.length === 1 && plan.removed[0] === root)
      choices.push({ part, target: root, combined })
  }
  return choices
}

export function reviewRemoval(state: Assembly, position: string) {
  const { fixture, root, inner, outer, owner } = deckPosition(state, position)
  const current = state[root]?.part
  if (owner || !fixture || !isInstallPart(current) || !installTarget(state, root, current, 'remove')) return
  const outside = position.endsWith('4')
  const remaining = outside ? (inner === 'chuteCovered' ? 'chute' : inner) : outer
  const impact = remaining && replacement(state, root, remaining)
  if (remaining && !impact) return
  return {
    position,
    root,
    part: fixture,
    remaining,
    removeCover: outside && inner === 'chuteCovered',
    removed: (impact?.removed ?? branch(state, root)).filter((s) => s !== root),
    retained: impact?.retained ?? [],
  }
}
export type Review = NonNullable<ReturnType<typeof reviewRemoval>>

// A screen edit fully determines the outgoing and incoming configuration.
// Animation can only present this result. No timing or rendering dependency.
export function resolveDeckEdit(
  state: Assembly,
  position: string,
  action: DeckEdit['action'],
  part: InstallPart,
): DeckEdit {
  if (action === 'install') {
    const choice = hardwareChoices(state, position).find((c) => c.part === part)
    if (choice)
      return { state, position, action, part, root: choice.target, after: choice.combined ?? part }
  } else if (action === 'remove') {
    const review = reviewRemoval(state, position)
    if (review && review.part === part)
      return { state, position, action, part, root: review.root, after: review.remaining ?? null }
  }
  throw new Error('该位置的甲板配置已改变或不兼容')
}
