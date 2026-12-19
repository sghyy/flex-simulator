# 分析回放命令覆盖表

机器人软件 10.1.0 · [Command Schema 18](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/shared-data/command/schemas/18.json) · 112 种结构，113 个名称。pause 与 waitForResume 共用一个模型。名称链接到固定版本的结果类型。

表中列出正常记录可提供的主要表现。三维动作的中间路径和时长可能是估算值。终点示意只重建可见终点。元数据和标记不模拟内部过程。模块状态可能仅有文字，条件分支、手动交接和缺少模型时的具体结果以文件回放为准。

未支持、非 Flex 模块、未知名称或缺少必要信息时，回放在相应步骤停止，首步失败则无法导入。没有命令会发送到设备。

| 回放表现 | 名称数 |
|---|---:|
| 模块动作 | 11 |
| 模块状态或提示 | 26 |
| 三维动作 | 25 |
| 终点示意 | 5 |
| 仅事件，无轨迹 | 7 |
| 记录标记 | 13 |
| 实例状态 | 4 |
| 时间或暂停 | 5 |
| 未支持 | 5 |
| 灯光 | 3 |
| 硬件或部件登记 | 5 |
| 元数据 | 2 |
| 非 Flex 模块 | 2 |

| 命令 | 结果模型 | 回放表现 |
|---|---|---|
| [absorbanceReader/closeLid](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L496) | absorbance_reader.CloseLid | 模块动作 |
| [absorbanceReader/initialize](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L498) | absorbance_reader.Initialize | 模块状态或提示 |
| [absorbanceReader/openLid](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L497) | absorbance_reader.OpenLid | 模块动作 |
| [absorbanceReader/read](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L499) | absorbance_reader.ReadAbsorbance | 模块状态或提示 |
| [airGapInPlace](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L418) | AirGapInPlace | 三维动作 |
| [aspirate](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L419) | Aspirate | 三维动作 |
| [aspirateInPlace](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L420) | AspirateInPlace | 三维动作 |
| [aspirateWhileTracking](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L421) | AspirateWhileTracking | 终点示意 |
| [blowOutInPlace](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L428) | BlowOutInPlace | 三维动作 |
| [blowout](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L427) | BlowOut | 三维动作 |
| [calibration/calibrateGripper](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L511) | calibration.CalibrateGripper | 仅事件，无轨迹 |
| [calibration/calibrateModule](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L513) | calibration.CalibrateModule | 仅事件，无轨迹 |
| [calibration/calibratePipette](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L512) | calibration.CalibratePipette | 仅事件，无轨迹 |
| [calibration/moveToMaintenancePosition](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L514) | calibration.MoveToMaintenancePosition | 仅事件，无轨迹 |
| [captureImage](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L469) | CaptureImage | 记录标记 |
| [comment](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L422) | Comment | 记录标记 |
| [configureForVolume](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L429) | ConfigureForVolume | 记录标记 |
| [configureNozzleLayout](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L430) | ConfigureNozzleLayout | 实例状态 |
| [createCSV](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L470) | CreateCSV | 记录标记 |
| [createTimer](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L454) | CreateTimer | 时间或暂停 |
| [csvWriteRow](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L471) | CSVWriteRow | 记录标记 |
| [custom](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L423) | Custom | 未支持 |
| [dispense](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L424) | Dispense | 三维动作 |
| [dispenseInPlace](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L425) | DispenseInPlace | 三维动作 |
| [dispenseWhileTracking](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L426) | DispenseWhileTracking | 终点示意 |
| [dropTip](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L431) | DropTip | 三维动作 |
| [dropTipInPlace](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L432) | DropTipInPlace | 三维动作 |
| [flexStacker/empty](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L504) | flex_stacker.Empty | 模块状态或提示 |
| [flexStacker/fill](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L503) | flex_stacker.Fill | 模块状态或提示 |
| [flexStacker/retrieve](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L500) | flex_stacker.Retrieve | 模块动作 |
| [flexStacker/setStoredLabware](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L502) | flex_stacker.SetStoredLabware | 模块状态或提示 |
| [flexStacker/store](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L501) | flex_stacker.Store | 模块动作 |
| [getNextTip](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L462) | GetNextTip | 记录标记 |
| [getTipPresence](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L461) | GetTipPresence | 记录标记 |
| [heaterShaker/closeLabwareLatch](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L479) | heater_shaker.CloseLabwareLatch | 模块动作 |
| [heaterShaker/deactivateHeater](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L474) | heater_shaker.DeactivateHeater | 模块状态或提示 |
| [heaterShaker/deactivateShaker](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L477) | heater_shaker.DeactivateShaker | 模块动作 |
| [heaterShaker/openLabwareLatch](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L478) | heater_shaker.OpenLabwareLatch | 模块动作 |
| [heaterShaker/setAndWaitForShakeSpeed](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L475) | heater_shaker.SetAndWaitForShakeSpeed | 模块动作 |
| [heaterShaker/setShakeSpeed](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L476) | heater_shaker.SetShakeSpeed | 模块动作 |
| [heaterShaker/setTargetTemperature](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L473) | heater_shaker.SetTargetTemperature | 模块状态或提示 |
| [heaterShaker/waitForTemperature](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L472) | heater_shaker.WaitForTemperature | 模块状态或提示 |
| [home](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L433) | Home | 三维动作 |
| [identifyModule](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L440) | IdentifyModule | 灯光 |
| [liquidProbe](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L464) | LiquidProbe | 终点示意 |
| [loadLabware](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L435) | LoadLabware | 硬件或部件登记 |
| [loadLid](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L443) | LoadLid | 硬件或部件登记 |
| [loadLidStack](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L442) | LoadLidStack | 硬件或部件登记 |
| [loadLiquid](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L437) | LoadLiquid | 元数据 |
| [loadLiquidClass](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L438) | LoadLiquidClass | 元数据 |
| [loadModule](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L439) | LoadModule | 硬件或部件登记 |
| [loadPipette](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L441) | LoadPipette | 硬件或部件登记 |
| [magneticModule/disengage](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L480) | magnetic_module.Disengage | 非 Flex 模块 |
| [magneticModule/engage](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L481) | magnetic_module.Engage | 非 Flex 模块 |
| [moveLabware](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L444) | MoveLabware | 三维动作 |
| [moveRelative](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L445) | MoveRelative | 三维动作 |
| [moveToAddressableArea](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L448) | MoveToAddressableArea | 三维动作 |
| [moveToAddressableAreaForDropTip](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L449) | MoveToAddressableAreaForDropTip | 三维动作 |
| [moveToCoordinates](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L446) | MoveToCoordinates | 三维动作 |
| [moveToWell](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L447) | MoveToWell | 三维动作 |
| [pause](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L451) | WaitForResume | 时间或暂停 |
| [pickUpTip](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L455) | PickUpTip | 三维动作 |
| [prepareToAspirate](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L450) | PrepareToAspirate | 记录标记 |
| [pressureDispense](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L467) | PressureDispense | 记录标记 |
| [reloadLabware](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L436) | ReloadLabware | 实例状态 |
| [retractAxis](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L434) | RetractAxis | 三维动作 |
| [robot/closeGripperJaw](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L529) | robot.CloseGripperJaw | 三维动作 |
| [robot/moveAxesRelative](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L526) | robot.MoveAxesRelative | 三维动作 |
| [robot/moveAxesTo](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L527) | robot.MoveAxesTo | 三维动作 |
| [robot/moveTo](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L525) | robot.MoveTo | 三维动作 |
| [robot/openGripperJaw](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L528) | robot.OpenGripperJaw | 三维动作 |
| [savePosition](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L456) | SavePosition | 记录标记 |
| [sealPipetteToTip](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L466) | SealPipetteToTip | 未支持 |
| [setRailLights](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L457) | SetRailLights | 灯光 |
| [setStatusBar](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L459) | SetStatusBar | 灯光 |
| [setTipState](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L463) | SetTipState | 实例状态 |
| [temperatureModule/deactivate](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L484) | temperature_module.DeactivateTemperature | 模块状态或提示 |
| [temperatureModule/setTargetTemperature](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L482) | temperature_module.SetTargetTemperature | 模块状态或提示 |
| [temperatureModule/waitForTemperature](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L483) | temperature_module.WaitForTemperature | 模块状态或提示 |
| [thermocycler/closeLid](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L492) | thermocycler.CloseLid | 模块动作 |
| [thermocycler/deactivateBlock](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L489) | thermocycler.DeactivateBlock | 模块状态或提示 |
| [thermocycler/deactivateLid](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L490) | thermocycler.DeactivateLid | 模块状态或提示 |
| [thermocycler/openLid](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L491) | thermocycler.OpenLid | 模块动作 |
| [thermocycler/runExtendedProfile](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L495) | thermocycler.RunExtendedProfile | 模块状态或提示 |
| [thermocycler/runProfile](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L493) | thermocycler.RunProfile | 模块状态或提示 |
| [thermocycler/setTargetBlockTemperature](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L485) | thermocycler.SetTargetBlockTemperature | 模块状态或提示 |
| [thermocycler/setTargetLidTemperature](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L487) | thermocycler.SetTargetLidTemperature | 模块状态或提示 |
| [thermocycler/startRunExtendedProfile](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L494) | thermocycler.StartRunExtendedProfile | 模块状态或提示 |
| [thermocycler/waitForBlockTemperature](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L486) | thermocycler.WaitForBlockTemperature | 模块状态或提示 |
| [thermocycler/waitForLidTemperature](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L488) | thermocycler.WaitForLidTemperature | 模块状态或提示 |
| [touchTip](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L458) | TouchTip | 终点示意 |
| [tryLiquidProbe](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L465) | TryLiquidProbe | 终点示意 |
| [unsafe/blowOutInPlace](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L515) | unsafe.UnsafeBlowOutInPlace | 三维动作 |
| [unsafe/dropTipInPlace](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L516) | unsafe.UnsafeDropTipInPlace | 三维动作 |
| [unsafe/engageAxes](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L518) | unsafe.UnsafeEngageAxes | 记录标记 |
| [unsafe/flexStacker/closeLatch](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L522) | unsafe.UnsafeFlexStackerCloseLatch | 仅事件，无轨迹 |
| [unsafe/flexStacker/manualRetrieve](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L521) | unsafe.UnsafeFlexStackerManualRetrieve | 实例状态 |
| [unsafe/flexStacker/openLatch](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L523) | unsafe.UnsafeFlexStackerOpenLatch | 仅事件，无轨迹 |
| [unsafe/flexStacker/prepareShuttle](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L524) | unsafe.UnsafeFlexStackerPrepareShuttle | 仅事件，无轨迹 |
| [unsafe/placeLabware](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L520) | unsafe.UnsafePlaceLabware | 未支持 |
| [unsafe/ungripLabware](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L519) | unsafe.UnsafeUngripLabware | 未支持 |
| [unsafe/updatePositionEstimators](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L517) | unsafe.UpdatePositionEstimators | 记录标记 |
| [unsealPipetteFromTip](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L468) | UnsealPipetteFromTip | 未支持 |
| [vacuumModule/closeVent](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L509) | vacuum_module.CloseVent | 模块状态或提示 |
| [vacuumModule/openVent](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L508) | vacuum_module.OpenVent | 模块状态或提示 |
| [vacuumModule/startRunProfile](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L510) | vacuum_module.StartRunProfile | 模块状态或提示 |
| [vacuumModule/startSetVacuumPower](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L507) | vacuum_module.StartSetVacuumPower | 模块状态或提示 |
| [vacuumModule/startSetVacuumPressure](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L506) | vacuum_module.StartSetVacuumPressure | 模块状态或提示 |
| [vacuumModule/stopVacuum](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L505) | vacuum_module.StopVacuum | 模块状态或提示 |
| [verifyTipPresence](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L460) | VerifyTipPresence | 记录标记 |
| [waitForDuration](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L452) | WaitForDuration | 时间或暂停 |
| [waitForResume](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L451) | WaitForResume | 时间或暂停 |
| [waitForTasks](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py#L453) | WaitForTasks | 时间或暂停 |
