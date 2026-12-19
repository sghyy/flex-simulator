import bounds from '../../../data/visual/carry.json' with { type: 'json' }
import type { WareGeometry } from '../geometry/ware.ts'
import type { Difference, MotionEvent } from '../timeline/clip.ts'
import { jawCenterMm, minus, type Point, type TransferFrame, type TransferStage } from './gripper.ts'

// A display threshold only. Neither this nor evidence metadata alters the path.
export const placementToleranceMm = 2
const epsilon = 1e-9

// Registered jaw boxes are relative to their inner faces. Only a paddle touches
// the local Y=0 plane. Ignore the arm, screws and the item's rendered shell.
const paddles = [bounds.front.find(box => box[4] === 0), bounds.rear.find(box => box[1] === 0)]

export function gripContact(ware: WareGeometry, pickup: Point) {
  if (!ware.profile || !ware.gripHeightSource || ware.gripHeightSource === 'estimated' ||
      paddles.some(pad => !pad)) return 'unknown'
  const {min, max, width} = ware
  // A single common edge counts. Both faces must meet the corresponding pad.
  const touching = paddles.every((pad, i) => {
    const y = pickup[1] + (i ? width : -width) / 2
    const face = i ? max[1] : min[1]
    return pad && min[0] <= pickup[0]+pad[3]+epsilon && max[0] >= pickup[0]+pad[0]-epsilon &&
      min[2] <= pickup[2]+pad[5]+epsilon && max[2] >= pickup[2]+pad[2]-epsilon &&
      face >= y+pad[1]-epsilon && face <= y+pad[4]+epsilon
  })
  return touching ? 'contact' : 'miss'
}

type Preview = Readonly<{
  id: string
  source?: Point
  destination?: Point
}>

/** Transient views of a single branch, never participants in instance queries. */
export type CarryPreview = {
  preview: Preview
  wire: Point
  showTarget: boolean
  fade: number
}

export function carryDifferences(
  ware: WareGeometry, source: Point, destination: Point | undefined, pickup: Point,
  plan: {stages: readonly TransferStage[]; at(ms: number): TransferFrame},
  events: MotionEvent[],
) {
  const attach = events.find(e => e.kind === 'attach')
  const release = events.find(e => e.kind === 'release')
  const opening = plan.stages.find(s => s.phase === 'release')
  if (!attach || !release || !opening) return

  const missed = gripContact(ware, pickup) === 'miss'
  // A missed pickup transports a nominally centred outline while the source
  // remains at rest. A valid pickup retains its actual attachment point.
  const carriedAt = missed ? ware.grip : pickup
  const projected = (frame: TransferFrame) => minus(jawCenterMm(frame.pose), carriedAt)
  // Both points share the target support's translation. The difference is
  // identical in local and device space, including stacked parents.
  const delta = destination && minus(projected(plan.at(opening.startMs)), destination)
  const distance = delta ? Math.hypot(...delta) : 0
  const displaced = distance > placementToleranceMm + epsilon
  if (!missed && !displaced) return

  function flag(event: MotionEvent, code: string, detail: string, detailEn: string) {
    const difference: Difference = {code, subject:ware.id, detail, detailEn, evidence:'inferred'}
    events[events.indexOf(event)] = {...event, differences:[...(event.differences ?? []), difference]}
  }
  if (missed) flag(attach, 'carry.grip-miss',
    '夹垫与定义侧面分离，虚影随夹爪移动', 'Pad outside defined side face. Outline follows the gripper.')
  if (displaced) flag(release, 'carry.placement',
    '松开前偏离挂载点 '+distance.toFixed(3)+' mm，已按记录放置',
    'Offset before release was '+distance.toFixed(3)+' mm. Placed at the recorded mount.')

  const lower = plan.stages.find(s => s.phase === 'lower')?.startMs ?? opening.startMs
  const preview: Preview = {id:ware.id, source:missed ? source : undefined,
    destination:displaced ? destination : undefined}
  return (frame: TransferFrame, ms: number): CarryPreview | undefined => {
    if (ms < attach.at || ms >= opening.endMs || (!missed && ms < lower) ||
        (!displaced && ms >= release.at)) return
    // During opening the object is logically attached to its destination.
    // Keep the discrepancy inspectable at the exact release marker.
    const fade = Math.max(0, (ms-opening.startMs)/(opening.endMs-opening.startMs))
    return {preview, wire:projected(frame), showTarget:displaced && ms >= lower, fade}
  }
}
