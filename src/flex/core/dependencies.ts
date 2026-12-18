// Value types for the pinned Python annotations that live outside protocol_api.
// Use public handles for identity-bearing arguments. No hardware API is linked.
import type { APIVersion } from '../api/values.ts'
import type { DeckLocation, DeckItem, SlotDefV3 } from '../api/deck.ts'
import type { LabwareParameters2, Point, Location } from '../runtime/locations.ts'
import type { ParameterChoice, UserValue, CSVParameter } from '../api/parameters.ts'
import type { Labware, Well, DefinitionInput } from '../runtime/spatial.ts'
import type { ModuleContext } from '../api/modules.ts'
import type { NozzleLayout } from '../api/instrument.ts'
type Properties = Readonly<Record<string, unknown>>
type AxisMap = Readonly<Partial<Record<'X'|'Y'|'Z_L'|'Z_R'|'Z_G'|'P_L'|'P_R'|'G'|'Q',number>>>
type Position = Readonly<{ x: number; y: number; z: number }>
type Ref = 'well-top' | 'well-bottom' | 'well-center' | 'liquid-meniscus'
type TipPolicy = 'once' | 'always' | 'never' | 'per source' | 'per destination'
type Speed = {aspirate:number; dispense:number; blow_out:number}
type HardwareUnavailable = {readonly mode: 'offline'}
export interface Dependencies {
  ABSMeasureMode: 'single' | 'multi'
  TipPositionDict: Readonly<{offset?: Position; positionReference?: Ref}>
  BlowoutLocation: 'source' | 'destination' | 'trash'
  TextIO: {read():string}
  DeckLocation: DeckLocation
  DeckItem: DeckItem
  Point: Point
  SlotDefV3: SlotDefV3
  Location: Location
  SyncHardwareAPI: HardwareUnavailable
  APIVersion: APIVersion
  NozzleLayout: typeof NozzleLayout[keyof typeof NozzleLayout]
  'Unpack[TransferArgs]': Properties
  TransferTipPolicyV2Type: TipPolicy
  FlowRates: Speed
  PipetteDict: Readonly<{name:string; model:string; channels:number; pipette_id:string; max_volume:number}>
  LiquidTrackingType: number | Readonly<{ min: number; max: number }>
  PlungerSpeeds: Speed
  AdvancedLiquidHandling: Well | readonly Well[] | readonly (readonly Well[])[]
  LabwareDefinition: DefinitionInput
  NozzleMapInterface: Readonly<{active_nozzles: readonly string[]}>
  LabwareParameters2: LabwareParameters2
  LabwareParameters3: LabwareParameters2
  ModuleTypes: ModuleContext
  LiquidClassSchemaV1: Readonly<{ liquidClassName:string; displayName:string; byPipette:readonly Properties[] }>
  LegacyModuleGeometry: Readonly<{model: string; highest_z:number}>
  ModuleModel: ModuleContext['model']
  ModuleType: ModuleContext['type']
  ParameterChoice: ParameterChoice
  RunTimeParameter: Readonly<{display_name:string; variable_name:string; type:string; value?:UserValue}>
  CSVRuntimeParamPaths: Readonly<Record<string, CSVParameter>>
  PrimitiveRunTimeParamValuesType: Readonly<Record<string, string|number|boolean>>
  UserFacingTypes: UserValue
  TransferPropertiesDict: Properties
  ModuleFixtureLocation: Readonly<{addressable_area_name:string}>
  Mount: 'left' | 'right' | 'extension'
  AxisMaxSpeeds: AxisMap
  AxisMapType: AxisMap
  StringAxisMap: Readonly<Record<string,number>>
  PlungerPositionTypes: 'top'|'bottom'|'blow_out'|'drop_tip'
  PipetteActionTypes: 'aspirate'|'dispense'|'blowout'
  ThermocyclerStep: Readonly<{temperature:number; ramp_rate?:number|null; hold_time_minutes?:number; hold_time_seconds?:number}>
  Coordinate: Position
  PositionReference: Ref
  TransferTipPolicyV2: TipPolicy
  DeckSlotName: string
  VacuumModuleStep: Readonly<{percent_power?:number|null; gauge_pressure_mbar?:number|null; enable_pump?:boolean
    hold_time_seconds?:number|null; hold_time_minutes?:number|null; ramp_rate?:number|null
    timeout_seconds?:number|null; vent_after?:boolean|null}>
  WellGeometry: Readonly<{depth:number; diameter:number|null; max_volume:number}>
  SharedDataAspirateProperties: Properties
  SharedDataBlowoutProperties: Properties
  SharedDataDelayProperties: Properties
  SharedDataMixProperties: Properties
  SharedDataMultiDispenseProperties: Properties
  SharedDataRetractAspirate: Properties
  SharedDataRetractDispense: Properties
  SharedDataSingleDispenseProperties: Properties
  SharedDataSubmerge: Properties
  SharedDataTipPosition: Properties
  SharedDataTouchTipProperties: Properties
}
