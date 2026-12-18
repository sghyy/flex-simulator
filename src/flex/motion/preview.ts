import geometry from '../../../data/visual/carry.json' with { type: 'json' }
import openings from '../../../data/visual/well-openings.json' with { type: 'json' }
import hardware from '../data/hardware.ts'
import { ejectorRiseMm, tipFit } from '../data/tipFit.ts'
import { heads } from '../runtime/assembly.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import type { Labware, PointMm, TipMatch, Well } from '../runtime/spatial.ts'
import { home, leg, type RigPose } from './gantry.ts'
import { obstacles } from './obstacles.ts'
import { checkTipPath } from './tipClearance.ts'

function reject(name: string): never {
  throw Object.assign(new Error(name), { name })
}

function lower(tool: Device, above: RigPose, delta: number) {
  if (!Number.isFinite(delta) || delta >= 0 || above.x > 0 || above.y > 0) reject('UnreachablePreview')
  const target = { ...above, [tool.mount]: delta }
  if (heads.includes(tool.part)) target.right = target.left
  return target
}

// Only silhouettes verified against the GLBs in well-visual.test.mjs can
// overlap. Check the entire displayed group, including the unlabelled ends
// of a shared opening. A missed marker keeps the whole group above the rim.
function mouthContact(marker: Well, matches: readonly TipMatch[], nozzle: string, above: RigPose) {
  if (!matches.length) return 'hover:no-tip'
  const ware = marker.parent
  const trough = ware.device.part === openings.trough
  if (
    (!trough && !openings.plates.includes(ware.device.part)) ||
    matches.some(({ tip }) => tip.origin.parent.device.part !== openings.shell)
  )
    return 'hover:unverified'

  const [ox, oy] = ware.worldMm(above)
  const claimed = new Set<Well>()
  const epsilon = 1e-5
  for (const match of matches) {
    const [x, y] = match.tip.outletWorldMm(above)
    if (trough) {
      if (
        Math.abs(x - ox - marker.localMm[0]) > epsilon ||
        Math.abs(y - oy - marker.localMm[1]) > (ware.sizeMm![1] * openings.centralSpanFraction) / 2
      )
        return 'hover:misaligned'
    } else {
      const entry = ware
        .wells()
        .find(
          ({ localMm }) => Math.abs(x - ox - localMm[0]) < epsilon && Math.abs(y - oy - localMm[1]) < epsilon,
        )
      if (!entry || claimed.has(entry) || (match.nozzle === nozzle && entry !== marker))
        return 'hover:misaligned'
      claimed.add(entry)
    }
  }
  return 'mesh-mouth'
}

// Art direction only. The occluded fraction refers to the visible shell,
// never a liquid surface, a calibrated position or a user-supplied depth.
export function surfacePreview(
  devices: Devices,
  tool: Device,
  ware: Labware,
  well: string,
  nozzle: string,
  start: RigPose,
) {
  if (!ware.sizeMm || ware.is_tiprack) reject('InvalidSurface')
  const spatial = devices.spatial
  const matches = spatial.heldTips(tool)
  const anchor = spatial.anchorMm(tool, nozzle, home)!
  const tip = spatial.tipAt(tool, nozzle)
  if (matches.length && !tip) reject('InactiveNozzle')
  const outlet = tip?.outletWorldMm(home) ?? anchor
  const marker = ware.wells_by_name()[well]
  const [x, y] = marker.worldMm(home)
  const above = { ...home, x: x - anchor[0], y: y - anchor[1] }
  // A single long row or column has no per-tip markers. Frame the whole
  // visible group on its centre rather than hanging it over the next object.
  if (matches.length > 1) {
    for (const [i, key] of (['x', 'y'] as const).entries()) {
      if (!ware.wells().every((w) => w.localMm[i] === ware.wells()[0].localMm[i])) continue
      const offsets = matches.map((m) => tool.anchors[m.nozzle][i] - tool.anchors[nozzle][i])
      above[key] -= (Math.max(...offsets) + Math.min(...offsets)) / 2
    }
  }
  const level = ware.worldMm(home)[2] + ware.sizeMm[2] - outlet[2]
  const contact = mouthContact(marker, matches, nozzle, above)
  const inside = contact === 'mesh-mouth'
  const target = lower(tool, above, inside && tip ? level - tip.lengthMm * openings.occludedFraction : level)
  const clearance = checkTipPath(
    devices,
    above,
    { tool, matches, slot: ware.mount, target, preview: inside ? 'mouth' : 'hover' },
    start,
  )
  if (inside && clearance === -Infinity) return { above, target, contact, level }
  return {
    above,
    target: lower(tool, above, Math.max(clearance, level) + 2),
    contact: inside ? 'hover:obstructed' : contact,
    level,
  }
}

export type SurfaceReference = Readonly<{
  toolId: string
  labwareId: string
  well: string
  nozzle: string
}>
export type SurfaceRoute = 'direct' | 'in-labware-arc' | 'general-arc'

// Match the branch selection in 10.1.0 state/_move_types.py and
// state/geometry.py. Heights are local to the visual shells. The selected
// marker, outlet and swept GLB bounds are never hardware coordinates.
export function surfacePath(
  devices: Devices,
  tool: Device,
  ware: Labware,
  well: string,
  nozzle: string,
  start: RigPose,
  previous?: SurfaceReference,
) {
  // Check the full vertical corridor at the destination. The actual, often
  // lower, horizontal leg gets its own sweep below.
  const origin = { ...home, x: start.x, y: start.y }
  const { above, target, contact, level } = surfacePreview(devices, tool, ware, well, nozzle, origin)
  if (contact === 'hover:obstructed') reject('TipPathObstructed')
  const reference = Object.freeze({ toolId: tool.id, labwareId: ware.id, well, nozzle })
  const local = previous?.toolId === tool.id && previous.labwareId === ware.id
  const direct = local && previous.well === well && previous.nozzle === nozzle &&
    start.x === target.x && start.y === target.y
  const route: SurfaceRoute = direct ? 'direct' : local ? 'in-labware-arc' : 'general-arc'
  const endpoints = []
  if (!direct) {
    const top = ware.worldMm(home)[2] + ware.sizeMm![2]
    const peak = local ? top : Math.max(top, ...obstacles(devices).map(({ box }) => box[5]))
    // Render the arc margins from motion_planning/waypoints.py. A shorter
    // move must never dip below either endpoint during lateral translation.
    const mount = tool.mount === 'left' ? 'left' : 'right'
    const height = Math.min(0, Math.max(start[mount], target[mount], level + (peak - top) + (local ? 5 : 10)))
    const lateral = height === 0 ? above : lower(tool, above, height)
    const lift = { ...lateral, x: start.x, y: start.y }
    checkTipPath(devices, lateral, undefined, lift)
    endpoints.push(lift, lateral)
  }
  endpoints.push(target)
  return { endpoints, reference, contact, route }
}

// The first large, sloping face inside the open chute in mod-chute.glb.
// These AABBs are measured by the same export as the sweep tests.
const boxes = geometry.modules.chute.closed
const ramp = boxes.find((b) => b[0] < 0 && b[3] > 0 && b[1] < 0 && b[4] > 0 && b[2] < 0 && b[5] > 0)!
const outerWall = boxes.find((b) => b[0] < 0 && b[3] > 0 && b[4] < ramp[1] && b[2] < ramp[2])!
const lip = Math.max(...boxes.map((b) => b[5]))
const incline = (ramp[5] - ramp[2]) / (ramp[4] - ramp[1])
const [back, front] = hardware.fixtures.chute.areas
const centre = [(back[0] + front[0]) / 2, (back[1] + front[1]) / 2]

export type DiscardPlan = ReturnType<typeof planDiscard>
export function planDiscard(devices: Devices, id: string, slot: string, previous?: RigPose) {
  const initial = devices.assembly
  const tool = devices.byId(id)
  if (tool?.definition?.kind !== 'pipette') reject('InstrumentNotLoadedError')
  const chute = devices.at(slot)
  if (!chute || !['chute', 'chuteStaging', 'stackerChute'].includes(chute.part)) reject('MissingOpenChute')
  const spatial = devices.spatial
  const matches = spatial.heldTips(tool)
  if (!matches.length) reject('TipNotAttached')
  const tip = matches[0].tip
  if (matches.some((m) => m.tip.origin.parent !== tip.origin.parent)) reject('InvalidTipGroup')
  const points = matches.map((m) => m.tip.outletWorldMm(home))
  const mid = (i: number) => (Math.min(...points.map((p) => p[i])) + Math.max(...points.map((p) => p[i]))) / 2
  const origin = hardware.mounts.D3
  const above = { ...home, x: origin[0] + centre[0] - mid(0), y: origin[1] + centre[1] - mid(1) }
  const target = lower(tool, above, origin[2] + lip - points[0][2])
  const start = previous ?? home
  checkTipPath(devices, above, { tool, slot, matches, target }, start)
  const linked = heads.includes(tool.part)
  const approach = leg(start, above, linked)
  const down = leg(above, target, linked)!
  const end = previous ? above : home
  const depart = leg(above, end, linked)
  const arrival = approach?.duration ?? 0
  const contactMs = arrival + down.duration + 90
  const overlap = tipFit(tool).visualTipOverlapMm
  // The shells first fall freely, then follow the chute slope into the
  // occluded throat. A single animation clock also handles seeks and skip.
  // No extra powered stroke is inferred for the ejector.
  const rear = Math.max(...points.map((p) => p[1])) + above.y - origin[1]
  const firstContact = lip - ramp[5] + (ramp[4] - rear) * incline
  const slide = centre[1] - (ramp[1] + outerWall[4]) / 2
  const hideDepth = lip + tip.lengthMm - ramp[2]
  const fallMs = Math.sqrt((2 * hideDepth) / 9810) * 1000
  const clearMs = contactMs + fallMs
  const duration = clearMs + down.duration + (depart?.duration ?? 0)
  const mouth = tip.worldMm(home)
  const mount = tool.mount === 'left' ? 'left' : 'right'
  const at = (ms: number) => {
    if (!(ms >= 0)) throw new RangeError('Invalid animation time')
    const pose =
      ms >= duration
        ? end
        : approach && ms < arrival
          ? approach.at(ms)
          : ms < contactMs
            ? down.at(ms - arrival)
            : ms < clearMs
              ? target
              : ms < clearMs + down.duration
                ? down.at(down.duration - (ms - clearMs))
                : (depart?.at(ms - clearMs - down.duration) ?? end)
    const fallMm = hideDepth * Math.max(0, Math.min(1, (ms - contactMs) / fallMs)) ** 2
    const slideMm = Math.max(0, Math.min(slide, (fallMm - firstContact) / incline))
    const overlapMm = Math.max(0, overlap - fallMm)
    // After release neither the ownership map nor the retreating tool
    // participates in the path, even if a retained clip is sampled again.
    const carrier = ms < contactMs ? pose : target
    const positionMm: PointMm = [
      mouth[0] + carrier.x,
      mouth[1] + carrier.y - slideMm,
      mouth[2] + carrier[mount] - fallMm,
    ]
    return {
      pose: { ...pose },
      count: matches.length,
      positionMm,
      attached: ms < contactMs,
      visible: ms < clearMs,
      fallMm,
      slideMm,
      overlapMm,
      ejectorMm: ejectorRiseMm(tool, overlapMm),
    }
  }
  let done = false
  const commit = () => {
    if (done) return
    if (devices.assembly !== initial || !tool.valid || !chute.valid) reject('StaleLayout')
    spatial.discardTips(tool, matches)
    done = true
  }
  return Object.freeze({ tool, matches, contactMs, clearMs, duration, end, at, commit })
}
