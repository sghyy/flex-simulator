import type { Move, RigPose } from '../motion/gantry.ts'
import type { Engine } from '../engine/engine.ts'
import { CommandError } from '../engine/errors.ts'
import type { Assembly } from '../runtime/assembly.ts'
import type { Owner } from './access.ts'

// The operator owns a maintenance lease across all the wizard's screen and
// touch steps. A door outside a wizard gets its own short-lived lease.
export class OperatorSession {
  private engine: Engine
  private owner?: Owner
  private sweep = 0
  constructor(engine: Engine) { this.engine = engine }
  get active() { return this.owner?.kind === 'maintenance' }
  begin() {
    if (this.owner) throw new CommandError('DeviceBusy')
    this.owner = this.engine.acquire('maintenance')
  }
  end() {
    ++this.sweep
    if (this.owner) this.engine.release(this.owner)
    this.owner = undefined
  }
  plan(name: Move, linked: boolean, start?: RigPose) {
    if (!this.owner) throw new CommandError('NotMaintenanceOwner')
    return this.engine.servicePath(this.owner, name, linked, start)
  }
  home() {
    if (!this.active) throw new CommandError('NotMaintenanceOwner')
    this.engine.manualEndpoint({ commandType: 'home' }, this.owner)
  }
  prepare(next: Assembly, guided: boolean) {
    if (guided && !this.active) throw new CommandError('NotMaintenanceOwner')
    return this.engine.prepareLayout(next, guided ? this.owner : undefined)
  }
  door(open: boolean, present: (finish: () => void) => void) {
    const owner = this.owner ??= this.engine.acquire('manual')
    const ticket = ++this.sweep
    const finish = (success: boolean) => {
      if (this.owner !== owner || ticket !== this.sweep) return
      ++this.sweep
      try {
        if (success) this.engine.manualEndpoint({
          commandType: open ? 'simulator/openDoor' : 'simulator/closeDoor',
        }, owner)
      } finally {
        if (owner.kind === 'manual') this.end()
      }
    }
    try { present(() => finish(true)) }
    catch (e) { finish(false); throw e }
  }
}
