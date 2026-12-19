import hardware from '../data/hardware.ts'
import { shapeProfile, type ShapeProfile, type PointMm } from '../geometry/shape.ts'
import { matchingPart } from '../geometry/catalogue.ts'
import { footprintOffset, mountFace } from '../geometry/footprints.ts'
import { definitionFor } from '../runtime/devices.ts'
import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import deckData from '../../../data/assembly/fixtures.json' with { type: 'json' }
import bounds from '../../../data/visual/carry.json' with { type: 'json' }
import { create, fixtures, labwareSlot, options, parentOf, primary,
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
export type ReplayWare = Placement & {
  id: string
  declaredAt?: number
  instance: string
  part?: string
  anchorOnly?: boolean
  name: string
  definition: Data
  profile?: ShapeProfile
  min: PointMm
  max: PointMm
  width: number
  grip: PointMm
  gripHeightSource?: 'origin' | 'bottom' | 'estimated'
  height: number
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
const mounts: Record<string,number[]> = hardware.mounts
const surfaces: Record<string,{positionMm:number[]}> = deckData.areas
const cutouts: Record<string,string> = {}
for (const fixture of Object.values(deckData.byId)) {
  for (const [slot,areas] of Object.entries(fixture.areasBySlot)) {
    for (const area of areas as string[]) cutouts[area]=slot
  }
}
const shapeBounds: Record<string, {closed:number[][]}> = bounds.modules
const none: PointMm = [0,0,0]
const add = (a:readonly number[], b:readonly number[]):PointMm => [a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const xyz = (p?: Data):PointMm => [p?.x ?? 0,p?.y ?? 0,p?.z ?? 0]
const sequence = (v:unknown):Data[] => Array.isArray(v) ? v : []
const validSlot = (slot:unknown):slot is string => typeof slot==='string' && /^[A-D][1-4]$/.test(slot)
const address = (l:any):string|undefined => l?.slotName ?? l?.addressableAreaName ?? (typeof l==='string'?l:undefined)

/** Flex-local XYZ in millimetres, derived from the locked deck fixture definitions. */
export function addressOrigin(name:string):PointMm {
  const slot=Object.hasOwn(cutouts,name) && cutouts[name]
  if (!slot || !Object.hasOwn(surfaces,name)) throw new Error('Unknown Flex address '+name)
  return add(mounts[slot],surfaces[name].positionMm)
}

function shapeOf(id:string,name:string,d:Data):ReplayWare {
  // The official zero-dimensional lid stack is an addressable parent, not
  // another lid. Retain the ID so that the whole stack can be reparented.
  if (name==='protocol_engine_lid_stack_object') return {
    id,name,definition:d,anchorOnly:true,min:none,max:none,width:0,height:0,top:0,
    grip:none,instance:create('lid-stack').id,position:none,offDeck:false,
  }
  const profile=shapeProfile(d,name)
  const {min,max}=profile
  const part=matchingPart(name,d,profile)
  // Asset selection must never change the recorded object's grip or width.
  const gripHeightSource=d.gripHeightFromLabwareOrigin!=null?'origin':
    d.gripHeightFromLabwareBottom!=null?'bottom':'estimated'
  const height=gripHeightSource==='origin'?d.gripHeightFromLabwareOrigin:d.gripHeightFromLabwareBottom
  if(gripHeightSource!=='estimated'&&!Number.isFinite(height))throw Error('Invalid grip height for '+name)
  const z=gripHeightSource==='origin'?height:gripHeightSource==='bottom'?min[2]+height:(min[2]+max[2])/2
  const grip:PointMm=[(min[0]+max[0])/2,(min[1]+max[1])/2,z]
  return {id,name,part,definition:d,profile,min,max,width:max[1]-min[1],gripHeightSource,
    height:max[2],top:max[2],grip,instance:create(part??'custom').id,position:none,offDeck:false}
}

// Convert an address or ID into a physical attachment. For moving parents use
// their current recorded positions, never the final summary in analysis.labware.
export function placementFor(layout:ReplayLayout, ware:ReplayWare, location:any,
  positions?:ReadonlyMap<string,PointMm | Placement>,offsetId?:string): Placement {
  const {assembly}=layout
  const parent=layout.wares.get(location?.labwareId)
  const area=address(location)
  // The same shuttle can be recorded as a module ID, a fourth-column slot
  // or a full addressable area. Its cutout may also carry a magnetic block.
  const row=area?.match(/^(?:flexStackerModuleV1)?([A-D])4$/)?.[1]
  const moduleId=location?.moduleId ?? (row && [...layout.modules].find(
    ([id,slot])=>slot===row+'3' && layout.moduleParts.get(id)==='stacker'
  )?.[0])
  const moduleSlot=layout.modules.get(moduleId)
  const modulePart=layout.moduleParts.get(moduleId)
  const d=ware.definition
  const offDeck={position:none,offDeck:true}
  if (location?.kind==='inStackerHopper') return {...offDeck,parentId:moduleId}
  if (area==='wasteChuteLocation') return {position:addressOrigin('gripperWasteChute'),offDeck:true}
  const offset=layout.offsets.get(offsetId??'') ?? none
  const corner=d.cornerOffsetFromSlot ? xyz(d.cornerOffsetFromSlot) : ware.min.map(v=>v ? -v : 0)
  let slot:string|undefined, parentId:string|undefined, origin:PointMm, local:PointMm
  let inheritedHidden=false
  if (parent) {
    parentId=parent.id
    const live=positions?.get(parent.id)
    if (positions && !live) throw Error('Missing current parent '+parent.id)
    const placement=live && 'position' in live ? live : parent
    slot=placement.slot && placement.slot+'+'
    origin=live && !('position' in live) ? live : placement.position
    // Even off deck, retain the local separation for a later group return.
    inheritedHidden=placement.offDeck
    const overlaps=d.stackingOffsetWithLabware ?? d.legacyStackingOffsetWithLabware
    const overlap=overlaps?.[parent.name] ?? overlaps?.default
    // In a v2 stack only the top item uses its own cornerOffsetFromSlot.
    // The parent's recorded origin already includes its corner displacement.
    const [px,py,pz]=xyz(parent.definition.cornerOffsetFromSlot)
    const support=parent.definition.features?.slotFootprintAsParent
    const footprint=d.features?.slotFootprintAsChild
    const lidBase=parent.definition.features?.opentronsFlexTipRackLidAsParent
    const lid=d.features?.opentronsFlexTipRackLidAsChild
    // In v3 a matching locating pair takes precedence over legacy hints.
    const useFeatures=!overlap || (d.schemaVersion===3 && parent.definition.schemaVersion===3)
    if (useFeatures && lidBase && lid) local=[0,0,lidBase.matingZ+lid.matingZ]
    else if (useFeatures && support && footprint) local=footprintOffset(support,footprint)
    else local=add([(overlap?.x ?? 0)-px,(overlap?.y ?? 0)-py,parent.height-(overlap?.z ?? 0)-pz],corner)
  } else if (moduleSlot && modulePart) {
    parentId=moduleId
    slot=modulePart==='stacker' ? moduleSlot[0]+'4' : moduleSlot+'+'
    origin=add(mounts[moduleSlot],none)
    const overlap=d.stackingOffsetWithModule?.[anchors.parts[modulePart as keyof typeof anchors.parts].model]
    const surface=fixtures[modulePart].areas[0]
    const foot=d.schemaVersion===3 && d.features?.slotFootprintAsChild
    const dims=definitionFor(modulePart)?.dimensionsMm
    if (foot && dims && 'labwareInterfaceXDimension' in dims && 'labwareInterfaceYDimension' in dims) {
      const support=mountFace(dims.labwareInterfaceXDimension,dims.labwareInterfaceYDimension)
      local=add(surface,footprintOffset(support,foot))
    } else local=add(add(surface,corner),[overlap?.x ?? 0,overlap?.y ?? 0,-(overlap?.z ?? 0)])
  } else if (validSlot(area)) {
    slot=labwareSlot(assembly,area)
    const shared=parentOf(slot)
    origin=add(mounts[shared??area],none)
    const placement=area.endsWith('4') ? surfaces[area].positionMm : none
    const foot=d.features?.slotFootprintAsChild
    const deck=deckData.areas[area as keyof typeof deckData.areas]
    // Unversioned compact previews used a front-left reference. Only a
    // declared v3 footprint opts in to the deck's directional reference.
    const shift=foot && d.schemaVersion===3
      ? footprintOffset(mountFace(deck.sizeMm[0],deck.sizeMm[1],
        'springDirectionalForceAsParent' in deck.features ? deck.features.springDirectionalForceAsParent : undefined),foot)
      : foot ? [-foot.backLeft.x,-foot.frontRight.y,-foot.z] : corner
    local=add(placement,shift)
  } else if (area && Object.hasOwn(surfaces,area)) {
    const destination=addressOrigin(area)
    if (/WasteChute|^movableTrash/.test(area)) return {position:destination,offDeck:true}
    return {position:add(destination,offset),offDeck:false,offsetId}
  } else if (area==='offDeck' || area==='systemLocation' || location?.offDeck) return offDeck
  else throw new Error('Unknown recorded parent for '+ware.name)
  const position=add(add(origin,local),offset)
  if (!position.every(Number.isFinite)) throw Error('Invalid recorded placement for '+ware.name)
  return {position,offDeck:inheritedHidden,parentId,slot,offsetId}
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
    if (!setup.has(type) && !(type==='home' && !objects.length)) opening=false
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
    if (p.strategy==='usingGripper' || p.mount==='extension' || p.axes?.includes?.('extensionJaw') ||
      /GripperJaw|^absorbanceReader\/(?:openLid|closeLid)/.test(type)) put('extension','grip')
    note(p.addressableAreaName)
    note(address(p.newLocation))
    note(address(p.destination))
    for (const unit of sequence(r.locationSequence)) note(unit.addressableAreaName)
  }
  for (const r of sequence(analysis.pipettes)) tool(r.id,r.pipetteName,r.mount)
  for (const r of sequence(analysis.modules)) module(r.id,r.model,r.location)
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
