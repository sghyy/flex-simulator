import { hopperProfile, type Inventory } from './hopper.ts'
import hw from '../data/hardware.ts'
import stock from '../data/wares.json' with { type: 'json' }

export type Slot = string
export type Part = string
export type Instance = Readonly<{ id: string; part: Part; usbPort?: number; hubPinned?: true; inventory?: Inventory }>
export type Assembly = Readonly<Record<Slot, Instance | undefined>>
export type Layout = Record<string, string>
export type Change =
  | { kind: 'inventory'; slot: Slot; inventory?: Inventory }
  | { kind: 'set'; slot: Slot; part: Part | null; expected?: Assembly }
  | { kind: 'install'; slot: Slot; item: Instance; expected?: Assembly }
  | { kind: 'replace'; expected: Assembly; slot: Slot; item: Instance; removed: Slot[] }
  | { kind: 'move'; from: Slot; to: Slot }
  | { kind: 'preset'; name: Preset }
  | { kind: 'restore'; value: string }

type Ware = {
  key: string
  label: string
  caption?: string
  approximate?: boolean
  group: string
  parents: Partial<Record<string, number[]>>
}
type Fixture = { id: string; slots: string[]; areas: number[][] }
const vacuumVariants = ['vacuumShort', 'vacuumTall', 'vacuumSpacerShort', 'vacuumSpacerTall']
export const fixtures: Record<string, Fixture> = {
  ...hw.fixtures,
  ...Object.fromEntries(vacuumVariants.map((k) => [k, hw.fixtures.vacuum])),
}
export const wares = new Map<string, Ware>((stock as Ware[]).map((w) => [w.key, w]))
export const tools = ['left', 'right', 'extension', 'roof']
export const rows = ['A', 'B', 'C', 'D']
export const deck = rows.flatMap((row) => [1, 2, 3, 4].map((col) => row + col))
export const slots = [...tools, ...deck]
export const heads = ['head200', 'head1000']
const pipettes = ['single50', 'single1000', 'eight50', 'eight1000', ...heads]
const modules = ['temperature', 'shaker', 'magnetic', 'cycler', 'reader', 'stacker', 'vacuum']
export const hardware = [...modules, ...Object.keys(fixtures).filter((k) => !modules.includes(k))]
export const tips = Object.keys(hw.variants)
const racks = ['rack', 'covered', ...tips]
export const labels: Record<string, string> = {
  single50: '单通道 50 µL',
  single1000: '单通道 1000 µL',
  eight50: '八通道 50 µL',
  eight1000: '八通道 1000 µL',
  head200: '96 通道 200 µL',
  head1000: '96 通道 1000 µL',
  grip: 'Flex 夹爪',
  hepa: 'HEPA / UV 顶罩',
  rack: '空枪头盒',
  covered: '带盖空盒',
  adapter: '金属适配器',
  lid: '枪头盒盖',
  temperature: '温控模块 Gen 2',
  shaker: '加热振荡模块',
  magnetic: '磁力块',
  cycler: '热循环模块 Gen 2',
  reader: '吸光度读板仪',
  stacker: 'Flex 堆栈模块',
  vacuum: '真空模块',
  vacuumShort: '真空 · 短围框',
  vacuumTall: '真空 · 高围框',
  vacuumSpacerShort: '真空 · 旧版短垫块',
  vacuumSpacerTall: '真空 · 旧版高垫块',
  trash: '废料桶',
  chute: '废料槽',
  chuteCovered: '带盖废料槽',
  staging: '扩展板',
  chuteStaging: '扩展板 + 废料槽',
  chuteStagingCovered: '扩展板 + 带盖废料槽',
  stackerChute: '堆栈 + 废料槽',
  stackerChuteCovered: '堆栈 + 带盖废料槽',
  stackerMagnetic: '堆栈 + 磁力块',
  stagingMagnetic: '扩展板 + 磁力块',
  ...Object.fromEntries(
    tips.map((t) => [
      t,
      (t.startsWith('filter') ? '滤芯' : '标准') + ' · ' + t.split('-')[1].replace('ul', ' µL'),
    ]),
  ),
  ...Object.fromEntries([...wares.values()].map((w) => [w.key, w.caption ?? w.label])),
}
export function category(key: string) {
  if (vacuumVariants.includes(key)) return '真空附件'
  if (modules.includes(key)) return '模块'
  if (hardware.includes(key)) return '固定件'
  if (tips.includes(key) || ['rack', 'covered', 'lid', 'adapter'].includes(key)) return '枪头盒'
  return wares.get(key)?.group ?? '工具'
}
// The factory layout is independent of the optional showroom demonstration.
export function openingAssembly(): Assembly {
  return change({}, { kind: 'set', slot: 'A3', part: 'trash' })
}

export const presets = {
  showcase: '展示配置',
  full: '满配展示',
  optics: '读板与堆栈',
  vacuum: '真空与扩展',
  empty: '恢复空载',
}
export type Preset = keyof typeof presets
const layouts: Record<Preset, Layout> = {
  empty: {},
  showcase: {
    left: 'single1000',
    right: 'eight50',
    extension: 'grip',
    B1: 'rack',
    C2: 'covered',
    D1: 'adapter',
    D3: 'rack',
  },
  full: {
    left: 'head1000',
    extension: 'grip',
    roof: 'hepa',
    B1: 'cycler',
    A2: 'plain-200ul',
    A3: 'stacker',
    A4: 'filter-200ul',
    'A3+': 'nest_12_reservoir_15ml',
    B2: 'magnetic',
    'B2+': 'nest_96_wellplate_2ml_deep',
    B3: 'reader',
    C1: 'temperature',
    'C1+': 'opentrons_96_well_aluminum_block',
    C2: 'corning_96_wellplate_360ul_flat',
    C3: 'shaker',
    'C3+': 'opentrons_96_flat_bottom_adapter',
    D1: 'trash',
    D2: 'adapter',
    'D2+': 'filter-1000ul',
    D3: 'staging',
    'D3+': 'nest_1_reservoir_195ml',
    D4: 'plain-50ul',
  },
  optics: {
    left: 'single50',
    right: 'eight1000',
    extension: 'grip',
    A1: 'trash',
    A3: 'reader',
    B3: 'stackerMagnetic',
    'B3+': 'nest_96_wellplate_2ml_deep',
    B4: 'plain-200ul',
    C3: 'staging',
    'C3+': 'corning_384_wellplate_112ul_flat',
    C4: 'filter-50ul',
    D1: 'temperature',
    C2: 'plain-1000ul',
    B2: 'nest_12_reservoir_15ml',
    D3: 'chuteCovered',
  },
  vacuum: {
    left: 'head200',
    extension: 'grip',
    A3: 'vacuumShort',
    B1: 'shaker',
    C1: 'temperature',
    C3: 'stagingMagnetic',
    C4: 'plain-20ul',
    D3: 'chuteStaging',
    D4: 'filter-200ul',
    D2: 'adapter',
    'D2+': 'plain-200ul',
    'D2++': 'lid',
    D1: 'nest_96_wellplate_2ml_deep',
  },
}

// '+' is the next physical seat above its parent. A4–D4 sit on a third-column fixture.
export function base(slot: string) {
  return slot.split('+')[0]
}
export const parentOf = (slot: string) =>
  slot.endsWith('+') ? slot.slice(0, -1) : /^[A-D]4$/.test(slot) ? slot[0] + '3' : undefined
export function reservedBy(s: Assembly, slot: string): string | undefined {
  if (slot === 'right' && heads.includes(s.left?.part ?? '')) return 'left'
  if (slot === 'A1' && s.B1?.part === 'cycler') return 'B1'
  if (slot === 'B3' && s.A3?.part?.startsWith('vacuum')) return 'A3'
}
export function primary(slot: string, p: string) {
  if (slot === 'right' && heads.includes(p)) return 'left'
  if (slot === 'A1' && p === 'cycler') return 'B1'
  if (slot === 'B3' && p.startsWith('vacuum')) return 'A3'
  return slot
}
// All addresses resolving to the same owner form a single footprint.
// A vertical seat is never a neighbouring deck position.
export function occupiedSlots(slot: Slot, part: Part) {
  if (!slots.includes(slot)) return [slot]
  const owner = primary(slot, part)
  return slots.filter((key) => primary(key, part) === owner)
}

export function support(s: Assembly, slot: string): string | undefined {
  const parent = parentOf(slot)
  if (!parent) return deck.includes(slot) ? 'deck' : undefined
  const p = s[parent]?.part
  if (!p) return
  if (slot.endsWith('4')) {
    if (['staging', 'stagingMagnetic', 'chuteStaging', 'chuteStagingCovered'].includes(p)) return 'staging'
    if (p.startsWith('stacker')) return 'stacker'
    return
  }
  if (['staging', 'stacker'].includes(p)) return 'deck'
  if (['stackerMagnetic', 'stagingMagnetic'].includes(p)) return 'magnetic'
  return p
}
// A shared fixture occupies the physical slot in the assembly tree.
// Its ordinary deck surface still belongs to the public column-3 address.
export function labwareSlot(assembly: Assembly, id: string) {
  return /^[A-D]3$/.test(id) && support(assembly, id + '+') === 'deck' ? id + '+' : id
}

export function options(slot: string, s: Assembly = {}): Part[] {
  if (slot === 'left' || slot === 'right') return [...pipettes]
  if (slot === 'extension') return ['grip']
  if (slot === 'roof') return ['hepa']
  if (!/^[A-D][1-4]\+{0,3}$/.test(slot)) return []
  const k = support(s, slot)
  if (!k) return []
  if (k === 'adapter') return racks.slice()
  if (k === 'rack' || tips.includes(k)) return ['lid']
  const out: string[] = []
  if (k === 'deck' || k === 'staging' || k === 'stacker')
    out.push('rack', 'covered', ...(k === 'deck' ? ['adapter'] : []), ...tips)
  if (!parentOf(slot)) {
    for (const p of hardware) if (fixtures[p].slots.includes(primary(slot, p))) out.push(p)
  }
  for (const w of wares.values()) if (Object.hasOwn(w.parents, k)) out.push(w.key)
  return out
}

// Vector in the parent's right-handed, Z-up frame. Converted once on projection.
export function localMm(s: Assembly, slot: string): number[] {
  const parent = parentOf(slot)
  if (!parent)
    return s[slot]?.part === 'adapter'
      ? hw.adapterMm
      : (wares.get(s[slot]!.part)?.parents.deck ?? [0, 0, 0])
  const key = s[slot]!.part
  const p = s[parent]!.part
  const k = support(s, slot)!
  let anchor = [0, 0, 0]
  if (slot.endsWith('4')) anchor = k === 'staging' ? fixtures.staging.areas[1] : fixtures.stacker.areas[0]
  else if (k === 'magnetic') anchor = fixtures.magnetic.areas[0]
  else if (k === 'deck') anchor = [0, 0, 0]
  else if (hardware.includes(p)) anchor = fixtures[p].areas[0]
  else if (k === 'adapter') anchor = hw.overAdapterMm
  else if (key === 'lid') anchor = hw.lidMm
  const shift = key === 'adapter' ? hw.adapterMm : wares.get(key)?.parents[k]
  return anchor.map((n, i) => n + (shift?.[i] ?? 0))
}
export function branch(s: Assembly, slot: string) {
  return Object.keys(s).filter(
    (v) => v === slot || v.startsWith(slot + '+') || (/^[A-D]3$/.test(slot) && base(v) === slot[0] + '4'),
  )
}
// Preview and commit share this check. Keep an existing stack only while each
// seat is still present and compatible, including an adjacent fourth column.
export function displaced(s: Assembly, slot: string, part: Part | null) {
  const descendants = branch(s, slot)
    .filter((k) => k !== slot)
    .sort((a, b) => a.length - b.length || a.localeCompare(b))
  if (!part) return descendants
  const trial = { ...s, [slot]: { id: 'preview', part } }
  return descendants.filter((k) => {
    if (options(k, trial).includes(s[k]!.part)) return false
    delete trial[k]
    return true
  })
}

// The catalog encodes fitted accessories in the part key. The actual
// carrier still has the same identity when only its accessory changes.
export function carrier(part: Part) {
  return part.startsWith('vacuum') ? 'vacuum' : part.replace(/(Magnetic|Covered)$/, '')
}

// Count real owners, not empty cells reserved by a neighbouring device.
// Only the new primary seat can preserve an existing rack or fourth column.
export function hardwareImpact(s: Assembly, slot: Slot, part: Part) {
  const footprint = occupiedSlots(slot, part)
  const roots = new Set(footprint.map((k) => reservedBy(s, k) ?? k))
  const removed: Slot[] = []
  const retained: Slot[] = []
  for (const root of roots) {
    if (!s[root]) continue
    const lost = displaced(s, root, root === slot ? part : null)
    removed.push(root, ...lost)
    for (const k of branch(s, root)) if (k !== root && !lost.includes(k)) retained.push(k)
  }
  const previous = s[slot]?.part
  const accessoryOnly = !!previous && previous !== part && carrier(previous) === carrier(part)
  // The outer unit survives a change of the shared waste-chute adapter.
  // Its physical plate can move without allocating a new tower or hub.
  const sameUnit =
    accessoryOnly ||
    (!!previous &&
      ((previous.startsWith('stacker') && part.startsWith('stacker')) ||
        (/staging/i.test(previous) && /staging/i.test(part))))
  return { slot, removed, retained, accessoryOnly, sameUnit }
}
export function create(part: Part): Instance {
  const id = crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-')
  return Object.freeze({ id, part })
}

// Store the number printed on the host, independent of the scene's socket indices.
// A stacker's upstream port belongs to the shared hub, not its individual S lead.
const hostPorts = [1, 2, 3, 4, 5, 6, 7, 8]
export const directUSB = (part: Part) => ['temperature', 'shaker', 'cycler', 'reader'].includes(part)
export const towerSlots = (s: Assembly) =>
  rows.map((r) => r + '3').filter((k) => s[k]?.part.startsWith('stacker'))
const preferred = (slot: Slot) => rows.indexOf(slot[0]) + (slot[1] === '1' ? 1 : 5)

export function usbPort(s: Assembly, slot: Slot): number | undefined {
  const item = s[slot]
  if (!item) return
  if (item.usbPort !== undefined) return item.usbPort
  // Also support the old, unnumbered layouts used for static previews.
  if (directUSB(item.part)) return preferred(slot)
  if (item.part.startsWith('stacker')) return preferred(towerSlots(s)[0])
}
export function availableUsbPorts(s: Assembly, slot?: Slot): number[] {
  const occupied = new Set(
    Object.keys(s)
      .filter((k) => k !== slot)
      .map((k) => usbPort(s, k)),
  )
  return hostPorts.filter((port) => !occupied.has(port))
}
function checkUsbChoice(s: Assembly, slot: Slot, port: number) {
  if (!hostPorts.includes(port)) throw new Error('USB 接口编号无效')
  if (!availableUsbPorts(s, slot).includes(port)) throw new Error('USB 接口已占用')
}

// Only fill unassigned sockets on a new snapshot. A requested socket must be
// free, even when its current owner was connected by a legacy preset.
function connectModules(next: Record<Slot, Instance | undefined>, previous?: Assembly) {
  const free = new Set(hostPorts)
  const pending: Slot[] = []
  const towers = towerSlots(next)
  // Explicitly chosen hub ports survive changes to the rear-most tower.
  // Old automatic layouts continue to follow that tower as before.
  const pinned = towers.some((k) => next[k]?.hubPinned)
  const hubChanged = !pinned && previous !== undefined && towers[0] !== towerSlots(previous)[0]
  let hub: number | undefined
  function claim(port: number) {
    if (!hostPorts.includes(port)) throw new Error('USB 接口编号无效')
    if (!free.delete(port)) throw new Error('USB 接口已占用')
    return port
  }
  function choose(slot: Slot) {
    const target = preferred(slot)
    const sameSide = [...free].find((port) => port <= 4 === target <= 4)
    const port = free.has(target) ? target : (sameSide ?? [...free][0])
    if (port === undefined) throw new Error('没有可用的 USB 接口')
    return claim(port)
  }
  for (const [slot, item] of Object.entries(next)) {
    if (!item) continue
    const port = item.usbPort
    if (
      item.hubPinned !== undefined &&
      (item.hubPinned !== true || !towers.includes(slot) || port === undefined)
    )
      throw new Error('集线器的 USB 记录无效')
    if (directUSB(item.part)) {
      if (port !== undefined) claim(port)
      else pending.push(slot)
    } else if (towers.includes(slot)) {
      if (hubChanged || port === undefined) continue
      if (hub !== undefined && port !== hub) throw new Error('堆栈集线器的 USB 接口不一致')
      hub ??= claim(port)
    } else if (port !== undefined) throw new Error('该部件没有可配置的 USB 接口')
  }
  if (towers.length) {
    hub ??= choose(towers[0])
    for (const slot of towers)
      if (next[slot]!.usbPort !== hub || (pinned && !next[slot]!.hubPinned))
        next[slot] = Object.freeze({
          ...next[slot]!,
          usbPort: hub,
          ...(pinned ? { hubPinned: true as const } : {}),
        })
  }
  for (const slot of pending) next[slot] = Object.freeze({ ...next[slot]!, usbPort: choose(slot) })
}

function checkSlot(s: Assembly, slot: string) {
  if (typeof slot !== 'string' || !options(slot, s).length) throw new Error('找不到该安装位置')
  const used = reservedBy(s, slot)
  if (used) throw new Error('位置已被 ' + used + ' 占用')
}
export function validate(next: Record<Slot, Instance | undefined>, previous?: Assembly): Assembly {
  const ids = new Set<string>()
  for (const [slot, item] of Object.entries(next)) {
    checkSlot(next, slot)
    if (!item || primary(slot, item.part) !== slot || !options(slot, next).includes(item.part))
      throw new Error(slot + ' 与所选部件不兼容')
    if (typeof item.id !== 'string' || !item.id.trim() || item.id.length > 128 || ids.has(item.id))
      throw new Error('部件实例编号无效或重复')
    if (item.inventory !== undefined) {
      if (!item.part.startsWith('stacker')) throw Error('Inventory requires a stacker')
      hopperProfile(item.inventory)
      Object.freeze(item.inventory)
    }
    ids.add(item.id)
  }
  connectModules(next, previous)
  return Object.freeze(next)
}
function loadLayout(
  layout: Layout,
  records: Record<string, Pick<Instance, 'id' | 'usbPort' | 'hubPinned' | 'inventory'>> = {},
) {
  if (
    !layout ||
    typeof layout !== 'object' ||
    Array.isArray(layout) ||
    Object.keys(layout).length > 68 ||
    Object.values(layout).some((k) => typeof k !== 'string') ||
    !records ||
    typeof records !== 'object' ||
    Array.isArray(records)
  )
    throw new Error('配置文件无效')
  for (const [slot, record] of Object.entries(records))
    if (
      !Object.hasOwn(layout, slot) ||
      !hardware.includes(layout[slot]) ||
      !record ||
      typeof record.id !== 'string'
    )
      throw new Error('硬件配置无效')
  return validate(
    Object.fromEntries(
      Object.entries(layout).map(([slot, part]) => {
        if (!Object.hasOwn(records, slot)) return [slot, create(part)]
        const { id, usbPort, hubPinned, inventory } = records[slot]
        return [
          slot,
          Object.freeze({
            id,
            part,
            ...(usbPort === undefined ? {} : { usbPort }),
            ...(inventory === undefined ? {} : { inventory }),
            ...(hubPinned === undefined ? {} : { hubPinned }),
          }),
        ]
      }),
    ),
  )
}
export function serialize(s: Assembly) {
  // The original positions map remains readable by older layout importers.
  const records = Object.entries(s)
    .filter(([, item]) => hardware.includes(item!.part))
    .map(([slot, item]) => [slot, { id: item!.id, usbPort: usbPort(s, slot), hubPinned: item!.hubPinned, inventory: item!.inventory }])
  return JSON.stringify({
    format: 'flex-static/1',
    software: hw.robotSoftware,
    positions: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v!.part])),
    hardware: records.length ? Object.fromEntries(records) : undefined,
  })
}
export function change(s: Assembly, command: Change | { kind: 'usb'; slot: Slot; port: number }): Assembly {
  // A delayed guided commit may not overwrite changes made after confirmation.
  if ('expected' in command && command.expected !== s) throw new Error('装配已改变，请重新确认')
  switch (command.kind) {
    case 'preset':
      if (!Object.hasOwn(layouts, command.name)) throw new Error('找不到该配置')
      return loadLayout(layouts[command.name])
    case 'restore': {
      let file
      try {
        file = JSON.parse(command.value)
      } catch {
        throw new Error('配置文件解析失败')
      }
      if (file?.format !== 'flex-static/1' || file?.software !== hw.robotSoftware)
        throw new Error('配置文件版本不匹配')
      return loadLayout(file.positions, file.hardware)
    }
    case 'inventory': {
      const item = s[command.slot]
      if (!item?.part.startsWith('stacker')) throw Error('Inventory requires a stacker')
      const { inventory: previous, ...rest } = item
      const inventory = command.inventory
      if (inventory) hopperProfile(inventory)
      if (previous?.part === inventory?.part && previous?.count === inventory?.count) return s
      return validate({ ...s, [command.slot]: Object.freeze(inventory ? { ...rest, inventory } : rest) }, s)
    }
    case 'usb': {
      const { slot, port } = command
      const item = s[slot]
      if (!item || !directUSB(item.part)) throw new Error('该位置没有可配置的 USB 接口')
      checkUsbChoice(s, slot, port)
      if (item.usbPort === port) return s
      return validate({ ...s, [slot]: Object.freeze({ ...item, usbPort: port }) }, s)
    }
    case 'set': {
      const { slot, part } = command
      checkSlot(s, slot)
      if (part !== null && !options(slot, s).includes(part)) throw new Error('该位置与所选部件不兼容')
      if ((s[slot]?.part ?? null) === part) return s
      const target = part ? primary(slot, part) : slot
      const next = { ...s }
      if (target !== slot && s[target]) throw new Error('主位置 ' + target + ' 已占用')
      delete next[slot]
      for (const key of displaced(s, slot, part)) delete next[key]
      if (part) {
        const old = s[slot]
        next[target] = old?.part.startsWith('stacker') && part.startsWith('stacker')
          ? Object.freeze({ ...old, part }) : create(part)
      }
      return validate(next, command.expected ? undefined : s)
    }
    case 'replace':
    case 'install': {
      const { slot, item } = command
      const next = { ...s }
      let sameCarrier = false
      if (command.kind === 'replace') {
        if (
          command.expected !== s ||
          !/^[A-D][123]$/.test(slot) ||
          !hardware.includes(item.part) ||
          !fixtures[item.part].slots.includes(slot) ||
          item.part.startsWith('vacuumSpacer') ||
          s[slot]?.part === item.part
        )
          throw new Error('更换目标已改变或不兼容')
        const { removed, sameUnit } = hardwareImpact(s, slot, item.part)
        sameCarrier = sameUnit
        if (
          !removed.length ||
          removed.length !== command.removed.length ||
          removed.some((k, i) => command.removed[i] !== k)
        )
          throw new Error('更换范围与确认清单不符')
        for (const k of removed) delete next[k]
      }
      checkSlot(next, slot)
      if (next[slot]) throw new Error('目标位置已占用')
      if (
        sameCarrier &&
        (s[slot]?.id !== item.id ||
          s[slot]?.usbPort !== item.usbPort ||
          s[slot]?.hubPinned !== item.hubPinned)
      )
        throw new Error('更换附件不能修改原主体或接线')
      if (!item.id || (!sameCarrier && Object.values(s).some((other) => other?.id === item.id)))
        throw new Error('物件已经装入设备')
      if (
        command.expected &&
        (directUSB(item.part) || item.part.startsWith('stacker')) &&
        item.usbPort === undefined
      )
        throw new Error('未选择 USB 接口')
      if (item.usbPort !== undefined) {
        const tower = item.part.startsWith('stacker')
        if (!directUSB(item.part) && !tower) throw new Error('该部件没有可配置的 USB 接口')
        const shared = tower && towerSlots(next)[0]
        if (shared) {
          if (usbPort(next, shared) !== item.usbPort) throw new Error('集线器的 USB 接口不一致')
        } else checkUsbChoice(next, slot, item.usbPort)
      }
      next[slot] = Object.isFrozen(item) ? item : Object.freeze({ ...item })
      return validate(next)
    }
    case 'move': {
      const { from, to } = command
      checkSlot(s, from)
      const item = s[from]
      if (!item) throw new Error('原位置没有可移动的部件')
      checkSlot(s, to)
      if (s[to]) throw new Error('目标位置已占用，请选择空位')
      if (!options(to, s).includes(item.part)) throw new Error('该位置与所选部件不兼容')
      const target = primary(to, item.part)
      const moving = branch(s, from)
      if (s[target] || moving.includes(parentOf(to) ?? '')) throw new Error('目标位置已占用')
      const next = { ...s }
      for (const key of moving) delete next[key]
      for (const key of moving) {
        const dest = key.startsWith(from) ? target + key.slice(from.length) : target[0] + key.slice(1)
        if (next[dest]) throw new Error('目标位置已占用')
        next[dest] = s[key]
      }
      return validate(next, s)
    }
    default:
      throw new Error('未知的配置操作')
  }
}
export function destination(s: Assembly, from: string, slot: string) {
  const part = s[from]?.part
  if (!part) return
  let candidate = slot
  while (s[candidate] && candidate.length < 6) candidate += '+'
  if (!options(candidate, s).includes(part)) return
  try {
    change(s, { kind: 'move', from, to: candidate })
    return candidate
  } catch {
    return
  }
}
