import { Indicators } from '../simulation/indicators.ts'
import { Annotations } from '../simulation/annotations.ts'
import type { Device, Devices } from '../runtime/devices.ts'
import type { Assembly } from '../runtime/assembly.ts'
import { home, type RigPose } from '../motion/gantry.ts'
import type { SurfaceReference } from '../motion/preview.ts'
import { CommandError } from '../engine/errors.ts'
import { ModuleEffects } from '../engine/moduleEffects.ts'

export type StatusBarAnimation = 'idle' | 'confirm' | 'updating' | 'disco' | 'off'
export type ModuleIdentification = Readonly<{
  color: 'red' | 'green' | 'blue' | 'yellow' | 'white'
  startedAt: number
}>

export class DeviceState {
  readonly devices: Devices
  readonly indicators = new Indicators()
  readonly annotations = new Annotations()
  readonly effects = new ModuleEffects()
  readonly identifications = new Map<Device, ModuleIdentification>()
  identify(device: Device, start: boolean, name: string | null | undefined, now: number) {
    if (!start) {
      this.identifications.delete(device)
      return
    }
    // Both 10.1.0 drivers use LEDColor.from_name(). The hardware layer
    // supplies BLUE for an omitted or empty name, unknown names map to WHITE.
    const key = (name || 'blue').toLowerCase()
    const color = key === 'blue' || key === 'red' || key === 'green' || key === 'yellow' ? key : 'white'
    this.identifications.set(device, Object.freeze({ color, startedAt: now }))
  }
  pose: RigPose = home
  door = 0
  lights = true
  statusBarAnimation: StatusBarAnimation = 'idle'
  statusBarRevision = 0
  // OT3 backends/status_bar_state.py: confirmation and disco are single shots.
  // Their projected animation may still be playing while hardware reports idle.
  get statusBar() {
    const value = this.statusBarAnimation
    return value === 'confirm' || value === 'disco' ? 'idle' : value
  }
  lastSlot?: string
  surface?: SurfaceReference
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
    for (const device of this.identifications.keys())
      if (!device.valid) this.identifications.delete(device)
    this.lastSlot = undefined
    this.surface = undefined
    this.effects.reconcile()
    this.indicators.reconcile()
    this.layoutRevision++
  }
  commitMotion(pose: RigPose, door: number, slot: string | undefined, invalidate: boolean, surface?: SurfaceReference) {
    this.pose = Object.freeze({ ...pose })
    this.door = door
    this.lastSlot = slot
    // Waits, lights and unrelated joints keep the last committed marker.
    if (invalidate || slot === undefined) this.surface = surface
    if (invalidate) this.locationRevision++
  }
  snapshot() {
    return Object.freeze({
      assembly: Object.freeze(Object.fromEntries(Object.entries(this.assembly).map(([slot, item]) =>
        [slot, item && Object.freeze({ ...item })])) as Assembly),
      revision: this.layoutRevision,
      locationRevision: this.locationRevision,
      motion: Object.freeze({ ...this.pose, door: this.door }),
      surface: this.surface,
      railLights: this.lights,
      statusBar: this.statusBar,
      statusBarAnimation: this.statusBarAnimation,
      statusBarRevision: this.statusBarRevision,
      hardware: Object.freeze(this.devices.all.map(device => {
        const parent = device.assemblyParent
        return Object.freeze({
          id: device.id,
          part: device.part,
          mount: device.mount,
          parent: typeof parent === 'string' ? parent : parent.id,
          usbPort: device.usbPort,
          identification: this.identifications.get(device),
          state: device.state,
        })
      })),
    })
  }
}
