import { CommandError } from '../engine/errors.ts'
import { finite } from './values.ts'
import type { Device, Devices } from '../runtime/devices.ts'

export type DisposalOffset = Readonly<{ x: number; y: number; z: number }>
type Offset = Partial<DisposalOffset>
// shared-data/deck/definitions/5/ot3_standard.json, cutoutFixtures[].height.
// This is the fixture height, not the height of a waste container below the table.
abstract class Disposal {
  protected readonly device: Device
  private readonly delta: DisposalOffset
  protected readonly slot: string
  constructor(device: Device, {x = 0, y = 0, z = 0}: Offset = {}) {
    this.device = device
    this.slot = device.mount
    this.delta = Object.freeze({x: finite(x), y: finite(y), z: finite(z)})
  }
  get valid() { return this.device.valid && this.device.mount === this.slot }
  belongsTo(tree: Devices) { return this.valid && tree.at(this.slot) === this.device }
  get offset() { return this.delta }
  get location() {
    if (!this.valid) throw new CommandError('DetachedFixture')
    return this.slot
  }
}
export class TrashBin extends Disposal {
  override get valid() { return super.valid && this.device.part === 'trash' }
  get area_name() { return 'movableTrash' + this.location }
  get height() { return 40 }
  top(options: Offset = {}) {
    if (!this.valid) throw new CommandError('DetachedFixture')
    return new TrashBin(this.device, options)
  }
}
export class WasteChute extends Disposal {
  private readonly present: () => boolean
  constructor(device: Device, present: () => boolean, options: Offset = {}) {
    super(device, options)
    this.present = present
  }
  override get valid() { return super.valid && this.slot === 'D3' && this.present() }
  get area_name() { return '1ChannelWasteChute' }
  get height() { return 124.5 }
  top(options: Offset = {}) {
    if (!this.valid) throw new CommandError('DetachedFixture')
    return new WasteChute(this.device, this.present, options)
  }
}
export class GroupedSteps {
  readonly name: string
  readonly description: string | null
  private readonly close: () => void
  private finished = false
  constructor(name: string, description: string | null, close: () => void) {
    this.name = name
    this.description = description
    this.close = close
  }
  get done() { return this.finished }
  async end_group() { this.closeNow() }
  /** @internal IteratorClose must surface failures synchronously. */
  closeNow() {
    if (this.finished) throw new CommandError('GroupAlreadyEnded')
    this.close()
    this.finished = true
  }
}
