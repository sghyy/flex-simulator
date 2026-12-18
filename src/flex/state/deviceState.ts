import { Indicators } from '../simulation/indicators.ts'
import { Annotations } from '../simulation/annotations.ts'
import type { Devices } from '../runtime/devices.ts'
import type { Assembly } from '../runtime/assembly.ts'
import { home, type RigPose } from '../motion/gantry.ts'
import { CommandError } from '../engine/errors.ts'
import { ModuleEffects } from '../engine/moduleEffects.ts'

export class DeviceState {
  readonly devices: Devices
  readonly indicators = new Indicators()
  readonly annotations = new Annotations()
  readonly effects = new ModuleEffects()
  pose: RigPose = home
  door = 0
  lights = true
  lastSlot?: string
  locationRevision = 0
  layoutRevision = 0
  constructor(devices: Devices) { this.devices = devices }
  get assembly() { return this.devices.assembly }
  validateAssembly(next: Assembly) {
    // A direct showroom edit or restoring a previous tray must not insert
    // a plate through a closed reader lid on a retained instance.
    for (const [slot, item] of Object.entries(next)) {
      if (item?.part !== 'reader' || !next[slot + '+']) continue
      const reader = this.devices.byId(item.id)
      if (reader?.state.is_lid_on && this.assembly[reader.mount + '+']?.id !== next[slot + '+']?.id)
        throw new CommandError('ReaderLidClosed')
    }
  }
  replace(next: Assembly) {
    if (next === this.assembly) return
    this.validateAssembly(next)
    this.devices.reconcile(next)
    this.lastSlot = undefined
    this.effects.reconcile()
    this.indicators.reconcile()
    this.layoutRevision++
  }
  commitMotion(pose: RigPose, door: number, slot: string | undefined, invalidate: boolean) {
    this.pose = Object.freeze({ ...pose })
    this.door = door
    this.lastSlot = slot
    if (invalidate) this.locationRevision++
  }
  snapshot() {
    return Object.freeze({
      assembly: Object.freeze(Object.fromEntries(Object.entries(this.assembly).map(([slot, item]) =>
        [slot, item && Object.freeze({ ...item })])) as Assembly),
      revision: this.layoutRevision,
      locationRevision: this.locationRevision,
      motion: Object.freeze({ ...this.pose, door: this.door }),
      railLights: this.lights,
      hardware: Object.freeze(this.devices.all.map(device => {
        const parent = device.assemblyParent
        return Object.freeze({
          id: device.id,
          part: device.part,
          mount: device.mount,
          parent: typeof parent === 'string' ? parent : parent.id,
          usbPort: device.usbPort,
          state: device.state,
        })
      })),
    })
  }
}
