import type { Move, RigPose } from '../motion/gantry.ts'
import type { SceneController } from '../runtime/scene.ts'
import { SceneError } from './access.ts'
import type { Assembly } from '../runtime/assembly.ts'
import type { Owner } from './access.ts'

// The operator owns a maintenance lease across all the wizard's screen and
// touch steps. A door outside a wizard gets its own short-lived lease.
export class OperatorSession {
  private scene: SceneController
  private owner?: Owner
  private sweep = 0
  constructor(scene: SceneController) { this.scene = scene }
  get active() { return this.owner?.kind === 'maintenance' }
  begin() {
    if (this.owner) throw new SceneError('DeviceBusy')
    this.owner = this.scene.acquire('maintenance')
  }
  end() {
    ++this.sweep
    if (this.owner) this.scene.release(this.owner)
    this.owner = undefined
  }
  plan(name: Move, linked: boolean, start?: RigPose) {
    if (!this.owner) throw new SceneError('NotMaintenanceOwner')
    return this.scene.servicePath(this.owner, name, linked, start)
  }
  home() {
    if (!this.owner || !this.active) throw new SceneError('NotMaintenanceOwner')
    this.scene.finishManual(this.owner, "home")
  }
  prepare(next: Assembly, guided: boolean) {
    if (guided && !this.active) throw new SceneError('NotMaintenanceOwner')
    return this.scene.prepareLayout(next, guided ? this.owner : undefined)
  }
  door(open: boolean, present: (finish: () => void) => void) {
    const owner = this.owner ??= this.scene.acquire('manual')
    const ticket = ++this.sweep
    const finish = (success: boolean) => {
      if (this.owner !== owner || ticket !== this.sweep) return
      ++this.sweep
      try {
        if (success) this.scene.finishManual(owner, open)
      } finally {
        if (owner.kind === 'manual') this.end()
      }
    }
    try { present(() => finish(true)) }
    catch (e) { finish(false); throw e }
  }
}
