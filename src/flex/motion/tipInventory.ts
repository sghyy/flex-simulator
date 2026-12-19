import { t } from '../../i18n.ts'

/** A rack belongs to the recording, not to its current deck slot. A virtual
 * shell never appears in this table. The next generation is deterministic. */
export type RackState = 'clean' | 'used' | 'empty'
export type TipEntity = Readonly<{
  id: string
  state: Exclude<RackState, 'empty'>
  source: 'loaded' | 'explicit' | 'returned'
}>
export type Slots = readonly (TipEntity | null)[]
export type Vacancies = ReadonlyMap<string, ReadonlySet<number>>
export type Inventory = Readonly<{
  inventory: ReadonlyMap<string, Slots>
  /** Sparse index used by the instanced rack projection. */
  missing: Vacancies
}>

export function rackIndex(well: string): number {
  if (typeof well !== 'string' || !/^[A-H]([1-9]|1[012])$/.test(well)) {
    throw Error(t('未知的吸头位','Unknown tip position'))
  }
  return (Number(well.slice(1)) - 1) * 8 + well.charCodeAt(0) - 65
}
export function rackWell(index: number) {
  return String.fromCharCode(65 + index % 8) + (Math.floor(index / 8) + 1)
}

function fullRack(rack: string): Slots {
  return Array.from({length:96}, (_,index) => ({
    id: JSON.stringify([rack, rackWell(index), null]), state:'clean', source:'loaded',
  }))
}

export function addRacks(previous: Inventory, ids: Iterable<string>): Inventory {
  const inventory = new Map(previous.inventory)
  for (const id of ids) if (!inventory.has(id)) inventory.set(id,fullRack(id))
  return {inventory, missing:previous.missing}
}

export function storeRack(previous: Inventory, rack:string, slots:Slots):Inventory {
  const absent = new Set<number>()
  slots.forEach((item,index) => { if (!item) absent.add(index) })
  const missing = new Map(previous.missing)
  if (absent.size) missing.set(rack,absent)
  else missing.delete(rack)
  return {inventory:new Map(previous.inventory).set(rack,slots),missing}
}

export function setRackState(previous:Inventory, rack:string, wells:readonly string[],
  state:RackState, step:number):Inventory {
  if (!Array.isArray(wells) || !['empty','clean','used'].includes(state)) {
    throw Error(t('无法识别枪头库存记录','Unknown tip inventory state'))
  }
  const slots = [...(previous.inventory.get(rack) ?? fullRack(rack))]
  for (const well of wells) {
    const index = rackIndex(well)
    const old = slots[index]
    slots[index] = state==='empty' ? null : {
      id:old?.id ?? JSON.stringify([rack,well,step]),state,source:'explicit',
    }
  }
  return storeRack(previous,rack,slots)
}
