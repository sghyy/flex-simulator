# Flex 设备命令覆盖矩阵

机器人软件 10.1.0 · [Command Schema 18](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/shared-data/command/schemas/18.json) · 112 种请求结构 · 113 个名称。

运行范围仅限离线虚拟设备。命令可更新模拟状态、时间或三维画面，不连接真实硬件。可用入口仍有参数、配置和前置状态限制。样例命中只说明官方分析结果中出现过这个名称，无法证明所有参数、机械轨迹或视觉效果都已对齐。

## 怎样阅读

- [请求校验](../src/flex/commands/request.ts)依据[锁定的结构与约束](../data/compatibility/commands/constraints.json)检查输入。通过结构校验后仍需检查入口和执行条件。
- [命令入口](../src/flex/commands/translate.ts)按 `requestSupport` 分类。独立虚拟入口允许单独提交受支持的请求，需要会话的命令依赖上下文。内部、未接通、不适用及仅源码登记的名称均未开放独立执行。
- [能力登记](../src/flex/core/capabilities.ts)来自 `commandCapability`。部分支持表示另有代码可处理部分行为。判断能否从统一命令入口提交时，以入口列为准。

## Schema 内的入口分布

| 入口 | 名称数 | 请求结构数 |
| --- | --- | --- |
| 独立虚拟入口 | 37 | 37 |
| 需要会话 | 10 | 9 |
| 内部 | 10 | 10 |
| 未接通 | 54 | 54 |
| 不适用 | 2 | 2 |

## 官方离线分析样例

[固定样例](../tests/reference/analyses.json)按整组分析结果统计。正例 9 组，共 37 条记录，涉及 16 个命令名。未通过样例 2 组，共 3 条记录，涉及 2 个命令名。后者可能包含分析中止前已成功的命令，不能据此认定该命令执行失败。

| 样例 | 分析结果 | 命令记录数 |
| --- | --- | --- |
| `display` | `ok` | 5 |
| `lid` | `ok` | 4 |
| `timer` | `ok` | 4 |
| `pair` | `ok` | 6 |
| `pause` | `ok` | 3 |
| `rejected` | `not-ok` | 2 |
| `missing` | `parameter-value-required` | 1 |
| `csv` | `ok` | 5 |
| `wares` | `ok` | 5 |
| `covered` | `ok` | 3 |
| `stacker` | `ok` | 2 |

下表按原始命令名统计。单次出现仅显示样例名，多次出现附次数，破折号表示未出现。别名和规范名分开计数。`pause` → `waitForResume`。

## Schema 18 命令

请求结构列显示简名。完整标识和对应源码见[命令索引](../data/compatibility/commands/index.json)。

| 命令名 | 请求结构 | 入口 | 能力登记 | 正例出现 | 未通过样例出现 |
| --- | --- | --- | --- | --- | --- |
| `absorbanceReader/closeLid` | `CloseLidCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `absorbanceReader/initialize` | `InitializeCreate` | 未接通 | 未实现 | — | — |
| `absorbanceReader/openLid` | `OpenLidCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `absorbanceReader/read` | `ReadAbsorbanceCreate` | 未接通 | 未实现 | — | — |
| `airGapInPlace` | `AirGapInPlaceCreate` | 未接通 | 部分支持 | — | — |
| `aspirate` | `AspirateCreate` | 未接通 | 部分支持 | — | — |
| `aspirateInPlace` | `AspirateInPlaceCreate` | 未接通 | 未实现 | — | — |
| `aspirateWhileTracking` | `AspirateWhileTrackingCreate` | 未接通 | 未实现 | — | — |
| `blowOutInPlace` | `BlowOutInPlaceCreate` | 未接通 | 部分支持 | — | — |
| `blowout` | `BlowOutCreate` | 未接通 | 部分支持 | — | — |
| `calibration/calibrateGripper` | `CalibrateGripperCreate` | 未接通 | 未实现 | — | — |
| `calibration/calibrateModule` | `CalibrateModuleCreate` | 未接通 | 未实现 | — | — |
| `calibration/calibratePipette` | `CalibratePipetteCreate` | 未接通 | 未实现 | — | — |
| `calibration/moveToMaintenancePosition` | `MoveToMaintenancePositionCreate` | 未接通 | 部分支持 | — | — |
| `captureImage` | `CaptureImageCreate` | 需要会话 | 部分支持 | — | — |
| `comment` | `CommentCreate` | 独立虚拟入口 | 部分支持 | display、pause | rejected |
| `configureForVolume` | `ConfigureForVolumeCreate` | 未接通 | 未实现 | — | — |
| `configureNozzleLayout` | `ConfigureNozzleLayoutCreate` | 未接通 | 未实现 | — | — |
| `createCSV` | `CreateCSVCreate` | 需要会话 | 部分支持 | csv | — |
| `createTimer` | `CreateTimerCreate` | 独立虚拟入口 | 部分支持 | timer ×2 | — |
| `csvWriteRow` | `CSVWriteRowCreate` | 需要会话 | 部分支持 | csv ×3 | — |
| `custom` | `CustomCreate` | 未接通 | 未实现 | — | — |
| `dispense` | `DispenseCreate` | 未接通 | 部分支持 | — | — |
| `dispenseInPlace` | `DispenseInPlaceCreate` | 未接通 | 未实现 | — | — |
| `dispenseWhileTracking` | `DispenseWhileTrackingCreate` | 未接通 | 未实现 | — | — |
| `dropTip` | `DropTipCreate` | 未接通 | 部分支持 | — | — |
| `dropTipInPlace` | `DropTipInPlaceCreate` | 未接通 | 未实现 | — | — |
| `flexStacker/empty` | `EmptyCreate` | 未接通 | 未实现 | — | — |
| `flexStacker/fill` | `FillCreate` | 未接通 | 未实现 | — | — |
| `flexStacker/retrieve` | `RetrieveCreate` | 未接通 | 未实现 | — | — |
| `flexStacker/setStoredLabware` | `SetStoredLabwareCreate` | 未接通 | 未实现 | — | — |
| `flexStacker/store` | `StoreCreate` | 未接通 | 未实现 | — | — |
| `getNextTip` | `GetNextTipCreate` | 未接通 | 未实现 | — | — |
| `getTipPresence` | `GetTipPresenceCreate` | 未接通 | 未实现 | — | — |
| `heaterShaker/closeLabwareLatch` | `CloseLabwareLatchCreate` | 独立虚拟入口 | 部分支持 | pair ×2 | — |
| `heaterShaker/deactivateHeater` | `DeactivateHeaterCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `heaterShaker/deactivateShaker` | `DeactivateShakerCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `heaterShaker/openLabwareLatch` | `OpenLabwareLatchCreate` | 独立虚拟入口 | 部分支持 | pair | — |
| `heaterShaker/setAndWaitForShakeSpeed` | `SetAndWaitForShakeSpeedCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `heaterShaker/setShakeSpeed` | `SetShakeSpeedCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `heaterShaker/setTargetTemperature` | `SetTargetTemperatureCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `heaterShaker/waitForTemperature` | `WaitForTemperatureCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `home` | `HomeCreate` | 独立虚拟入口 | 部分支持 | display、lid、timer、pair、pause、csv、wares、covered、stacker | rejected、missing |
| `identifyModule` | `IdentifyModuleCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `liquidProbe` | `LiquidProbeCreate` | 未接通 | 未实现 | — | — |
| `loadLabware` | `LoadLabwareCreate` | 需要会话 | 部分支持 | wares ×4、covered | — |
| `loadLid` | `LoadLidCreate` | 需要会话 | 部分支持 | covered | — |
| `loadLidStack` | `LoadLidStackCreate` | 未接通 | 未实现 | — | — |
| `loadLiquid` | `LoadLiquidCreate` | 未接通 | 未实现 | — | — |
| `loadLiquidClass` | `LoadLiquidClassCreate` | 未接通 | 未实现 | — | — |
| `loadModule` | `LoadModuleCreate` | 需要会话 | 部分支持 | lid、pair ×2、stacker | — |
| `loadPipette` | `LoadPipetteCreate` | 需要会话 | 部分支持 | — | — |
| `magneticModule/disengage` | `DisengageCreate` | 不适用 | 不适用 | — | — |
| `magneticModule/engage` | `EngageCreate` | 不适用 | 不适用 | — | — |
| `moveLabware` | `MoveLabwareCreate` | 未接通 | 部分支持 | — | — |
| `moveRelative` | `MoveRelativeCreate` | 未接通 | 未实现 | — | — |
| `moveToAddressableArea` | `MoveToAddressableAreaCreate` | 未接通 | 未实现 | — | — |
| `moveToAddressableAreaForDropTip` | `MoveToAddressableAreaForDropTipCreate` | 未接通 | 未实现 | — | — |
| `moveToCoordinates` | `MoveToCoordinatesCreate` | 未接通 | 未实现 | — | — |
| `moveToWell` | `MoveToWellCreate` | 未接通 | 部分支持 | — | — |
| `pause` | `WaitForResumeCreate` | 需要会话 | 部分支持 | — | — |
| `pickUpTip` | `PickUpTipCreate` | 未接通 | 部分支持 | — | — |
| `prepareToAspirate` | `PrepareToAspirateCreate` | 未接通 | 部分支持 | — | — |
| `pressureDispense` | `PressureDispenseCreate` | 未接通 | 未实现 | — | — |
| `reloadLabware` | `ReloadLabwareCreate` | 需要会话 | 部分支持 | — | — |
| `retractAxis` | `RetractAxisCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `robot/closeGripperJaw` | `CloseGripperJawCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `robot/moveAxesRelative` | `MoveAxesRelativeCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `robot/moveAxesTo` | `MoveAxesToCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `robot/moveTo` | `MoveToCreate` | 未接通 | 未实现 | — | — |
| `robot/openGripperJaw` | `OpenGripperJawCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `savePosition` | `SavePositionCreate` | 未接通 | 未实现 | — | — |
| `sealPipetteToTip` | `SealPipetteToTipCreate` | 未接通 | 未实现 | — | — |
| `setRailLights` | `SetRailLightsCreate` | 独立虚拟入口 | 部分支持 | display ×2 | — |
| `setStatusBar` | `SetStatusBarCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `setTipState` | `SetTipStateCreate` | 未接通 | 未实现 | — | — |
| `temperatureModule/deactivate` | `DeactivateTemperatureCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `temperatureModule/setTargetTemperature` | `SetTargetTemperatureCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `temperatureModule/waitForTemperature` | `WaitForTemperatureCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `thermocycler/closeLid` | `CloseLidCreate` | 独立虚拟入口 | 部分支持 | lid | — |
| `thermocycler/deactivateBlock` | `DeactivateBlockCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `thermocycler/deactivateLid` | `DeactivateLidCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `thermocycler/openLid` | `OpenLidCreate` | 独立虚拟入口 | 部分支持 | lid | — |
| `thermocycler/runExtendedProfile` | `RunExtendedProfileCreate` | 未接通 | 未实现 | — | — |
| `thermocycler/runProfile` | `RunProfileCreate` | 未接通 | 未实现 | — | — |
| `thermocycler/setTargetBlockTemperature` | `SetTargetBlockTemperatureCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `thermocycler/setTargetLidTemperature` | `SetTargetLidTemperatureCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `thermocycler/startRunExtendedProfile` | `StartRunExtendedProfileCreate` | 未接通 | 部分支持 | — | — |
| `thermocycler/waitForBlockTemperature` | `WaitForBlockTemperatureCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `thermocycler/waitForLidTemperature` | `WaitForLidTemperatureCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `touchTip` | `TouchTipCreate` | 未接通 | 未实现 | — | — |
| `tryLiquidProbe` | `TryLiquidProbeCreate` | 未接通 | 未实现 | — | — |
| `unsafe/blowOutInPlace` | `UnsafeBlowOutInPlaceCreate` | 内部 | 内部 | — | — |
| `unsafe/dropTipInPlace` | `UnsafeDropTipInPlaceCreate` | 内部 | 内部 | — | — |
| `unsafe/engageAxes` | `UnsafeEngageAxesCreate` | 内部 | 内部 | — | — |
| `unsafe/flexStacker/closeLatch` | `UnsafeFlexStackerCloseLatchCreate` | 内部 | 内部 | — | — |
| `unsafe/flexStacker/manualRetrieve` | `UnsafeFlexStackerManualRetrieveCreate` | 内部 | 内部 | — | — |
| `unsafe/flexStacker/openLatch` | `UnsafeFlexStackerOpenLatchCreate` | 内部 | 内部 | — | — |
| `unsafe/flexStacker/prepareShuttle` | `UnsafeFlexStackerPrepareShuttleCreate` | 内部 | 内部 | — | — |
| `unsafe/placeLabware` | `UnsafePlaceLabwareCreate` | 内部 | 内部 | — | — |
| `unsafe/ungripLabware` | `UnsafeUngripLabwareCreate` | 内部 | 内部 | — | — |
| `unsafe/updatePositionEstimators` | `UpdatePositionEstimatorsCreate` | 内部 | 内部 | — | — |
| `unsealPipetteFromTip` | `UnsealPipetteFromTipCreate` | 未接通 | 未实现 | — | — |
| `vacuumModule/closeVent` | `CloseVentCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `vacuumModule/openVent` | `OpenVentCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `vacuumModule/startRunProfile` | `StartRunProfileCreate` | 未接通 | 部分支持 | — | — |
| `vacuumModule/startSetVacuumPower` | `StartSetVacuumPowerCreate` | 未接通 | 部分支持 | — | — |
| `vacuumModule/startSetVacuumPressure` | `StartSetVacuumPressureCreate` | 未接通 | 部分支持 | — | — |
| `vacuumModule/stopVacuum` | `StopVacuumCreate` | 独立虚拟入口 | 部分支持 | — | — |
| `verifyTipPresence` | `VerifyTipPresenceCreate` | 未接通 | 未实现 | — | — |
| `waitForDuration` | `WaitForDurationCreate` | 独立虚拟入口 | 部分支持 | display | — |
| `waitForResume` | `WaitForResumeCreate` | 需要会话 | 部分支持 | pause | — |
| `waitForTasks` | `WaitForTasksCreate` | 独立虚拟入口 | 部分支持 | timer | — |

## Schema 外的名称

以下名称单独登记，不计入官方请求结构和名称总数。

| 命令名 | 来源 | 入口 | 能力登记 | 正例出现 | 未通过样例出现 |
| --- | --- | --- | --- | --- | --- |
| `barcodePeripheral/scanBarcode` | 官方源码 | 仅源码登记 | 未实现 | — | — |
| `simulator/closeDoor` | 模拟器扩展 | 独立虚拟入口 | 部分支持 | — | — |
| `simulator/openDoor` | 模拟器扩展 | 独立虚拟入口 | 部分支持 | — | — |

## 复核

按[参考环境说明](../tools/upstream/reference/README.md)复核官方分析样例。在仓库根目录运行 `node --experimental-strip-types tools/upstream/command-coverage.mjs --check` 可检查本文与当前代码、样例是否一致。去掉 `--check` 可重新生成。
