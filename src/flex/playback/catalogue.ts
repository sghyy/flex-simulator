/** Display contracts only. Keys are the original analysis discriminators.
 * The pinned upstream snapshot and this table are compared in audit:coverage.
 * A missing entry must never be treated as a successful no-op. */
const routes = {
  setup: ['loadPipette','loadModule','loadLabware','loadLid','loadLidStack'],
  metadata: ['loadLiquid','loadLiquidClass'],
  scene: ['configureNozzleLayout','setTipState','reloadLabware','unsafe/flexStacker/manualRetrieve'],
  motion: [
    'home','retractAxis','moveRelative','moveToWell','moveToCoordinates','moveToAddressableArea',
    'moveToAddressableAreaForDropTip','aspirate','dispense','blowout','robot/moveTo','robot/moveAxesTo',
    'robot/moveAxesRelative','robot/openGripperJaw','robot/closeGripperJaw','pickUpTip','dropTip',
    'dropTipInPlace','unsafe/dropTipInPlace','moveLabware','aspirateInPlace','dispenseInPlace',
    'blowOutInPlace','airGapInPlace','unsafe/blowOutInPlace','touchTip',
    'liquidProbe','tryLiquidProbe','aspirateWhileTracking','dispenseWhileTracking',
  ],
  endpoint: [],
  module: [
    'thermocycler/openLid','thermocycler/closeLid','absorbanceReader/openLid','absorbanceReader/closeLid',
    'heaterShaker/openLabwareLatch','heaterShaker/closeLabwareLatch','heaterShaker/setShakeSpeed',
    'heaterShaker/setAndWaitForShakeSpeed','heaterShaker/deactivateShaker','flexStacker/store','flexStacker/retrieve',
  ],
  light: ['identifyModule','setRailLights','setStatusBar'],
  moduleState: [
    'temperatureModule/setTargetTemperature','temperatureModule/deactivate','temperatureModule/waitForTemperature',
    'heaterShaker/setTargetTemperature','heaterShaker/deactivateHeater','heaterShaker/waitForTemperature',
    'thermocycler/setTargetBlockTemperature','thermocycler/setTargetLidTemperature','thermocycler/deactivateBlock',
    'thermocycler/deactivateLid','thermocycler/waitForBlockTemperature','thermocycler/waitForLidTemperature',
    'thermocycler/runProfile','thermocycler/runExtendedProfile','thermocycler/startRunExtendedProfile',
    'absorbanceReader/initialize','absorbanceReader/read','flexStacker/setStoredLabware','flexStacker/fill',
    'flexStacker/empty','vacuumModule/openVent','vacuumModule/closeVent','vacuumModule/startRunProfile',
    'vacuumModule/startSetVacuumPower','vacuumModule/startSetVacuumPressure','vacuumModule/stopVacuum',
  ],
  annotation: [
    'comment','savePosition','configureForVolume','captureImage','getNextTip','getTipPresence','verifyTipPresence',
    'prepareToAspirate','createCSV','csvWriteRow','pressureDispense','unsafe/engageAxes','unsafe/updatePositionEstimators',
  ],
  clock: ['waitForDuration','createTimer','waitForTasks','pause','waitForResume'],
  marker: [
    'calibration/calibrateGripper','calibration/calibrateModule','calibration/calibratePipette',
    'calibration/moveToMaintenancePosition','unsafe/flexStacker/closeLatch',
    'unsafe/flexStacker/openLatch','unsafe/flexStacker/prepareShuttle',
  ],
  otherRobot: ['magneticModule/engage','magneticModule/disengage'],
  unsupported: [
    'custom','sealPipetteToTip','unsealPipetteFromTip',
    'unsafe/placeLabware','unsafe/ungripLabware',
  ],
} as const

export type Route = keyof typeof routes
export const displayModes = {
  setup: ['硬件或部件登记','Setup'],
  metadata: ['元数据','Metadata'],
  scene: ['实例状态','Scene state'],
  motion: ['三维动作','3D motion'],
  endpoint: ['终点示意','Endpoint only'],
  module: ['模块动作','Module motion'],
  light: ['灯光','Lights'],
  moduleState: ['模块状态或提示','Module state or label'],
  annotation: ['记录标记','Record only'],
  clock: ['时间或暂停','Timing or pause'],
  marker: ['仅事件，无轨迹','Event only, no path'],
  otherRobot: ['非 Flex 模块','Non-Flex module'],
  unsupported: ['未支持','Unsupported'],
} as const satisfies Record<Route,readonly [string,string]>

const table = new Map<string, Route>()
for (const mode of Object.keys(routes) as Route[]) {
  for (const key of routes[mode]) {
    if (table.has(key)) throw Error('Duplicate replay key '+key)
    table.set(key,mode)
  }
}
export const catalogue: ReadonlyMap<string,Route> = table
export const routeOf = (type:string) => catalogue.get(type)
