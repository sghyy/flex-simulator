import layout from '../../../data/assembly/fixtures.json' with { type: 'json' }
import { directUSB, fixtures, hardware, options, rows, slots, tools } from '../runtime/assembly.ts'
import { definitionFor } from '../runtime/devices.ts'
import { isSetupRecord, planHardware, type RunRequirements } from '../runtime/runSetup.ts'

const parts = [...new Set([...hardware, ...tools.flatMap((mount) => options(mount))])]
const plates: Record<string, { areasBySlot: Record<string, string[]> }> = layout.byId

function resolvePart(model: string) {
  if (parts.includes(model)) return model
  const choices = parts.filter((key) => definitionFor(key)?.model === model || fixtures[key]?.id === model)
  if (!choices.length) throw new Error('未知硬件型号 ' + model)
  if (choices.length !== 1) throw new Error(model + ' 需要指定具体配置 ' + choices.join(', '))
  return choices[0]
}

// Match the two addresses by their actual deck areas. A shared plate replaces
// the bare third-column site and retains the fourth-column working area.
function combine(slot: string, inner: string, outer: string) {
  const areas = (part: string) => plates[fixtures[part]?.id]?.areasBySlot[slot]
  const inside = areas(inner)
  const outside = areas(outer)
  if (inside && outside && !inside.some((area) => outside.includes(area))) {
    const required = [...inside, ...outside.filter((area) => area !== slot)]
    const matches = hardware.filter((part) => {
      const candidate = areas(part)
      return candidate?.length === required.length && required.every((area) => candidate.includes(area))
    })
    if (matches.length === 1) return matches[0]
  }
  throw new Error(slot + ' 与 ' + slot[0] + '4 的部件不能组合')
}

// A complete hardware requirement, independent of any live device. Ports use
// the same addresses as the input, even when two addresses share one plate.
export function hardwareTarget(
  positions: Readonly<Record<string, string>>,
  usbPorts?: Readonly<Record<string, number>>,
): RunRequirements {
  if (!isSetupRecord(positions) || (usbPorts !== undefined && !isSetupRecord(usbPorts)))
    throw new Error('运行前硬件要求无效')
  const mapped: Record<string, string> = {}
  const ports: Record<string, number> = {}
  for (const [slot, model] of Object.entries(positions)) {
    if (!slots.includes(slot) || typeof model !== 'string') throw new Error('无效的硬件或位置 ' + slot)
    mapped[slot] = resolvePart(model)
  }
  for (const [slot, port] of Object.entries(usbPorts ?? {})) {
    const part = mapped[slot]
    if (!Object.hasOwn(mapped, slot) || !(directUSB(part) || part.startsWith('stacker')))
      throw new Error('USB 配置无效 ' + slot)
    ports[slot.endsWith('4') ? slot[0] + '3' : slot] = port
  }
  for (const row of rows) {
    const slot = row + '3'
    const outer = mapped[row + '4']
    if (!outer) continue
    if (outer !== 'stacker' && outer !== 'staging') throw new Error(row + '4 需要堆栈或扩展板')
    mapped[slot] = mapped[slot] ? combine(slot, mapped[slot], outer) : outer
    delete mapped[row + '4']
  }
  const target = Object.freeze({
    positions: Object.freeze(mapped),
    ...(usbPorts === undefined ? {} : { usbPorts: Object.freeze(ports) }),
  })
  planHardware({}, target)
  return target
}
