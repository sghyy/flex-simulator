import { ejectorRiseMm, tipFit } from '../data/tipFit.ts'
import { base, heads, parentOf, support, tips } from '../runtime/assembly.ts'
import type { Devices } from '../runtime/devices.ts'
import { isNozzle, type PointMm, type TipMatch } from '../runtime/spatial.ts'
import { home, leg, type RigPose } from './gantry.ts'
import { checkTipPath } from './tipClearance.ts'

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
  requestedLayout?: string,
  previous?: RigPose,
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
  const available = tool.definition?.nozzleLayouts
  const held = spatial.heldTips(tool)
  const current = held.length ? spatial.attachment(held[0].tip)?.layout : undefined
  const layout =
    requestedLayout ??
    (attach ? undefined : current) ??
    (tool.definition?.channels === 1 ? 'SingleA1' : 'Full')
  if (!available || typeof layout !== 'string' || !Object.hasOwn(available, layout))
    reject('UnknownNozzleLayout')
  const selected = new Set(available[layout])
  if (!selected.has(nozzle)) reject('InactiveNozzle')
  if (linked) {
    const adapter = initial[parentOf(slot) ?? '']?.part === tipFit(tool).adapter
    if (adapter !== (selected.size === tool.definition?.channels))
      reject(adapter ? 'UnexpectedTipRackAdapter' : 'MissingTipRackAdapter')
  }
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
  if (attach && held.length) reject('OccupiedNozzle')
  if (!attach && ((current && layout !== current) || held.length !== selected.size)) reject('StaleAttachment')
  // Layout order and instance order differ. Match in model space and keep
  // the user's chosen visual reference first, even on a non-corner pick.
  const matches: TipMatch[] = [Object.freeze({ tip, nozzle })]
  const offset = tool.anchors[nozzle]
  for (const [key, anchor] of Object.entries(tool.anchors)) {
    if (key === nozzle || !isNozzle(tool, key)) continue
    const peer = rack
      .wells()
      .find((w) =>
        w.seatMm?.every((v, i) => Math.abs(v - (seat.seatMm![i] + anchor[i] - offset[i])) < 0.00001),
      )
    if (!selected.has(key)) {
      if (peer?.has_tip) reject('BlockedNozzleLayout')
      continue
    }
    if (!peer) reject('UnsupportedTipArray')
    const member = attach ? peer.tip : spatial.tipAt(tool, key)
    if (!member || member.origin !== peer) reject(attach ? 'TipNotPresent' : 'StaleAttachment')
    matches.push(Object.freeze({ tip: member, nozzle: key }))
  }
  if (matches.length !== selected.size || new Set(matches.map((m) => m.tip)).size !== selected.size)
    reject('UnsupportedTipArray')
  Object.freeze(matches)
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
  const start = previous ?? home
  checkTipPath(devices, above, { tool, slot, matches, target }, start)
  const approach = leg(start, above, linked)
  const approachMs = approach?.duration ?? 0
  const descend = leg(above, entry, linked)
  const fit = leg(entry, target, linked)
  if (!descend || !fit) reject('UnreachablePreview')
  const entryMs = approachMs + descend.duration
  const seatedMs = entryMs + fit.duration
  const contactMs = seatedMs + 90
  // A continuous preview retracts in place. The next command starts there.
  const end = previous ? above : home
  const duration = contactMs * 2 - (previous ? approachMs : 0)
  const at = (ms: number) => {
    if (!(ms >= 0)) throw new RangeError('Invalid animation time')
    const elapsed = Math.min(ms, contactMs * 2 - ms)
    const pose =
      ms >= duration
        ? end
        : approach && elapsed <= approachMs
          ? approach.at(elapsed)
          : elapsed <= entryMs
            ? descend.at(elapsed - approachMs)
            : fit.at(elapsed - entryMs)
    const attached = ms < contactMs ? !attach : attach
    const position: PointMm = attached
      ? [marker[0] + pose.x, marker[1] + pose.y, marker[2] + pose[mount] + overlap]
      : positionMm
    const overlapMm = attached ? overlap : Math.min(overlap, Math.max(0, entry[mount] - pose[mount]))
    return {
      pose: { ...pose },
      count: matches.length,
      layout,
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
    spatial.applyTips(tool, matches, attach, layout)
    done = true
  }
  return Object.freeze({
    duration,
    end,
    contactMs,
    entryMs,
    seatedMs,
    layout,
    matches,
    tip,
    tool,
    rack,
    nozzle,
    attach,
    at,
    commit,
  })
}
