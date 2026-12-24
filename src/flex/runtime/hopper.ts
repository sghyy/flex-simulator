import catalogue from '../../../data/definitions/hardware.json' with { type: 'json' }
import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }

// Opentrons shared data 10.1.0, flexStackerModuleV1. All distances in mm.
// The catalogue constrains manual configuration only. Replays use file IDs and geometry.
const definition = catalogue.definitions['flex.module.flex-stacker-module-v1']
if (definition.id !== anchors.parts.stacker.id) throw Error('Stacker registration mismatch')
const limits = definition.dimensionsMm
export const hopperLimits = { fill: limits.maxStackerFillHeight, unit: limits.maxStackerRetrievableHeight } as const
export type Inventory = Readonly<{ part: string; count: number; version: number }>
export type Profile = Readonly<{ part: string; version: number; height: number; pitch: number; covered: boolean; max: number }>

export function stackCapacity(height: number, overlap: number) {
  if (!(height > 0 && height <= hopperLimits.unit && overlap >= 0 && overlap < height)) return 0
  return Math.floor((hopperLimits.fill - overlap) / (height - overlap))
}

function profile(part: string, version: number, height: number, overlap: number, covered = false): Profile {
  return { part, version, height, pitch: height - overlap, covered, max: stackCapacity(height, overlap) }
}

// Matched local moulds only. A tip rack includes its compatible Flex lid v1.
export const hopperProfiles = [
  ...['plain','filter'].flatMap(kind => [50,200,1000].map(size =>
    profile(kind+'-'+size+'ul',1,99+17-14.25,0.25,true))),
  profile('nest_96_wellplate_2ml_deep',5,41,2.75),
  profile('nest_96_wellplate_100ul_pcr_full_skirt',5,15.6,3.7),
  profile('nest_96_wellplate_200ul_flat',5,14.3,1.66),
  profile('opentrons_96_wellplate_200ul_pcr_full_skirt',4,16,3.68),
  profile('biorad_384_wellplate_50ul',4,10.4,1.95),
  profile('biorad_96_wellplate_200ul_pcr',5,16.06,3.32),
  profile('corning_24_wellplate_3.4ml_flat',5,20.27,1.32),
] as const

export function hopperProfile(stock: Inventory) {
  const match = hopperProfiles.find(p => p.part === stock?.part && p.version === stock.version)
  if (!match || !Number.isInteger(stock.count) || stock.count < 1 || stock.count > match.max ||
      Object.keys(stock).some(k => !['part','version','count'].includes(k)))
    throw Error('无效的堆栈库存 / Invalid stacker inventory')
  return match
}
