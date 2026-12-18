// Explicitly reviewed *subsets* of the simulator surface, never inferred from
// name matches, Python call edges, or a matching command in a reference trace.
// Unlisted upstream additions must remain unavailable until individually reviewed.
const words = (s) => s.trim().split(/\s+/)
const subset = {
  AbsorbanceReaderContext: 'close_lid open_lid serial_number',
  FlexStackerContext: 'get_stored_labware serial_number',
  HeaterShakerContext: `close_labware_latch current_speed deactivate_heater deactivate_shaker
    labware_latch_status open_labware_latch serial_number set_and_wait_for_shake_speed
    set_and_wait_for_temperature set_shake_speed set_target_temperature speed_status
    target_speed target_temperature temperature_status wait_for_temperature`,
  InstrumentContext: `active_channels channels current_tip_source_well drop_tip has_tip model
    mount move_to name pick_up_tip return_tip`,
  Labware: 'is_tiprack load_name parent wells wells_by_name',
  ModuleContext: 'labware model parent',
  ProtocolContext: `api_version comment create_timer deck delay door_closed home is_simulating
    load_instrument load_labware load_module loaded_instruments loaded_labwares loaded_modules
    move_labware pause rail_lights_on resume robot set_rail_lights wait_for_tasks`,
  RobotContext: 'close_gripper_jaw open_gripper_jaw',
  Task: 'created_at done finished_at started',
  TemperatureModuleContext: 'await_temperature deactivate serial_number set_temperature start_set_temperature status target',
  ThermocyclerContext: `block_target_temperature block_temperature_status close_lid deactivate
    deactivate_block deactivate_lid lid_position lid_target_temperature lid_temperature_status
    open_lid serial_number set_block_temperature set_lid_temperature start_set_block_temperature
    start_set_lid_temperature`,
  VacuumModuleContext: 'close_vent open_vent serial_number',
  Well: 'has_tip parent well_name',
}
export const reviewedMembers = new Set(
  Object.entries(subset).flatMap(([k, s]) => words(s).map((n) => k + '.' + n)),
)

// Class-level gates supplement the individual @requires_version decorators.
// See class docstrings in protocol_api/{module_contexts,robot_context}.py.
export const classFloor = {
  AbsorbanceReaderContext: '2.21',
  FlexStackerContext: '2.25',
  MagneticBlockContext: '2.15',
  RobotContext: '2.22',
  VacuumModuleContext: '2.31',
}
// A removal note can apply to a single argument (e.g. load_module). Only
// verified whole-member removals may deactivate a method at the metadata layer.
const removed = new Set(['InstrumentContext.speed', 'Labware.previous_tip', 'Labware.return_tips'])
const queries = new Set(words(`__getitem__ __iter__ __len__ as_shared_data_model is_lid_on
  is_simulating commands current_tip_source_well get_minimum_liquid_sense_height
  columns columns_by_index columns_by_name next_tip previous_tip rows rows_by_index rows_by_name
  well wells wells_by_index wells_by_name axis_coordinates_for build_axis_map
  plunger_coordinates_for_named_position plunger_coordinates_for_volume as_dict as_list_of_tuples
  get_for get_for_volume get_all parse_as_csv`))

export function memberPolicy(className, name, declaration, mapping) {
  const key = className + '.' + name
  const status = className === 'MagneticModuleContext' || removed.has(key)
    ? 'not-applicable'
    : reviewedMembers.has(key) ? 'subset' : 'unimplemented'
  const owner =
    className === 'Task' ? 'task' :
    ['Labware', 'Well', 'Deck', 'TrashBin', 'WasteChute'].includes(className) ? 'spatial' :
    className === 'RobotContext' ? 'motion' :
    className === 'ProtocolContext' ? 'protocol' :
    className.endsWith('ModuleContext') || className === 'InstrumentContext' ||
      ['AbsorbanceReaderContext', 'FlexStackerContext', 'HeaterShakerContext', 'MagneticBlockContext', 'ThermocyclerContext'].includes(className)
      ? 'hardware' : 'protocol'
  if (declaration.kind === 'setter') return [status, owner, 'state']
  if (declaration.kind === 'property' || queries.has(name) || name.startsWith('get_') ||
      ['Deck', 'Well', 'TrashBin', 'WasteChute'].includes(className) && !name.startsWith('load_'))
    return [status, name === 'door_closed' ? 'motion' : name === 'rail_lights_on' ? 'hardware' : owner, 'query']
  if (key === 'ProtocolContext.pause' || key === 'ProtocolContext.resume') return [status, 'session', 'control']
  if (className === 'ProtocolContext' && name.startsWith('load_')) return [status, 'protocol', 'binding']
  if (mapping.commands.length === 1) {
    const policy = commandPolicy(mapping.commands[0])
    return [status, policy[1], policy[2]]
  }
  if (mapping.commands.length > 1 || /^(transfer|distribute|consolidate)/.test(name)) return [status, owner, 'composite']
  return [status, owner, 'state']
}

// Canonical engine capability names only. Tests check that this list stays
// synchronized with the live engine and the session's intercepted controls.
export const reviewedCommands = new Set(words(`
  thermocycler/openLid thermocycler/closeLid heaterShaker/openLabwareLatch
  heaterShaker/closeLabwareLatch absorbanceReader/openLid absorbanceReader/closeLid
  robot/openGripperJaw robot/closeGripperJaw simulator/openDoor simulator/closeDoor
  temperatureModule/setTargetTemperature temperatureModule/deactivate temperatureModule/waitForTemperature
  heaterShaker/setTargetTemperature heaterShaker/waitForTemperature heaterShaker/deactivateHeater
  heaterShaker/setShakeSpeed heaterShaker/setAndWaitForShakeSpeed heaterShaker/deactivateShaker
  thermocycler/setTargetBlockTemperature thermocycler/setTargetLidTemperature
  thermocycler/waitForBlockTemperature thermocycler/waitForLidTemperature
  thermocycler/deactivateBlock thermocycler/deactivateLid vacuumModule/openVent vacuumModule/closeVent
  moveLabware pickUpTip dropTip moveToWell waitForDuration createTimer waitForTasks
  comment setRailLights home calibration/moveToMaintenancePosition waitForResume
`))
export const local = ['simulator/openDoor', 'simulator/closeDoor']
export function commandPolicy(name) {
  const status = name.startsWith('magneticModule/') ? 'not-applicable'
    : name.startsWith('unsafe/') ? 'internal'
    : reviewedCommands.has(name) ? 'subset' : 'unimplemented'
  const id = name.replace(/^unsafe\//, '')
  if (id === 'waitForResume') return [status, 'session', 'manual']
  if (id === 'createTimer') return [status, 'task', 'background']
  if (id.startsWith('waitFor')) return [status, 'task', 'wait']
  if (id.includes('/waitFor')) return [status, 'hardware', 'wait']
  if (id.endsWith('/setAndWaitForShakeSpeed')) return [status, 'hardware', 'composite']
  if (id.includes('/start') || id.includes('/setTarget') || id.endsWith('/setShakeSpeed'))
    return [status, 'hardware', 'background']
  if (/^(load|reload)/.test(id)) return [status, 'protocol', 'binding']
  if (/^(comment|createCSV|csvWriteRow|custom)$/.test(id)) return [status, 'command', 'state']
  if (id.startsWith('get')) return [status, 'hardware', 'query']
  if (/^(home|retractAxis|move|robot\/|simulator\/|calibration\/move)/.test(id) ||
      /\/(openLid|closeLid|openLabwareLatch|closeLabwareLatch)$/.test(id))
    return [status, 'motion', 'motion']
  if (/^(pickUpTip|dropTip|flexStacker\/|calibration\/)/.test(id) || /\/(run|retrieve|store)/.test(id))
    return [status, 'hardware', 'composite']
  return [status, 'hardware', 'state']
}
