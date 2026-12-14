import {
  branch,
  carrier,
  create,
  directUSB,
  reservedBy,
  towerSlots,
  usbPort,
  type Assembly,
  type Change,
} from './assembly.ts'

import {
  type DeckEdit,
  connections,
  installTarget,
  isInstallPart,
  replacement,
  type InstallAction,
  type InstallPart,
} from './deckConfiguration.ts'
export {
  installParts,
  installTarget,
  isInstallPart,
  replacement,
  type InstallAction,
  type InstallPart,
} from './deckConfiguration.ts'

// Durations are editorial timings (ms), not physical motor speeds.
// No browser, camera, scene graph or frame clock belongs to this timeline.
export type MotionStep = 'loosen' | 'lift' | 'align' | 'connect' | 'seat' | 'tighten'
export type InstallStep = MotionStep | 'choose' | 'plug' | 'done'
export type InstallLeg = {
  slot: string
  part: InstallPart
  action: 'install' | 'remove'
  shared: string[]
  plug: boolean
  accessoryOnly?: boolean
  port?: number
}
export type InstallPose = {
  leg: number
  step: InstallStep
  motion: MotionStep
  progress: number
  port?: number
  insertion: number
}

function path(part: InstallPart): [MotionStep, number][] {
  if (part === 'magnetic')
    return [
      ['align', 1200],
      ['seat', 1500],
    ]
  if (part === 'cycler')
    return [
      ['loosen', 8000],
      ['lift', 1600],
      ['align', 1400],
      ['connect', 2700],
      ['seat', 3200],
      ['tighten', 5200],
    ]
  if (part.startsWith('stacker'))
    return [
      ['loosen', 3600],
      ['lift', 1100],
      ['align', 3600],
      ['connect', 1800],
      ['seat', 1700],
      ['tighten', part === 'stacker' ? 5600 : 6800],
    ]
  const steps: [MotionStep, number][] = [
    ['loosen', 3600],
    ['lift', 1100],
  ]
  if (part === 'temperature') steps.push(['align', 950], ['connect', 2500], ['seat', 2300])
  else if (part === 'shaker') steps.push(['align', 1050], ['connect', 2500], ['seat', 1650])
  else if (part === 'reader') steps.push(['align', 1250], ['connect', 1850], ['seat', 2000])
  else steps.push(['align', 1200], ['seat', 1800])
  steps.push(['tighten', 3600])
  return steps
}

// A vacuum frame needs the neighbouring position clear, but leaves its tile.
// Only two carriers that use the same physical opening can skip that tile.
function cutouts(slot: string, part: InstallPart) {
  if (part === 'magnetic') return []
  return part === 'cycler' ? ['A1', 'B1'] : [slot]
}

function exchangeLegs(state: Assembly, removed: string[], mount?: InstallLeg) {
  const legs: InstallLeg[] = []
  if (mount?.accessoryOnly) {
    const previous = state[mount.slot]!.part
    const base = carrier(mount.part)
    if (previous !== base && isInstallPart(previous))
      legs.push({ ...mount, part: previous, action: 'remove' })
    if (mount.part !== base) legs.push(mount)
    return legs
  }
  const towers = towerSlots(state)
  const unplugHub = towers.every((slot) => removed.includes(slot)) && !mount?.part.startsWith('stacker')
  const openings = mount ? cutouts(mount.slot, mount.part) : []
  for (const slot of removed) {
    const part = state[slot]?.part
    if (!isInstallPart(part)) continue
    const shared = cutouts(slot, part).filter((k) => openings.includes(k))
    mount?.shared.push(...shared)
    const plug = directUSB(part) || (unplugHub && slot === towers.at(-1))
    legs.push({ slot, part, action: 'remove', shared, plug, port: plug ? usbPort(state, slot) : undefined })
  }
  if (mount) legs.push(mount)
  return legs
}

type Phase = { leg: number; step: Exclude<InstallStep, 'done'>; duration: number }
function timeline(legs: InstallLeg[]) {
  const phases: Phase[] = []
  for (const [leg, task] of legs.entries()) {
    const removing = task.action === 'remove'
    const sequence = path(task.accessoryOnly ? 'magnetic' : task.part)
    if (removing) {
      if (task.plug) phases.push({ leg, step: 'plug', duration: 1550 })
      sequence.reverse()
    }
    for (const [step, duration] of sequence) {
      // The cycler still has a rear cover and possibly an unshared plate.
      if (task.shared.length && task.part !== 'cycler' && (step === 'loosen' || step === 'lift')) continue
      phases.push({ leg, step, duration })
    }
    if (!removing && task.plug)
      phases.push({ leg, step: 'choose', duration: Infinity }, { leg, step: 'plug', duration: 1550 })
  }
  return phases
}

export function planInstall(
  state: Assembly,
  position: string,
  action: InstallAction,
  requested?: InstallPart,
) {
  const removing = action === 'remove'
  const part =
    requested ??
    (removing
      ? state[reservedBy(state, position) ?? position]?.part
      : action === 'install'
        ? 'temperature'
        : undefined)
  if (!isInstallPart(part)) throw new Error('该部件暂未开放引导装配')
  const impact = action === 'replace' ? replacement(state, position, part) : undefined
  const target = action === 'replace' ? impact?.slot : installTarget(state, position, part, action)
  if (!target) throw new Error('不可更改该位置的硬件')
  const slot = target
  const removed = removing ? branch(state, slot) : (impact?.removed ?? [])
  const retained = impact?.retained ?? []
  const candidate = removing
    ? undefined
    : impact?.sameUnit
      ? Object.freeze({ ...state[slot]!, part })
      : create(part)
  const hubPinned = state[towerSlots(state)[0]]?.hubPinned
  const { ports, plug, reuse } = removing
    ? { ports: [], plug: false, reuse: undefined }
    : connections(state, removed, part)
  const legs = exchangeLegs(
    state,
    removed,
    removing
      ? undefined
      : {
          slot,
          part,
          action: 'install',
          shared: [],
          plug,
          port: reuse,
          accessoryOnly: impact?.accessoryOnly,
        },
  )
  const phases = timeline(legs)
  let index = 0,
    elapsed = 0
  const current = (): InstallStep => phases[index]?.step ?? 'done'
  function pose(): InstallPose {
    const step = current()
    const leg = phases[index]?.leg ?? legs.length - 1
    const task = legs[leg]
    const reverse = task.action === 'remove'
    const p = step === 'done' ? 1 : elapsed / phases[index].duration
    const fixed = step === 'plug' || step === 'choose' || step === 'done'
    const simple = task.part === 'magnetic' || task.accessoryOnly
    const first = simple ? 'align' : 'loosen'
    const last = simple ? 'seat' : 'tighten'
    const end = step === 'done' && reverse
    return {
      leg,
      step,
      motion: fixed ? (end ? first : last) : step,
      progress: fixed ? (end ? 0 : 1) : reverse ? 1 - p : p,
      port: task.port,
      insertion: step === 'plug' ? (reverse ? 1 - p : p) : step === 'done' && task.plug && !reverse ? 1 : 0,
    }
  }
  function advance(ms: number) {
    if (ms < 0 || !Number.isFinite(ms)) throw new RangeError('Invalid elapsed time')
    // Suspended tabs and skipping never consume a pending user decision.
    while (current() !== 'done' && current() !== 'choose') {
      const remaining = phases[index].duration - elapsed
      if (ms < remaining) {
        elapsed += ms
        break
      }
      ms -= remaining
      index++
      elapsed = 0
    }
    return pose()
  }
  function choose(value: number) {
    if (current() !== 'choose' || !ports.includes(value)) return false
    legs[phases[index].leg].port = value
    index++
    elapsed = 0
    return true
  }
  function finish(actual: Assembly): Change {
    const port = legs.at(-1)!.port
    if (current() !== 'done' || (plug && !port) || actual !== state) throw new Error('装配未完成或已改变')
    if (!candidate) return { kind: 'set', slot, part: null, expected: state }
    const item =
      port === undefined || impact?.sameUnit
        ? candidate
        : Object.freeze({
            ...candidate,
            usbPort: port,
            ...(candidate.part.startsWith('stacker') && (plug || hubPinned)
              ? { hubPinned: true as const }
              : {}),
          })
    return impact
      ? { kind: 'replace', expected: state, slot, item, removed }
      : { kind: 'install', slot, item, expected: state }
  }
  return {
    slot,
    part,
    action,
    ports,
    legs,
    removed,
    retained,
    pose,
    advance,
    choose,
    finish,
    skip: () => advance(Number.MAX_SAFE_INTEGER),
  }
}
export type Installation = ReturnType<typeof planInstall>

// The device supplied the complete edit before any animation was requested.
// Only a shared carrier can be nonempty both before and after that edit.
export function animateDeckEdit({ state, root, after, part }: DeckEdit) {
  return planInstall(
    state,
    root,
    after === null ? 'remove' : state[root] ? 'replace' : 'install',
    after ?? part,
  )
}
