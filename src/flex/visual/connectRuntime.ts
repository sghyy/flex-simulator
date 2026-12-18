import { MathUtils } from 'three'
import type { ApplicationDevice } from '../../app/device.ts'
import { jointValue, type Animation, type Step } from '../engine/engine.ts'
import type { Menu } from '../../ui/hud.ts'
import type { buildMachine } from './machine.ts'
import { createGantry } from './gantry.ts'
import { projectJoint } from './jointProjection.ts'
import { readerTransfer } from './readerTransfer.ts'
import { carry } from './carry.ts'
import { discardMotion, tipMotion, syncTipVisuals } from './tip.ts'
import { createShakerOrbit } from './shakerOrbit.ts'
import { createModuleIdentification } from './moduleIdentification.ts'
import type { Assembly } from '../runtime/assembly.ts'
import { t } from '../../i18n.ts'

type Machine = ReturnType<typeof buildMachine>
export function connectRuntime(
  app: ApplicationDevice,
  machine: Machine,
  menu: Menu,
  update: () => void,
  invalidate: () => void,
  shadow: () => void,
  announce: (text: string) => void,
  setRailLights: (on: boolean) => void = () => {},
  captureDeck?: () => Promise<ImageBitmap>,
) {
  const { flex, operator } = app
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  let last: number | undefined
  const orbit = createShakerOrbit(machine)
  const identify = createModuleIdentification(machine)
  let projectedRevision = flex.engine.locationRevision
  function syncIdlePose(force = false) {
    const engine = flex.engine
    const owner = engine.session?.kind
    // During a manual sweep, setDoor() would discard the operator's pending
    // completion. A maintenance preview likewise owns its temporary rig.
    if (engine.busy || owner === 'manual' || owner === 'maintenance') return
    // Refresh also runs after late GLB attachment and model replacement.
    // A conditional home may retire a reference without creating an axis
    // clip, so the committed pose must be projectable without any playback.
    if (force || projectedRevision !== engine.locationRevision) {
      createGantry(machine).apply(engine.pose)
      projectedRevision = engine.locationRevision
    }
    const open = engine.motion.door === 1
    if (open !== menu.open || machine.manual.openness !== Number(open)) machine.setDoor(open)
    menu.open = open
  }
  function syncLights() {
    const engine = flex.engine
    setRailLights(engine.railLights)
    identify(engine, reduce.matches)
    machine.syncLamps?.(engine.railLights, flex.runSession?.status, engine.statusBarAnimation, engine.statusBarRevision)
  }
  let onMove: ((old: Assembly, next: Assembly) => void) | undefined
  function begin(step: Step): Animation {
    if (step.kind === 'discard') return discardMotion(machine, step.plan)
    if (step.kind === 'axes') {
      const rig = createGantry(machine)
      return { duration: step.path.duration, sample: (ms) => rig.apply(step.path.at(ms)) }
    }
    if (step.kind === 'carry') return carry(machine, step.plan)
    if (step.kind === 'tip') return tipMotion(machine, step.plan)
    if (step.kind === 'reader') {
      const reader = machine.installed.get(step.target.id)
      const grip = machine.installed.get(flex.gripper!.id)
      if (!grip || !reader) throw new Error('Missing reader or gripper model')
      return readerTransfer(machine, reader, grip, step.plan)
    }
    if (step.kind === 'wait')
      return step.stopOrbitId
        ? orbit.stop(step.stopOrbitId, step.duration)
        : { duration: step.duration, sample() {} }
    const { target, joint, from, to, duration } = step
    const group = target && machine.installed.get(target.id)
    if (joint !== 'door' && !group) throw new Error('Missing installed model')
    return {
      duration,
      sample(ms) {
        const u = joint === 'door' || joint === 'jaws' ? MathUtils.smoothstep(ms, 0, duration) : ms / duration
        const value = MathUtils.lerp(from, to, u)
        if (joint === 'door') machine.manual.previewDoor(value)
        else projectJoint(group!, joint, value)
      },
    }
  }
  flex.engine.attachProjection({
    begin,
    fault: (error) => {
      console.error('Flex projection', error)
      announce(t('设备画面未同步，请重新加载', 'Display out of sync. Reload the scene.'))
    },
    changed() {
      last = undefined
      menu.busy = flex.engine.busy
      if (menu.state !== flex.assembly) {
        const previous = menu.state
        menu.state = flex.assembly
        onMove?.(previous, menu.state)
        machine.screen.refreshDeck()
        machine.screen.refreshRunSetup()
      }
      syncIdlePose()
      syncLights()
      machine.screen.refreshModules()
      shadow()
      update()
      invalidate()
    },
  })
  function refresh() {
    syncLights()
    // An in-flight clip owns the meshes until it settles, including while
    // paused. Replaying the committed joints here snaps a lid back to rest.
    if (flex.engine.busy) {
      machine.screen.refreshModules()
      return
    }
    syncIdlePose(true)
    syncTipVisuals(machine, flex.engine.devices)
    for (const item of flex.engine.devices.all) {
      const group = machine.installed.get(item.id)
      if (!group) continue
      if (item.part === 'cycler' || item.part === 'reader') projectJoint(group, 'lid', jointValue(item))
      if (item.part === 'shaker' && item.state.labware_latch_status !== 'unknown')
        projectJoint(group, 'latch', jointValue(item))
      if (item.part === 'grip') projectJoint(group, 'jaws', jointValue(item))
    }
    machine.screen.refreshModules()
  }
  machine.screen.bindDisplay({
    lights:()=>flex.engine.railLights,
    doorClosed:()=>flex.engine.motion.door === 0,
    busy:()=>menu.busy || flex.engine.blocked || !!menu.installation,
    home:async()=>{ await flex.engine.submit({commandType:'home', params:{}}) },
    toggle:async()=>{ await flex.engine.submit({commandType:'setRailLights', params:{on:!flex.engine.railLights}}) },
    leds:machine.setStatusLights,
    capture:captureDeck ?? (()=>Promise.reject(new Error('Camera unavailable'))),
  })
  machine.screen.setModuleControls({
    rows: app.modules,
    toggle(id) {
      if (menu.busy || menu.environment !== 'lab') return
      app.toggle(id).catch((e) => {
        if (e.name !== 'Cancelled')
          announce(t('无法执行模块动作，请检查装配', 'Check the module configuration'))
      })
    },
  })
  let lastBlocked = false
  function tick(now: number) {
    // Pausing can change the front status color without dispatching a command.
    machine.syncLamps?.(flex.engine.railLights, flex.runSession?.status, flex.engine.statusBarAnimation, flex.engine.statusBarRevision)
    const blocked = flex.engine.blocked
    if (blocked !== lastBlocked) {
      lastBlocked = blocked
      machine.screen.refreshRunSetup()
    }
    const paused = flex.engine.paused || flex.runSession?.status === 'paused'
    const engine = flex.engine
    const moving = engine.busy || engine.backgroundPending || (!reduce.matches && engine.continuousMotion)
    const active = moving || (!reduce.matches && engine.identifyingTower)
    if (!paused && active) {
      const delta = last === undefined ? 0 : Math.max(0, Math.min(100, now - last))
      last = now
      engine.tick(reduce.matches ? Infinity : delta)
    } else last = undefined
    orbit.sample(engine.devices, engine.now, reduce.matches, device => engine.orbitTurns(device))
    identify(engine, reduce.matches)
    if (paused || !active) return
    if (moving) shadow()
    invalidate()
  }
  return {
    flex, operator,
    tick,
    refresh,
    onMove(fn: NonNullable<typeof onMove>) {
      onMove = fn
    },
  }
}
