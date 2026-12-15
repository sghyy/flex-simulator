import {
  availableUsbPorts,
  create,
  directUSB,
  hardware,
  hardwareImpact,
  options,
  parentOf,
  reservedBy,
  slots,
  support,
  tools,
  towerSlots,
  usbPort,
  validate,
  type Assembly,
  type Instance,
} from './assembly.ts'

export type RunStrategy = 'verify' | 'simulate'
export type RunRequirements = {
  readonly positions: Readonly<Record<string, string>>
  readonly usbPorts?: Readonly<Record<string, number>>
}
export type HardwareDifference = Readonly<{
  slot: string
  kind: 'missing' | 'different' | 'extra' | 'usb' | 'blocked'
  actual?: string
  required?: string
  actualPort?: number
  requiredPort?: number
}>
export type HardwarePlan = {
  readonly initial: Assembly
  readonly next: Assembly
  readonly ready: boolean
  readonly changes: readonly HardwareDifference[]
}

type Draft = Record<string, Instance | undefined>

// A run describes the entire hardware layout. An omitted port is unconstrained.
export function hardwareRequirements(state: Assembly, includeUsb = false): RunRequirements {
  const positions: Record<string, string> = {}
  const usbPorts: Record<string, number> = {}
  for (const slot of slots) {
    const item = state[slot]
    if (!item || !(tools.includes(slot) || hardware.includes(item.part))) continue
    positions[slot] = item.part
    if (includeUsb) {
      const port = usbPort(state, slot)
      if (port !== undefined) usbPorts[slot] = port
    }
  }
  return Object.freeze({
    positions: Object.freeze(positions),
    ...(includeUsb ? { usbPorts: Object.freeze(usbPorts) } : {}),
  })
}

export function isSetupRecord(value: unknown) {
  if (!value || typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return false
  return Reflect.ownKeys(value).every((key) => {
    const field = Object.getOwnPropertyDescriptor(value, key)
    return typeof key === 'string' && field?.enumerable && 'value' in field
  })
}

function requestedHardware(state: Assembly, target: RunRequirements) {
  if (
    !isSetupRecord(target) ||
    Object.keys(target).some((k) => k !== 'positions' && k !== 'usbPorts') ||
    !isSetupRecord(target.positions) ||
    (target.usbPorts !== undefined && !isSetupRecord(target.usbPorts))
  )
    throw new Error('运行前硬件要求无效')
  for (const [slot, part] of Object.entries(target.positions)) {
    if (!slots.includes(slot) || !(tools.includes(slot) ? options(slot) : hardware).includes(part))
      throw new Error('无效的硬件或位置 ' + slot)
  }
  // Build in stable slot order so JSON property order cannot change auto-wiring.
  const draft: Draft = {}
  for (const slot of slots) {
    const part = target.positions[slot]
    if (!part) continue
    const old = state[slot]
    if (old?.part === part) draft[slot] = old
    else if (old && hardware.includes(old.part) && hardwareImpact(state, slot, part).sameUnit)
      draft[slot] = Object.freeze({ ...old, part })
    else draft[slot] = create(part)
  }
  return draft
}

// Claim explicit ports first. Only displaced connections are left for the
// normal assembly allocator to choose again, including simultaneous swaps.
function wire(state: Assembly, draft: Draft, ports: RunRequirements['usbPorts'] = {}) {
  const towers = towerSlots(draft)
  const oldTower = towerSlots(state)[0]
  const oldHub = oldTower ? usbPort(state, oldTower) : undefined
  const reserved = new Set<number>()
  let hub: number | undefined
  for (const [slot, port] of Object.entries(ports)) {
    if (!Object.hasOwn(draft, slot) || !Number.isInteger(port)) throw new Error('USB 配置无效 ' + slot)
    if (towers.includes(slot)) {
      if (hub !== undefined && hub !== port) throw new Error('堆栈集线器的 USB 接口不一致')
      if (port < 5 && port !== oldHub) throw new Error('新接入的堆栈集线器需要使用 USB 5–8')
      hub = port
    } else if (!directUSB(draft[slot]!.part)) throw new Error('该部件没有可配置的 USB 接口')
    reserved.add(port)
  }
  const reuseHub = oldHub !== undefined && !reserved.has(oldHub)
  const pinned = hub !== undefined || (reuseHub && state[oldTower]?.hubPinned)
  if (towers.length && hub === undefined) {
    if (reuseHub) hub = oldHub
    else {
      // New hubs must connect on the right. Free an unconstrained socket if
      // necessary, keeping already occupied sockets wherever possible.
      const right = availableUsbPorts({}).filter((p) => p >= 5 && !reserved.has(p))
      if (!right.length) throw new Error('堆栈集线器没有可用的右侧 USB 接口')
      const retained = Object.keys(draft)
        .filter((k) => directUSB(draft[k]!.part) && ports[k] === undefined)
        .map((k) => usbPort(state, k))
      if (right.every((p) => retained.includes(p))) hub = right[0]
    }
  }
  if (hub !== undefined) reserved.add(hub)
  for (const [slot, item] of Object.entries(draft)) {
    if (!item) continue
    const tower = towers.includes(slot)
    if (!tower && !directUSB(item.part)) continue
    const previous = usbPort(state, slot)
    const keep = previous && !reserved.has(previous) && directUSB(state[slot]!.part)
    const port = tower ? hub : (ports[slot] ?? (keep ? previous : undefined))
    const pin = tower && pinned ? true : undefined
    if (port === item.usbPort && pin === item.hubPinned) continue
    draft[slot] = Object.freeze({
      id: item.id,
      part: item.part,
      ...(port === undefined ? {} : { usbPort: port }),
      ...(pin ? { hubPinned: true as const } : {}),
    })
  }
}

export function planHardware(state: Assembly, target: RunRequirements): HardwarePlan {
  const draft = requestedHardware(state, target)
  wire(state, draft, target.usbPorts)
  const current = hardwareRequirements(state).positions
  const changes: HardwareDifference[] = []
  // Visit each parent before its children. A compatible socket on a different
  // carrier must not silently acquire a stack from the previous one.
  for (const slot of Object.keys(state).sort((a, b) => a.length - b.length || a.localeCompare(b))) {
    const item = state[slot]
    if (!item || current[slot]) continue
    const parent = parentOf(slot)
    if (
      draft[slot] ||
      reservedBy(draft, slot) ||
      (parent && draft[parent]?.id !== state[parent]?.id) ||
      support(draft, slot) !== support(state, slot) ||
      !options(slot, draft).includes(item.part)
    )
      changes.push({ slot, kind: 'blocked', actual: item.part })
    else draft[slot] = item
  }
  const next = validate(draft)
  for (const slot of slots) {
    const actual = current[slot]
    const required = target.positions[slot]
    if (!actual && !required) continue
    if (!actual) changes.push({ slot, kind: 'missing', required })
    else if (!required) changes.push({ slot, kind: 'extra', actual })
    else if (actual !== required) changes.push({ slot, kind: 'different', actual, required })
    else {
      const actualPort = usbPort(state, slot)
      const requiredPort = usbPort(next, slot)
      if (actualPort !== requiredPort)
        changes.push({ slot, kind: 'usb', actual, required, actualPort, requiredPort })
    }
  }
  const ready = !changes.length
  changes.forEach((difference) => Object.freeze(difference))
  return Object.freeze({ initial: state, next: ready ? state : next, ready, changes: Object.freeze(changes) })
}
