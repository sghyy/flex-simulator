import geometry from '../../../data/visual/carry.json' with { type: 'json' }
import hardware from '../data/hardware.ts'
import { ejectorRiseMm, tipFit } from '../data/tipFit.ts'
import { heads } from '../runtime/assembly.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import type { Labware, PointMm } from '../runtime/spatial.ts'
import { home, leg, type RigPose } from './gantry.ts'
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

// Framing a visit to a visible surface only. There is no liquid model.
// The registration comes from the displayed mesh, never a user-supplied depth.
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
  const [x, y] = ware.wells_by_name()[well].worldMm(home)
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
  const clearance = checkTipPath(
    devices,
    above,
    { tool, matches, slot: ware.mount, target: lower(tool, above, level), hover: true },
    start,
  )
  // Visual separation at closest approach; this is not a hardware offset.
  const target = lower(tool, above, Math.max(clearance, level) + 2)
  return { above, target }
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
