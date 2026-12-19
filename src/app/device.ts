import { SceneController } from '../flex/runtime/scene.ts'
import { jointValue } from '../flex/motion/controls.ts'
import type { Assembly } from '../flex/runtime/assembly.ts'
import { OperatorSession } from '../flex/sessions/operator.ts'

// The application owns this runtime for the lifetime of one simulated Flex.
// Presentation can attach after loading or be omitted entirely.
export function createDevice(assembly: Assembly, inputLocked: () => boolean = () => false) {
  const scene = new SceneController(assembly,inputLocked)
  const operator = new OperatorSession(scene)
  function modules() {
    return scene.devices.modules
      .filter(m => ['cycler', 'shaker', 'reader'].includes(m.part))
      .map(m => ({
        id: m.id, slot: m.mount, part: m.part, open: jointValue(m) === 1,
        busy: scene.blocked, unknown: m.state.labware_latch_status === 'unknown',
        occupied: m.part === 'reader' && !!scene.assembly[m.mount + '+'],
        disabled: m.part === 'reader' && (!scene.devices.at('extension') || (!m.state.is_lid_on && !!scene.assembly[m.mount + '+'])),
      }))
      .sort((a, b) => a.slot.localeCompare(b.slot))
  }
  return { scene, operator, modules, toggle: (id:string)=>scene.toggle(id) }
}
export type ApplicationDevice = ReturnType<typeof createDevice>
