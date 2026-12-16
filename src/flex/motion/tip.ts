import { ejectorRiseMm, tipFit } from '../data/tipFit.ts'
import { base, heads, parentOf, support, tips } from '../runtime/assembly.ts'
import type { Devices } from '../runtime/devices.ts'
import { isNozzle, type PointMm } from '../runtime/spatial.ts'
import { home, leg } from './gantry.ts'

export type TipPlan = ReturnType<typeof planTip>

function reject(name: string): never {
  const error = new Error(name)
  error.name = name
  throw error
}

// Virtual GLB seating only. During the overlap the shell remains on its
// support until both representations have exactly the same world transform.
export function planTip(
  devices: Devices,
  id: string,
  slot: string,
  well: string,
  nozzle: string,
  attach: boolean,
) {
  if (typeof slot !== 'string' || typeof well !== 'string' || typeof attach !== 'boolean')
    reject('InvalidTipPreview')
  const initial = devices.assembly
  const tool = devices.byId(id)
  if (!tool || tool.definition?.kind !== 'pipette') reject('InstrumentNotLoadedError')
  const mount = tool.mount
  if (mount !== 'left' && mount !== 'right') reject('InstrumentNotLoadedError')
  const spatial = devices.spatial
  if (!isNozzle(tool, nozzle)) reject('MissingNozzle')
  const marker = spatial.anchorMm(tool, nozzle, home)
  if (!marker) reject('MissingNozzle')
  const rack = spatial.labware(slot)
  if (!rack || !tips.includes(rack.device.part)) reject('MissingTipRack')
  if (
    !/^[A-D][123]$/.test(base(slot)) ||
    !['deck', 'adapter'].includes(support(initial, slot) ?? '') ||
    rack.children.length
  )
    reject('InaccessibleTipRack')
  const linked = heads.includes(tool.part)
  if (linked && initial[parentOf(slot) ?? '']?.part !== 'adapter') reject('MissingTipRackAdapter')
  const { definition } = tool
  if (
    !('compatibleTipRackUris' in definition) ||
    !Array.isArray(definition.compatibleTipRackUris) ||
    !definition.compatibleTipRackUris.includes('opentrons/' + rack.load_name + '/' + rack.version)
  )
    reject('IncompatibleTipRack')
  if (!Object.hasOwn(rack.wells_by_name(), well)) reject('UnknownWell')
  const seat = rack.wells_by_name()[well]
  if (!seat.seatMm) reject('MissingTipSeat')
  const tip = attach ? seat.tip : spatial.tipAt(tool, nozzle)
  if (!tip || tip.origin !== seat) reject(attach ? 'TipNotPresent' : 'TipNotAttached')
  if (attach && spatial.tipAt(tool, nozzle)) reject('OccupiedNozzle')
  // An isolated nozzle is only drawn if the other markers on its head line
  // up with real seats. Partial arrays and multiple simultaneous contacts need
  // their own plan; never force the other nozzles through a rack.
  const anchors = Object.entries(tool.anchors)
  for (const [key, anchor] of anchors) {
    if (key === nozzle || !isNozzle(tool, key)) continue
    if (spatial.tipAt(tool, key)) reject('UnsupportedTipArray')
    const offset = tool.anchors[nozzle]
    if (
      !rack
        .wells()
        .some((w) =>
          w.seatMm?.every((v, i) => Math.abs(v - (seat.seatMm![i] + anchor[i] - offset[i])) < 0.00001),
        )
    )
      reject('UnsupportedTipArray')
  }
  const rackPosition = rack.worldMm(home)
  const seatMm = seat.seatMm.map((v, i) => v + rackPosition[i])
  const positionMm: PointMm = Object.freeze([seatMm[0], seatMm[1], seatMm[2]])
  const above = { ...home, x: positionMm[0] - marker[0], y: positionMm[1] - marker[1] }
  const { visualTipOverlapMm: overlap } = tipFit(tool)
  const entry = { ...above, [mount]: positionMm[2] - marker[2] }
  if (linked) entry.right = entry.left
  const target = { ...entry, [mount]: entry[mount] - overlap }
  if (linked) target.right = target.left
  if (!Object.values(target).every(Number.isFinite) || target[mount] >= 0 || above.x > 0 || above.y > 0)
    reject('UnreachablePreview')
  const approach = leg(home, above, linked)
  const descend = leg(above, entry, linked)
  const fit = leg(entry, target, linked)
  if (!approach || !descend || !fit) reject('UnreachablePreview')
  const entryMs = approach.duration + descend.duration
  const seatedMs = entryMs + fit.duration
  const contactMs = seatedMs + 90
  const duration = contactMs * 2
  const at = (ms: number) => {
    if (!(ms >= 0)) throw new RangeError('Invalid animation time')
    const elapsed = Math.min(ms, duration - ms)
    const pose =
      elapsed <= approach.duration
        ? approach.at(elapsed)
        : elapsed <= entryMs
          ? descend.at(elapsed - approach.duration)
          : fit.at(elapsed - entryMs)
    const attached = ms < contactMs ? !attach : attach
    const position: PointMm = attached
      ? [marker[0] + pose.x, marker[1] + pose.y, marker[2] + pose[mount] + overlap]
      : positionMm
    const overlapMm = attached ? overlap : Math.min(overlap, Math.max(0, entry[mount] - pose[mount]))
    return {
      pose: { ...pose },
      overlapMm,
      ejectorMm: ejectorRiseMm(tool, overlapMm),
      attached,
      positionMm: position,
      parentId: attached ? tool.id : seat.id,
    }
  }
  let done = false
  const commit = () => {
    if (done) return
    if (devices.assembly !== initial || !tip.valid || !tool.valid) reject('StaleLayout')
    if (attach) spatial.attachTip(tip, tool, nozzle)
    else {
      if (spatial.tipAt(tool, nozzle) !== tip) reject('StaleAttachment')
      spatial.returnTip(tip)
    }
    done = true
  }
  return Object.freeze({
    duration,
    contactMs,
    entryMs,
    seatedMs,
    tip,
    tool,
    rack,
    nozzle,
    attach,
    at,
    commit,
  })
}
