import spatial from '../data/spatial.json' with {type:'json'}
import layout from '../../../data/assembly/fixtures.json' with {type:'json'}
import { fixtures, labwareSlot, type Assembly } from '../runtime/assembly.ts'
import { description } from '../runtime/locations.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import { Labware } from '../runtime/spatial.ts'
import { CommandError } from '../engine/errors.ts'
import type { DeviceRequest } from './request.ts'

export const objectCommands = ['loadLabware', 'loadLid', 'reloadLabware'] as const
export type ObjectRequest = Extract<DeviceRequest,{commandType:typeof objectCommands[number]}>
export type LoadRequest = Exclude<ObjectRequest,{commandType:'reloadLabware'}>
export function isObjectRequest(r:DeviceRequest):r is ObjectRequest {
  return objectCommands.some(name=>r.commandType===name)
}

const byUri = new Map<string,string>()
for (const [part,{model,version}] of Object.entries(spatial.definitions)) {
  const uri = [description(part).namespace,model,version].join('/')
  if (byUri.has(uri)) throw new Error('Ambiguous model: '+uri)
  byUri.set(uri,part)
}

export function uriFor({params}:LoadRequest) {
  return [params.namespace,params.loadName,params.version].join('/')
}
export function partFor(r:LoadRequest) {
  const part=byUri.get(uriFor(r))
  if (!part) throw new CommandError('MissingLabwareDefinition',uriFor(r))
  if (r.commandType==='loadLid' && !description(part).lid) throw new CommandError('LidNotLoadedError')
  return part
}

type Location = LoadRequest['params']['location']
export function deckAddress(location:Location) {
  if (typeof location!=='string') {
    if ('slotName' in location && /^[A-D][1-3]$/.test(location.slotName)) return location.slotName
    if ('addressableAreaName' in location && /^[A-D][1-4]$/.test(location.addressableAreaName))
      return location.addressableAreaName
  }
  throw new CommandError('UnsupportedCommandOption','location')
}

// Resolve only against the current tree. A parent reference is always an
// instance ID. It cannot fall back to another instance with the same name.
export function objectSeat(state:Assembly,r:LoadRequest,
  lookup:(id:string,kind:'module'|'labware')=>string) {
  const l=r.params.location
  if (typeof l==='object' && 'labwareId' in l) return lookup(l.labwareId,'labware')+'+'
  if (r.commandType==='loadLid') throw new CommandError('UnsupportedCommandOption','lid location')
  if (typeof l==='object' && 'moduleId' in l) {
    const parent=lookup(l.moduleId,'module')
    return parent.endsWith('4')?parent:parent+'+'
  }
  return labwareSlot(state,deckAddress(l))
}

export function resolveObject(tree:Devices,r:ObjectRequest) {
  if (r.commandType==='reloadLabware') {
    const device=tree.byId(r.params.labwareId)
    if (!device || !tree.spatial.labware(device)?.version) throw new CommandError('LabwareNotLoadedError')
    return device
  }
  if ('labwareId' in r.params && r.params.labwareId!==undefined)
    throw new CommandError('UnsupportedCommandOption','labwareId')
  const slot=objectSeat(tree.assembly,r,(id,kind)=>{
    const parent=tree.byId(id)
    if (!parent || (kind==='module' ? parent.definition?.kind!=='module' : !tree.spatial.labware(parent)))
      throw new CommandError('InvalidParent',id)
    return parent.bindingSlot
  })
  const item=tree.at(slot)
  if (!item || item.part!==partFor(r) || tree.spatial.labware(item)?.uri!==uriFor(r))
    throw new CommandError('LabwareNotLoadedError',slot)
  return item
}

type Segment = Readonly<
  {kind:'onLabware';labwareId:string;lidId?:string} | {kind:'onModule';moduleId:string} |
  {kind:'onAddressableArea';addressableAreaName:string} |
  {kind:'onCutoutFixture';possibleCutoutFixtureIds:readonly string[];cutoutId:string}
>
type AreaDef = {areasBySlot:Record<string,readonly string[]>}
const plates:Readonly<Record<string,AreaDef>>=layout.byId
const defaultPlate:Readonly<Record<string,string>>=layout.defaultBySlot
function sequence(ware:Labware,lid:boolean) {
  const path:Segment[]=[]
  let parent=ware.parent
  while(parent instanceof Labware) {
    path.push(Object.freeze({kind:'onLabware',labwareId:parent.id,...(lid && !path.length && {lidId:ware.id})}))
    parent=parent.parent
  }
  const mount=typeof parent==='string' ? parent : parent.mount
  const cutout=mount.endsWith('4')?mount[0]+'3':mount
  const name=typeof parent==='string' ? defaultPlate[cutout] : fixtures[parent.part]?.id
  const area=typeof parent==='string' ? mount : plates[name]?.areasBySlot[cutout]?.[0]
  if (!area) throw new CommandError('InvalidParent',mount)
  const possible=Object.keys(plates).filter(k=>plates[k].areasBySlot[cutout]?.includes(area)).sort()
  if (!possible.length) throw new CommandError('InvalidParent',area)
  path.push(Object.freeze({kind:'onAddressableArea',addressableAreaName:area}))
  if (typeof parent!=='string') path.push(Object.freeze({kind:'onModule',moduleId:parent.id}))
  path.push(Object.freeze({kind:'onCutoutFixture',possibleCutoutFixtureIds:Object.freeze(possible),cutoutId:'cutout'+cutout}))
  return Object.freeze(path)
}

// Geometry lives once in the pinned catalog. A receipt references that
// definition rather than claiming to reproduce fields outside the model.
export function objectReceipt(tree:Devices,device:Device) {
  const item=tree.spatial.labware(device)
  if (!item?.version) throw new CommandError('LabwareNotLoadedError')
  return Object.freeze({
    labwareId:item.id, definitionUri:item.uri,
    locationSequence:sequence(item,description(device.part).lid),
  })
}
