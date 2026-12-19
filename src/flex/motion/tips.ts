import geometry from '../../../data/kinematics/anchors.json' with { type: 'json' }
import fit from '../../../data/visual/tip-fit.json' with { type: 'json' }
import hw from '../data/hardware.ts'
import { minus, plus, type Point } from './gripper.ts'
import { t } from '../../i18n.ts'
import type { ReplayLayout, ReplayWare } from '../playback/layout.ts'

export type Side = 'left' | 'right'
export type Nozzles = { primary: Point; selected: Point[]; overlap: number; rise: number }
export type TipGroup = {
  rack: string
  matches: { index: number; mouth: Point }[]
  length: number
  fall: number
}
export type Vacancies = ReadonlyMap<string, ReadonlySet<number>>

const { gantry, carriage } = hw.mounts
export const stageOrigin = plus(gantry, carriage)
export function toolGeometry(layout: ReplayLayout, side: Side, options?: Record<string, any>): Nozzles {
  const model = layout.assembly[side]?.part
  const def = geometry.parts[model as keyof typeof geometry.parts]
  const origin = plus(stageOrigin, hw.mounts[side])
  if (!def || def.kind !== 'pipette') return { primary: origin, selected: [], overlap: 0, rise: 0 }
  const marks = def.anchors as Record<string, number[]>
  const primary = marks[options?.primaryNozzle ?? 'A1']
  if (!Array.isArray(primary)) throw Error(t('缺少喷嘴锚点','Unknown nozzle anchor'))
  const subset = Object.entries(marks).filter(([name, v]) => {
    if (!/^[A-H]\d+$/.test(name)) return false
    switch (options?.style) {
      case 'SINGLE': return v === primary
      case 'ROW': return v[1] === primary[1]
      case 'COLUMN': return v[0] === primary[0]
      case 'QUADRANT': {
        const a = marks[options.backLeftNozzle], b = marks[options.frontRightNozzle]
        return a && b && v[0] >= a[0] && v[0] <= b[0] && v[1] <= a[1] && v[1] >= b[1]
      }
      default: return true
    }
  })
  if (!subset.length) throw Error(t('无对应喷嘴','Missing nozzle geometry'))
  const { visualTipOverlapMm: overlap, ejectorRestHeightMm } = fit.pipettes[def.id as keyof typeof fit.pipettes]
  return {
    primary: plus(origin, primary),
    selected: subset.map(([,v]) => plus(v, [0, 0, overlap])),
    overlap, rise: Math.max(0, overlap - ejectorRestHeightMm),
  }
}

// The mounted GLB and the original instanced rack use the same mouth pivot.
// Never derive the rack seat from its bounding box or from a model in mid-animation.
export function rackIndex(well: string): number {
  if (!/^[A-H]([1-9]|1[012])$/.test(well)) throw Error(t('未知的吸头位','Unknown tip position'))
  return (Number(well.slice(1)) - 1) * 8 + well.charCodeAt(0) - 65
}
export function displayTips(rack: ReplayWare, side: Side, nozzle: Nozzles, well: string) {
  const key = rack.part as keyof typeof fit.tips
  if (!Object.hasOwn(fit.tips, key)) throw Error(t('没有匹配的吸头模型','Missing tip mesh'))
  const seat = hw.seatsMm[rackIndex(well)]
  const origin = plus(stageOrigin, hw.mounts[side])
  const root = plus(minus(nozzle.primary, origin), [0,0,nozzle.overlap])
  const matches = nozzle.selected.map(mouth => {
    const location = plus(seat, minus(mouth, root))
    const index = hw.seatsMm.findIndex(s => Math.hypot(s[0]-location[0],s[1]-location[1]) < 1e-5)
    if (index < 0) throw Error(t('缺少对应的吸头位','Unmapped tip position'))
    return { index, mouth }
  })
  const group: TipGroup = { rack: rack.id, matches, length: fit.tips[key].lengthMm - nozzle.overlap, fall: 0 }
  return { group, seat }
}

export function updateVacancies(old: Vacancies, rack: string, indices: number[], empty: boolean) {
  const change = new Set(old.get(rack))
  for (const index of indices) empty ? change.add(index) : change.delete(index)
  return new Map(old).set(rack,change)
}
