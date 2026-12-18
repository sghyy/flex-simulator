import { Flex } from '../flex/api/flex.ts'
import { jointValue } from '../flex/engine/engine.ts'
import type { Assembly } from '../flex/runtime/assembly.ts'
import { OperatorSession } from '../flex/sessions/operator.ts'

// The application owns this runtime for the lifetime of one simulated Flex.
// Presentation can attach after loading or be omitted entirely.
export function createDevice(assembly: Assembly, inputLocked: () => boolean = () => false) {
  const flex = new Flex(assembly)
  const engine = flex.engine
  engine.bindInputGuard(inputLocked)
  const operator = new OperatorSession(engine)
  function modules() {
    return engine.devices.modules
      .filter(m => ['cycler', 'shaker', 'reader'].includes(m.part))
      .map(m => ({
        id: m.id, slot: m.mount, part: m.part, open: jointValue(m) === 1,
        busy: engine.blocked, unknown: m.state.labware_latch_status === 'unknown',
        occupied: m.part === 'reader' && !!flex.assembly[m.mount + '+'],
        disabled: m.part === 'reader' && (!engine.devices.at('extension') || (!m.state.is_lid_on && !!flex.assembly[m.mount + '+'])),
      }))
      .sort((a, b) => a.slot.localeCompare(b.slot))
  }
  async function toggle(id: string) {
    const device = engine.devices.byId(id)
    if (!device) throw new Error('Detached hardware instance')
    const open = jointValue(device) === 1
    const params = { moduleId: device.id }
    switch (device.part) {
      case 'cycler':
        return engine.submit({commandType: open ? 'thermocycler/closeLid' : 'thermocycler/openLid',params})
      case 'reader':
        return engine.submit({commandType: open ? 'absorbanceReader/closeLid' : 'absorbanceReader/openLid',params})
      case 'shaker':
        return engine.submit({commandType: open ? 'heaterShaker/closeLabwareLatch' : 'heaterShaker/openLabwareLatch',params})
    }
    throw new Error('No toggle for this device')
  }
  return { flex, operator, modules, toggle }
}
export type ApplicationDevice = ReturnType<typeof createDevice>
