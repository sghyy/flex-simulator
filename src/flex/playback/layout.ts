import { interventionKind, transferStrategy } from './semantics.ts'
import type { PointMm } from '../geometry/shape.ts'
import { describeWare, type WareGeometry } from '../geometry/ware.ts'
import { resolvePlacement, type Mount } from '../runtime/placement.ts'
export { addressOrigin } from '../runtime/placement.ts'
import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import deckData from '../../../data/assembly/fixtures.json' with { type: 'json' }
import bounds from '../../../data/visual/carry.json' with { type: 'json' }
import { create, fixtures, options, primary,
  type Assembly, type Instance } from '../runtime/assembly.ts'
import { completeFixture } from '../runtime/sharedFixtures.ts'
import type { AnalysisCommand } from './types.ts'

type Data = Record<string, any>
export type { Placement } from '../runtime/instances.ts'
import type { Placement } from '../runtime/instances.ts'
type Arrival = { id: string; location: unknown; offsetId?: string; stored: boolean }

// The initial frame includes declarations before the first visible action or
// wait. A loading command later in the file creates its object at its own cue.
export const registrations = new Set([
  'loadPipette','loadModule','loadLabware','loadLid','loadLidStack','loadLiquid','loadLiquidClass',
])
const setup = new Set([...registrations, 'comment', 'configureNozzleLayout', 'configureForVolume',
  'flexStacker/setStoredLabware', 'flexStacker/fill'])
export type ReplayWare = Placement & WareGeometry & {
  declaredAt?: number
  instance: string
  anchorOnly?: boolean
  top: number
}
export type ReplayLayout = {
  assembly: Assembly
  modules: Map<string, string>
  pipettes: Map<string, string>
  /** Every mesh to preload. Only initial and arrivals determine when it exists. */
  wares: Map<string, ReplayWare>
  initial: Map<string, Placement>
  arrivals: Map<number, Arrival[]>
  issues: Map<number, string>
  offsets: Map<string, PointMm>
  moduleParts: Map<string, string>
  top: number
  legacyTrash?: string
  approximated: string[]
}

const aliases = new Map([
  ['p50_single_flex', 'single50'], ['p1000_single_flex', 'single1000'],
  ['p50_multi_flex', 'eight50'], ['p1000_multi_flex', 'eight1000'],
  ['p200_96', 'head200'], ['p1000_96', 'head1000'],
])
const moduleNames = new Map<string, string>()
for (const [part, def] of Object.entries(anchors.parts)) {
  if (def.kind === 'pipette') aliases.set(def.model,part)
  // A model shared by spacer/collar variants resolves to the base module.
  if (def.kind === 'module' && !moduleNames.has(def.model)) moduleNames.set(def.model,part)
}
const shapeBounds: Record<string, {closed:number[][]}> = bounds.modules
const none: PointMm = [0,0,0]
const xyz = (p?: Data):PointMm => [p?.x ?? 0,p?.y ?? 0,p?.z ?? 0]
const sequence = (v:unknown):Data[] => Array.isArray(v) ? v : []
const validSlot = (slot:unknown):slot is string => typeof slot==='string' && /^[A-D][1-4]$/.test(slot)
const address = (l:any):string|undefined => l?.slotName ?? l?.addressableAreaName ?? (typeof l==='string'?l:undefined)

function shapeOf(id:string,name:string,d:Data):ReplayWare {
  // The official zero-dimensional lid stack is an addressable parent, not
  // another lid. Retain the ID so that the whole stack can be reparented.
  if (name==='protocol_engine_lid_stack_object') return {
    id,name,definition:d,anchorOnly:true,min:none,max:none,width:0,height:0,top:0,
    grip:none,instance:create('lid-stack').id,position:none,offDeck:false,
  }
  const ware=describeWare(id,name,d)
  return {...ware,top:ware.height,instance:create(ware.part??'custom').id,position:none,offDeck:false}
}

// Resolve source spelling and aliases here. A placement always uses the
// moving parent's current coordinates when the action actually starts.
export function decodeMount(layout:ReplayLayout,location:any):Mount {
  const area=address(location)
  // The same shuttle can be recorded as a module ID, a fourth-column slot
  // or a full addressable area. Its cutout may also carry a magnetic block.
  const row=area?.match(/^(?:flexStackerModuleV1)?([A-D])4$/)?.[1]
  const moduleId=location?.moduleId ?? (row && [...layout.modules].find(
    ([id,slot])=>slot===row+'3' && layout.moduleParts.get(id)==='stacker'
  )?.[0])
  if(location?.kind==='inStackerHopper')return {kind:'inventory',owner:moduleId}
  if(area==='wasteChuteLocation'||area==='gripperWasteChute')return {kind:'chute'}
  if(location?.labwareId)return {kind:'object',id:location.labwareId}
  if(moduleId)return {kind:'module',id:moduleId}
  if(area==='offDeck'||area==='systemLocation'||location?.offDeck)return {kind:'external'}
  return {kind:'area',name:area??''}
}

export function placementFor(layout:ReplayLayout, ware:ReplayWare, location:unknown,
  positions?:ReadonlyMap<string,PointMm | Placement>,offsetId?:string):Placement {
  return resolvePlacement(layout,ware,decodeMount(layout,location),positions,offsetId)
}

export function buildLayout(commands:readonly AnalysisCommand[],analysis:Data):ReplayLayout {
  const draft:Record<string, Instance>={}
  const layout:ReplayLayout={assembly:draft,modules:new Map(),pipettes:new Map(),moduleParts:new Map(),
    wares:new Map(),initial:new Map(),arrivals:new Map(),issues:new Map(),offsets:new Map(),top:0,approximated:[]}
  for (const r of sequence(analysis.labwareOffsets)) if (r.vector) layout.offsets.set(r.id,xyz(r.vector))
  const put=(slot:string,part:string)=>{
    const prior=draft[slot]?.part
    if (prior===part) return
    if (prior) {
      const combined=completeFixture(slot,prior,part)
      if (combined===part && prior!==part) throw new Error('Conflicting Flex hardware at '+slot)
      part=combined
    }
    draft[slot]=create(part)
  }
  const tool=(id:string,name:string,mount:string)=>{
    if (layout.pipettes.has(id)) return
    const part=aliases.get(name)
    if (!id || !part || !['left','right'].includes(mount)) throw new Error('Unknown Flex tool '+name)
    const slot=primary(mount,part)
    put(slot,part)
    layout.pipettes.set(id,slot)
  }
  const module=(id:string,model:string,location:any)=>{
    if (layout.modules.has(id)) return
    const part=moduleNames.get(model)
    const area=address(location)
    if (!id || !part || !validSlot(area)) throw new Error('Unknown Flex module '+model)
    const slot=primary(part==='stacker'?area[0]+'3':area,part)
    if (!fixtures[part]?.slots.includes(slot)) throw new Error('Unsupported module placement '+slot)
    put(slot,part)
    layout.modules.set(id,slot)
    layout.moduleParts.set(id,part)
  }
  const areas=new Set<string>()
  const note=(a?:string)=>{if (a) areas.add(a==='wasteChuteLocation' ? 'gripperWasteChute' : a)}
  const objects:Data[]=[]
  const seen=new Set<string>()
  const hidden=new Set<string>()
  let opening=true, index=0
  const remember=(id:string,p:Data,r:Data,inTower=false)=>{
    if (!id || seen.has(id)) return
    seen.add(id)
    if (inTower) hidden.add(id)
    objects.push({id,declaredAt:index,name:p.loadName??r.definition?.parameters?.loadName??id,location:p.location,
      definition:r.definition,offset:r.offsetId,arrival:opening ? undefined : index})
    note(address(p.location))
  }
  // A tower may create IDs directly, with no preceding loadLabware command.
  // Keep their relative transforms at the shuttle's visual origin while hidden.
  const pools=new Map<string,Data>()
  const rememberCarrier=(moduleId:string,group:Data)=>{
    const pool=pools.get(moduleId)
    if (!pool) return
    let location:Data={moduleId}
    for (const [role,id] of [
      ['adapter',group.adapterLabwareId ?? group.adapterId],
      ['primary',group.primaryLabwareId ?? group.labwareId],
      ['lid',group.lidLabwareId ?? group.lidId],
    ]) {
      const definition=pool[role+'LabwareDefinition']
      if (!id || !definition) continue
      remember(id,{location},{definition},true)
      location={labwareId:id}
    }
  }
  for (const [ordinal,c] of commands.entries()) {
    if (c.error || (c.status && c.status!=='succeeded')) break
    const {commandType:type,params:p,result:r}=c
    index=c.index ?? ordinal
    if (interventionKind(c) || (!setup.has(type) && !(type==='home' && !objects.length))) opening=false
    if (type==='loadPipette') tool(r.pipetteId??p.pipetteId,p.pipetteName,p.mount)
    if (type==='loadModule') module(r.moduleId??p.moduleId,r.model??p.model,p.location)
    if (type==='loadLabware' || type==='loadLid') remember(r.labwareId??p.labwareId,p,r)
    if (type==='loadLidStack' && Array.isArray(r.labwareIds)) {
      let location=r.location ?? p.location
      const stackId=r.stackLabwareId ?? p.stackLabwareId
      if (stackId) {
        remember(stackId,{location,loadName:'protocol_engine_lid_stack_object'},{definition:r.lidStackDefinition??{}})
        location={labwareId:stackId}
      }
      for (const id of r.labwareIds) {
        remember(id,{...p,location},r)
        location={labwareId:id}
      }
    }
    if (type==='flexStacker/setStoredLabware') pools.set(p.moduleId,r)
    if (type==='flexStacker/setStoredLabware' || type==='flexStacker/fill') {
      for (const group of sequence(r.storedLabware ?? r.addedLabware)) rememberCarrier(p.moduleId,group)
    }
    if (type==='flexStacker/retrieve' || type==='flexStacker/store' ||
        type==='unsafe/flexStacker/manualRetrieve') rememberCarrier(p.moduleId,r)
    if (transferStrategy(p.strategy)?.via==='gripper' || p.mount==='extension' || p.axes?.includes?.('extensionJaw') ||
      /GripperJaw|^absorbanceReader\/(?:openLid|closeLid)/.test(type)) put('extension','grip')
    note(p.addressableAreaName)
    note(address(p.newLocation))
    note(address(p.destination))
    for (const unit of sequence(r.locationSequence)) note(unit.addressableAreaName)
  }
  for (const r of sequence(analysis.pipettes)) tool(r.id,r.pipetteName,r.mount)
  for (const r of sequence(analysis.modules)) module(r.id,r.model,r.location)
  // Older analyses describe the trash fixture in the final inventory,
  // with no separate labware declaration. Require the actual slot and model.
  const bin=sequence(analysis.labware).find(r=>r.id==='fixedTrash' && r.loadName==='opentrons_1_trash_3200ml_fixed')
  const binSlot=address(bin?.location)
  if(bin && binSlot && /^[A-D][13]$/.test(binSlot) && !seen.has(bin.id)){
    layout.legacyTrash=bin.id
    note('movableTrash'+binSlot)
  }
  for (const loc of areas) {
    if (/^[A-D]4$/.test(loc)) {
      const slot=loc[0]+'3'
      if (!draft[slot]?.part.startsWith('stacker') && !draft[slot]?.part.startsWith('reader')) put(slot,'staging')
    }
    if (/^movableTrash[A-D][13]$/.test(loc)) put(loc.slice(-2),'trash')
  }
  if ([...areas].some(a=>typeof a==='string' && a.endsWith('WasteChute'))) {
    if (areas.has('gripperWasteChute')) put('extension','grip')
    put('D3',areas.has('gripperWasteChute') || areas.has('96ChannelWasteChute') ? 'chute' : 'chuteCovered')
  }
  for (const item of Object.values(draft)) {
    // The external stacker tower stands beyond the last deck column.
    const rightEdge=fixtures.staging.areas[1][0]+deckData.areas.A4.sizeMm[0]
    for (const box of shapeBounds[item.part]?.closed??[]) {
      if (!item.part.startsWith('stacker') || box[0]<=rightEdge) layout.top=Math.max(layout.top,box[5])
    }
  }
  for (const o of objects) {
    // Cataloguing a later arrival must not invalidate the playable prefix.
    let ware: ReplayWare
    try {
      if (!o.definition) throw new Error('Missing embedded labware definition '+o.name)
      ware=shapeOf(o.id,o.name,o.definition)
      ware.declaredAt=o.declaredAt
    } catch (error) {
      if (o.arrival===undefined) throw error
      layout.issues.set(o.arrival,error instanceof Error ? error.message : String(error))
      continue
    }
    if (!ware.part && !ware.anchorOnly && !layout.approximated.includes(ware.name)) layout.approximated.push(ware.name)
    if (o.arrival!==undefined) {
      // Resolve the actual parent when this command is reached. It may have
      // changed cutouts, left the deck or been loaded in the same lid stack.
      const batch=layout.arrivals.get(o.arrival) ?? []
      batch.push({id:o.id,location:o.location,offsetId:o.offset,stored:hidden.has(o.id)})
      layout.arrivals.set(o.arrival,batch)
      // Tower inventory has a known storage owner even before it is loaded.
      // This is catalogue metadata only, never an entry in the opening frame.
      if (hidden.has(o.id)) ware.parentId=o.location?.moduleId ?? o.location?.labwareId
      ware.offDeck=true
      layout.wares.set(o.id,ware)
      continue
    }
    Object.assign(ware,placementFor(layout,ware,o.location,undefined,o.offset))
    layout.initial.set(o.id,ware)
    ware.top=ware.position[2]+ware.height
    layout.wares.set(o.id,ware)
    const {slot,part,instance}=ware
    if (!hidden.has(o.id) && slot && part && !draft[slot] && options(slot,draft).includes(part)) {
      draft[slot]=Object.freeze({id:instance,part})
    }
  }
  for (const id of hidden) {
    const ware=layout.wares.get(id)
    if (ware) ware.offDeck=true
  }
  layout.assembly=Object.freeze(draft)
  return layout
}
