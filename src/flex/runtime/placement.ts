import hardware from '../data/hardware.ts'
import { footprintOffset, mountFace } from '../geometry/footprints.ts'
import type { WareGeometry } from '../geometry/ware.ts'
import type { PointMm } from '../geometry/shape.ts'
import { definitionFor } from './devices.ts'
import { fixtures, labwareSlot, parentOf, type Assembly } from './assembly.ts'
import type { Placement } from './instances.ts'
import anchors from '../../../data/kinematics/anchors.json' with { type: 'json' }
import deckData from '../../../data/assembly/fixtures.json' with { type: 'json' }

/** A physical reference in Flex space. Identical targets can be used for a
 * first attachment, a later arrival, a handoff or a mechanical transfer. */
export type Mount =
  | { kind:'area'; name:string }
  | { kind:'module'; id:string }
  | { kind:'object'; id:string }
  | { kind:'inventory'; owner?:string }
  | { kind:'external' }
  | { kind:'chute' }

export type PlacementContext = Readonly<{
  assembly: Assembly
  modules: ReadonlyMap<string,string>
  moduleParts: ReadonlyMap<string,string>
  wares: ReadonlyMap<string,WareGeometry & Placement>
  offsets: ReadonlyMap<string,PointMm>
}>

const mounts: Record<string,number[]> = hardware.mounts
const surfaces: Record<string,{positionMm:number[]}> = deckData.areas
const cutouts: Record<string,string> = {}
for (const fixture of Object.values(deckData.byId)) {
  for (const [slot,areas] of Object.entries(fixture.areasBySlot)) {
    for (const area of areas as string[]) cutouts[area]=slot
  }
}

const none: PointMm = [0,0,0]
const add = (a:readonly number[], b:readonly number[]):PointMm => [a[0]+b[0],a[1]+b[1],a[2]+b[2]]
const xyz = (p?: {x?:number;y?:number;z?:number}):PointMm => [p?.x ?? 0,p?.y ?? 0,p?.z ?? 0]

/** Flex-local XYZ in millimetres, derived from the locked deck fixture definitions. */
export function addressOrigin(name:string):PointMm {
  const slot=Object.hasOwn(cutouts,name) && cutouts[name]
  if (!slot || !Object.hasOwn(surfaces,name)) throw new Error('Unknown Flex address '+name)
  return add(mounts[slot],surfaces[name].positionMm)
}

/** Parent-first initialization may use the catalogue placement. During a
 * transfer, always pass live positions to resolve moving supports at that time. */
export function resolvePlacement(layout:PlacementContext, ware:WareGeometry, mount:Mount,
  positions?:ReadonlyMap<string,PointMm | Placement>,offsetId?:string): Placement {
  const {assembly}=layout
  const parent=mount.kind==='object'?layout.wares.get(mount.id):undefined
  const area=mount.kind==='area'?mount.name:undefined
  const moduleId=mount.kind==='module'?mount.id:undefined
  const moduleSlot=moduleId && layout.modules.get(moduleId)
  const modulePart=moduleId && layout.moduleParts.get(moduleId)
  const d=ware.definition
  const offDeck={position:none,offDeck:true}
  if (mount.kind==='inventory') return {...offDeck,parentId:mount.owner}
  if (mount.kind==='chute') return {position:addressOrigin('gripperWasteChute'),offDeck:true}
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
  } else if (area && /^[A-D][1-4]$/.test(area)) {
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
  } else if (mount.kind==='external') return offDeck
  else throw new Error('Unknown recorded parent for '+ware.name)
  const position=add(add(origin,local),offset)
  if (!position.every(Number.isFinite)) throw Error('Invalid recorded placement for '+ware.name)
  return {position,offDeck:inheritedHidden,parentId,slot,offsetId}
}
