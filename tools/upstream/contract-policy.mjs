// Explicitly reviewed *subsets* of the simulator surface, never inferred from
// name matches, Python call edges, or a matching command in a reference trace.
// Unlisted upstream additions must remain unavailable until individually reviewed.
const words = (s) => s.trim().split(/\s+/)
const subset = {
  AspirateProperties: 'as_shared_data_model aspirate_position aspirate_position.setter mix pre_wet pre_wet.setter retract',
  BlowoutProperties: 'as_shared_data_model blowout_position blowout_position.setter enabled enabled.setter flow_rate flow_rate.setter location location.setter',
  Clearances: 'aspirate aspirate.setter dispense dispense.setter',
  DelayProperties: 'as_shared_data_model duration duration.setter enabled enabled.setter',
  LiquidHandlingPropertyByVolume: 'as_dict as_list_of_tuples clear_values delete_for_volume get_for_volume reset_values set_for_all_volumes set_for_volume',
  MixProperties: 'as_shared_data_model enabled enabled.setter repetitions repetitions.setter volume volume.setter',
  MultiDispenseProperties: 'as_shared_data_model conditioning_by_volume dispense_position dispense_position.setter disposal_by_volume retract',
  RetractAspirate: 'air_gap_by_volume as_shared_data_model end_position end_position.setter touch_tip',
  RetractDispense: 'air_gap_by_volume as_shared_data_model blowout end_position end_position.setter touch_tip',
  SingleDispenseProperties: 'as_shared_data_model dispense_position dispense_position.setter mix push_out_by_volume retract',
  Submerge: 'as_shared_data_model start_position start_position.setter',
  TipPosition: 'as_shared_data_model offset offset.setter position_reference position_reference.setter',
  TouchTipProperties: 'as_shared_data_model enabled enabled.setter mm_from_edge mm_from_edge.setter speed speed.setter z_offset z_offset.setter',
  TransferProperties: 'aspirate dispense multi_dispense',
  LiquidClass: 'create_from display_name get_for name update_for',
  Deck: '__getitem__ __iter__ __len__ calibration_positions get_slot_center get_slot_definition highest_z left_of position_for right_of slots',
  CSVParameter: 'contents file file_opened parse_as_csv',
  CSVContext: 'write_row',
  ParameterContext: 'add_bool add_csv_file add_float add_int add_str export_parameters_for_analysis export_parameters_for_protocol initialize_csv_files set_parameters',
  Parameters: 'get_all',
  GroupedSteps: 'end_group',
  TrashBin: 'area_name height location offset top',
  WasteChute: 'area_name height location offset top',
  AbsorbanceReaderContext: 'is_lid_on close_lid open_lid serial_number',
  FlexStackerContext: 'get_current_storable_labware_from_list get_max_storable_labware_from_list get_stored_labware serial_number',
  HeaterShakerContext: `current_temperature close_labware_latch current_speed deactivate_heater deactivate_shaker
    labware_latch_status open_labware_latch serial_number set_and_wait_for_shake_speed
    set_and_wait_for_temperature set_shake_speed set_target_temperature speed_status
    target_speed target_temperature temperature_status wait_for_temperature`,
  InstrumentContext: `active_channels channels current_tip_source_well drop_tip has_tip model
    mount move_to name pick_up_tip return_tip api_version configure_nozzle_layout type max_volume hw_pipette
    starting_tip starting_tip.setter tip_racks tip_racks.setter liquid_presence_detection liquid_presence_detection.setter
    trash_container trash_container.setter current_volume well_bottom_clearance aspirate dispense air_gap blow_out
    default_speed default_speed.setter reset_tipracks home delay prepare_to_aspirate detect_liquid_presence require_liquid_presence`,
  Labware: `__getitem__ api_version calibrated_offset child columns columns_by_index columns_by_name
    highest_z is_adapter is_tiprack load_empty load_labware load_labware_from_definition load_lid_stack load_liquid load_liquid_by_well load_name
    magdeck_engage_height name next_tip parameters parent quirks reset rows rows_by_index rows_by_name
    separate_calibration set_empty tip_length uri well wells wells_by_index wells_by_name`,
  ModuleContext: 'api_version type labware model parent load_adapter load_labware load_labware_by_name load_labware_from_definition load_adapter_from_definition',
  ProtocolContext: `api_version comment create_timer deck delay door_closed home is_simulating
    load_instrument load_labware load_module loaded_instruments loaded_labwares loaded_modules
    move_labware pause rail_lights_on resume robot set_rail_lights wait_for_tasks
    bundled_data capture_image cleanup clear_commands commands create_and_start_step_group create_csv define_liquid group_steps
    load_adapter load_labware_by_name load_adapter_from_definition load_labware_from_definition load_lid_stack load_trash_bin load_waste_chute location_cache location_cache.setter params`,
  RobotContext: 'build_axis_map move_axes_to move_axes_relative api_version close_gripper_jaw open_gripper_jaw',
  Task: 'created_at done finished_at started',
  TemperatureModuleContext: 'temperature await_temperature deactivate serial_number set_temperature start_set_temperature status target',
  ThermocyclerContext: `current_cycle_index total_cycle_count current_step_index total_step_count hold_time
    execute_profile start_execute_profile block_temperature lid_temperature block_target_temperature block_temperature_status close_lid deactivate
    deactivate_block deactivate_lid lid_position lid_target_temperature lid_temperature_status
    open_lid serial_number set_block_temperature set_lid_temperature start_set_block_temperature
    start_set_lid_temperature`,
  VacuumModuleContext: 'start_execute_profile start_set_vacuum_power start_set_vacuum_pressure stop_vacuum_pump manifold_dock min_gauge_pressure_mbar max_gauge_pressure_mbar close_vent open_vent serial_number',
  Well: `api_version bottom center current_liquid_volume depth diameter display_name from_center_cartesian
    has_tip has_tracked_liquid length load_liquid max_volume meniscus parent top well_name width`,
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
const removed = new Set(words(`InstrumentContext.speed Labware.previous_tip Labware.return_tips
  ProtocolContext.max_speeds ProtocolContext.fixed_trash Labware.set_calibration Labware.use_tips
  Well.geometry Labware.name.setter Labware.tip_length.setter Well.has_tip.setter
  ModuleContext.geometry ModuleContext.load_labware_object`))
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
  thermocycler/startRunExtendedProfile vacuumModule/startRunProfile vacuumModule/startSetVacuumPower
  vacuumModule/startSetVacuumPressure vacuumModule/stopVacuum
  thermocycler/openLid thermocycler/closeLid heaterShaker/openLabwareLatch
  heaterShaker/closeLabwareLatch absorbanceReader/openLid absorbanceReader/closeLid
  robot/moveAxesTo robot/moveAxesRelative robot/openGripperJaw robot/closeGripperJaw simulator/openDoor simulator/closeDoor
  temperatureModule/setTargetTemperature temperatureModule/deactivate temperatureModule/waitForTemperature
  heaterShaker/setTargetTemperature heaterShaker/waitForTemperature heaterShaker/deactivateHeater
  heaterShaker/setShakeSpeed heaterShaker/setAndWaitForShakeSpeed heaterShaker/deactivateShaker
  thermocycler/setTargetBlockTemperature thermocycler/setTargetLidTemperature
  thermocycler/waitForBlockTemperature thermocycler/waitForLidTemperature
  thermocycler/deactivateBlock thermocycler/deactivateLid vacuumModule/openVent vacuumModule/closeVent
  aspirate dispense blowout blowOutInPlace airGapInPlace prepareToAspirate
  moveLabware pickUpTip dropTip moveToWell waitForDuration createTimer waitForTasks
  comment setRailLights setStatusBar captureImage createCSV csvWriteRow home retractAxis identifyModule loadModule loadPipette loadLabware loadLid reloadLabware calibration/moveToMaintenancePosition waitForResume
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
  if (['aspirate','dispense','blowout'].includes(id)) return [status, 'hardware', 'composite']
  if (/^(pickUpTip|dropTip|flexStacker\/|calibration\/)/.test(id) || /\/(run|retrieve|store)/.test(id))
    return [status, 'hardware', 'composite']
  return [status, 'hardware', 'state']
}
