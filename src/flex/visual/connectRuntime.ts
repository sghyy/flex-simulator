import { MathUtils } from 'three'
import { Flex, AbsorbanceReaderContext, HeaterShakerContext, ThermocyclerContext } from '../api/flex.ts'
import { jointValue, type Animation, type Step } from '../engine/engine.ts'
import type { Menu } from '../../ui/hud.ts'
import type { buildMachine } from './machine.ts'
import { createGantry } from './gantry.ts'
import { projectJoint } from './jointProjection.ts'
import { readerTransfer } from './readerTransfer.ts'
import { t } from '../../i18n.ts'

type Machine = ReturnType<typeof buildMachine>
export function connectRuntime(
  machine: Machine,
  menu: Menu,
  update: () => void,
  invalidate: () => void,
  shadow: () => void,
  announce: (text: string) => void,
) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  let last: number | undefined
  function begin(step: Step): Animation {
    if (step.kind === 'axes') {
      const rig = createGantry(machine)
      return { duration: step.path.duration, sample: (ms) => rig.apply(step.path.at(ms)) }
    }
    const { target, joint, from, to, duration } = step
    const group = target && machine.installed.get(target.id)
    if (joint !== 'door' && !group) throw new Error('Missing installed model')
    if (target?.part === 'reader') {
      const grip = machine.installed.get(flex.gripper!.id)
      if (!grip) throw new Error('Missing gripper model')
      // Engine.tick reads this clip's duration only after sampling the home
      // endpoint. Measuring the grip sooner would bake in the service offset.
      let transfer: ReturnType<typeof readerTransfer> | undefined
      const atHome = () => (transfer ??= readerTransfer(machine, group!, grip, to === 1))
      return {
        get duration() {
          return atHome().duration
        },
        sample(ms) {
          // A rollback also samples unstarted clips at zero.
          if (ms === 0 && !transfer) return
          atHome().sample(ms)
        },
      }
    }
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
  const flex: Flex = new Flex(menu.state, {
    begin,
    blocked: () =>
      menu.busy ||
      !!menu.installation ||
      menu.switching ||
      machine.manual.busy ||
      !!machine.screen.instrumentStep,
    changed() {
      last = undefined
      menu.busy = flex.engine.busy
      if (!menu.busy) {
        const open = flex.engine.motion.door === 1
        if (open !== menu.open || machine.manual.openness !== Number(open)) machine.setDoor(open)
        menu.open = open
      }
      machine.screen.refreshModules()
      shadow()
      update()
      invalidate()
    },
  })
  function refresh() {
    flex.engine.reconcile(menu.state)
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
  machine.screen.setModuleControls({
    rows: () =>
      flex.modules
        .filter((m) => ['cycler', 'shaker', 'reader'].includes(m.part))
        .map((m) => ({
          id: m.id,
          slot: m.mount,
          part: m.part,
          open: jointValue(m) === 1,
          busy: flex.engine.busy,
          unknown: m.state.labware_latch_status === 'unknown',
          occupied: m.part === 'reader' && !!flex.assembly[m.mount + '+'],
          disabled:
            m.part === 'reader' && (!flex.gripper || (!m.state.is_lid_on && !!flex.assembly[m.mount + '+'])),
        }))
        .sort((a, b) => a.slot.localeCompare(b.slot)),
    toggle(id) {
      const d = flex.engine.devices.byId(id)
      if (!d || menu.busy || menu.environment !== 'lab') return
      const open = jointValue(d) === 1
      let result: Promise<unknown>
      if (d instanceof ThermocyclerContext || d instanceof AbsorbanceReaderContext)
        result = open ? d.close_lid() : d.open_lid()
      else if (d instanceof HeaterShakerContext)
        result = open ? d.close_labware_latch() : d.open_labware_latch()
      else return
      result.catch((e) => {
        if (e.name !== 'Cancelled')
          announce(t('无法执行模块动作，请检查装配', 'Check the module configuration'))
      })
    },
  })
  let lastBlocked = false
  function tick(now: number) {
    const blocked = flex.engine.blocked
    if (blocked !== lastBlocked) {
      lastBlocked = blocked
      machine.screen.refreshRunSetup()
    }
    if (!flex.engine.busy) {
      if (!machine.manual.busy && !menu.installation) flex.engine.observe(machine.manual.openness)
      return
    }
    if (flex.engine.paused) return
    const delta = last === undefined ? 0 : Math.max(0, Math.min(100, now - last))
    last = now
    flex.engine.tick(reduce.matches ? Infinity : delta)
    shadow()
    invalidate()
  }
  return { flex, tick, refresh }
}
