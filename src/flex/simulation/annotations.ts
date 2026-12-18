import { CommandError } from '../engine/errors.ts'
import type { Device } from '../runtime/devices.ts'
import type { Labware, Well } from '../runtime/spatial.ts'
import type { Liquid } from '../api/values.ts'

export type Marker = Readonly<{liquid: Liquid | null; volume: number}>
type VisualChannel = Readonly<{tipId: string; contents: Marker; air: number}>
type View = (ware: Labware) => Labware
export const annotationCommands = Object.freeze([
  'aspirate', 'dispense', 'airGapInPlace', 'blowout', 'blowOutInPlace', 'prepareToAspirate',
])

// A single visual channel holds a label and a counter. No flow model, recipes,
// sensor readings, inferred liquid classes, or calibration data are involved.
export class Annotations {
  // Match the lifetime of the associated Well views. A run may end while
  // a tip is still mounted. Its visual counters must not enter the next run.
  private readonly live = new WeakMap<Device, VisualChannel>()
  private owner?: {id: string; view: View; channels: WeakMap<Device, VisualChannel>}
  private get channels() { return this.owner?.channels ?? this.live }
  attach(id: string, view: View) {
    if (this.owner?.id !== id) this.owner = {id, view, channels: new WeakMap()}
  }
  release(id: string) { if (this.owner?.id === id) this.owner = undefined }
  well(physical: Well, runId?: string) {
    if (!runId) return physical
    if (this.owner?.id !== runId) throw new CommandError('RunClosed')
    return this.owner.view(physical.parent).wells()[physical.index]
  }
  contents(tool: Device, tipId?: string) {
    const entry = this.channels.get(tool)
    return entry && tipId === entry.tipId ? entry : undefined
  }
  remove(tool: Device) {
    this.live.delete(tool)
    this.owner?.channels.delete(tool)
  }
  plan(action: string, tool: Device, tipId: string, value?: number, well?: Well) {
    const capacity = tool.definition?.nominalCapacityUl
    if (!capacity) throw new CommandError('MissingDefinition')
    const channels = this.channels
    const snapshot = channels.get(tool)
    const previous = this.contents(tool, tipId)
    const held = previous?.contents ?? {liquid:null, volume:0}
    const air = previous?.air ?? 0
    const source = well?.virtualLiquid
    let next = held, nextAir = air
    let update: Marker | undefined
    const remaining = capacity - held.volume - air
    const amount = value ?? (action === 'dispense' ? held.volume : remaining)
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) throw new CommandError('InvalidVolume')
    if (action === 'prepareToAspirate') {
      if (held.volume || air) throw new CommandError('ChannelOccupied')
    } else if (action === 'airGapInPlace') {
      if (amount > remaining) throw new CommandError('ChannelCapacityExceeded')
      nextAir += amount
    } else if (action === 'aspirate') {
      if (!well || !source) throw new CommandError('UntrackedWell')
      if (amount > remaining) throw new CommandError('ChannelCapacityExceeded')
      if (amount > source.volume) throw new CommandError('InsufficientVirtualVolume')
      if (amount && held.volume && held.liquid !== source.liquid) throw new CommandError('MixedLabelsUnsupported')
      next = {liquid:amount ? source.liquid : held.liquid, volume:held.volume + amount}
      update = {liquid:source.liquid, volume:source.volume - amount}
    } else {
      const clear = action !== 'dispense'
      const delta = clear ? held.volume : amount
      if (delta > held.volume) throw new CommandError('InsufficientVirtualVolume')
      if (well) {
        if (!source) throw new CommandError('UntrackedWell')
        if (source.volume + delta > well.max_volume) throw new CommandError('WellCapacityExceeded')
        if (source.volume && delta && held.liquid !== source.liquid) throw new CommandError('MixedLabelsUnsupported')
        update = {liquid:delta ? held.liquid : source.liquid, volume:source.volume + delta}
      } else if (!clear) throw new CommandError('MissingWell')
      next = {liquid:held.volume === delta ? null : held.liquid, volume:held.volume - delta}
      if (clear) nextAir = 0
    }
    return {
      volume:next.volume,
      commit: () => {
        if (channels !== this.channels || channels.get(tool) !== snapshot ||
            !tool.valid || (well && (!well.valid || source !== well.virtualLiquid)))
          throw new CommandError('StaleAnnotation')
        if (well && update) well.replaceAnnotation(source, update)
        this.channels.set(tool, Object.freeze({tipId, contents:Object.freeze(next), air:nextAir}))
      },
    }
  }
}
