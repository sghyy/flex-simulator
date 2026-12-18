# Flex TypeScript 成员速查

[阅读指南](api.md) · [开放接口](../src/flex/core/bindings.generated.ts) · [完整声明](../src/flex/core/interfaces.generated.ts) · [Dependencies](../src/flex/core/dependencies.ts) · [固定版本](../data/upstream.lock.json)

本页由 `npm run docs:api` 生成。对应机器人软件 10.1.0，包含 48 个对象和 408 个成员声明。字段与继承项不重复计数。点击英文标识可查阅对应的官方源码。

最低等级综合了 Flex 下限、类和成员的版本要求。部分支持仅表示模拟器开放了部分行为，具体参数及类型差异见[离线文档使用说明](api.md)。

类型审计仅比较已开放成员。开放接口通过 343/343 项，完整声明通过 280/343 项。前者要求参数引用本地对象，并递归检查已开放的返回成员。后者还检查完整的嵌套声明。表中“—”代表未审计。

- 运行与设备　[协议上下文](#protocolcontext)、[主机与运动轴](#robotcontext)、[移液器](#instrumentcontext)、[后台任务](#task)、[步骤分组](#groupedsteps)、[硬件管理器](#hardwaremanager)、[执行核心错误](#protocolenginecorerequirederror)

- 空间与耗材　[甲板](#deck)、[耗材](#labware)、[孔位](#well)、[校准位置](#calibrationposition)、[点目标](#pointtarget)、[孔目标](#welltarget)、[甲板外位置](#offdecktype)、[收集桶](#trashbin)、[废料槽](#wastechute)、[废弃位置偏移](#disposaloffset)、[废弃目标](#disposaltarget)

- 硬件模块　[模块基类](#modulecontext)、[吸光度读板仪](#absorbancereadercontext)、[堆栈模块](#flexstackercontext)、[加热振荡模块](#heatershakercontext)、[磁力块](#magneticblockcontext)、[磁力模块](#magneticmodulecontext)、[温控模块](#temperaturemodulecontext)、[热循环仪](#thermocyclercontext)、[真空模块](#vacuummodulecontext)

- 参数与文件　[参数定义](#parametercontext)、[运行参数](#parameters)、[CSV 输出](#csvcontext)、[CSV 参数](#csvparameter)

- 液体与配置　[液体标识](#liquid)、[液体类别](#liquidclass)、[分体积属性](#liquidhandlingpropertybyvolume)、[转移信息](#transferinfo)、[转移属性](#transferproperties)、[间隙](#clearances)、[吸取属性](#aspirateproperties)、[吹出属性](#blowoutproperties)、[延时属性](#delayproperties)、[混合属性](#mixproperties)、[多次分配属性](#multidispenseproperties)、[单次分配属性](#singledispenseproperties)、[吸取后退回](#retractaspirate)、[分配后退回](#retractdispense)、[浸入](#submerge)、[吸头位置](#tipposition)、[触壁属性](#touchtipproperties)

## ProtocolContext

[协议上下文](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L132)　上游基类 `CommandPublisher`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`api_version`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L228) | 协议接口版本 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`bundled_data`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L271) | 随附数据 · 属性<br>当前没有外部文件包，返回空的只读记录。 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`capture_image`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1874) | 采集图像 · 方法<br>截取应用三维视图，不访问摄像头。PNG 数据在当前上下文的 captured_images 中按文件名读取。无画布时报告 CameraUnavailable。 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`cleanup`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L296) | 清理协议上下文 · 方法<br>停止上下文的命令日志记录。不会停止正在执行的会话。 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`clear_commands`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L345) | 清空命令记录 · 方法<br>清空当前上下文的命令日志并恢复记录。会话历史单独保存。 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`commands`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L333) | 命令记录 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`comment`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1291) | 添加注释 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`create_and_start_step_group`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1948) | 开始步骤组 · 方法 | 2.29 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`create_csv`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1969) | 创建表格 · 方法<br>在当前上下文内创建虚拟文件。同一上下文内文件名不能重复。 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`create_timer`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1338) | 创建计时任务 · 方法 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`deck`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1373) | 甲板视图 · 属性<br>只显示已经绑定到当前上下文的对象。查看整机实际装配请读取 flex.deck。 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`define_liquid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1483) | 定义液体标识 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`define_liquid_class`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1562) | 定义液体类别 · 方法 | 2.24 | 未实现 | — | — |
| [`delay`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1306) | 延时 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`door_closed`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1616) | 前窗是否关闭 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`fixed_trash`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1420) | 固定废弃位置 · 属性 | 2.15 | 不适用 | — | — |
| [`get_liquid_class`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1536) | 查找液体类别 · 方法 | 2.24 | 未实现 | — | — |
| [`group_steps`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1928) | 步骤分组 · 方法<br>await 取得同步迭代器，进入循环体时开始分组，退出时结束。内层分组必须先结束。 | 2.29 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`home`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1351) | 归位 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`is_simulating`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L370) | 是否在模拟器中 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`load_adapter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L721) | 加载适配器 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_adapter_from_definition`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L652) | 按定义加载适配器 · 方法<br>校验并绑定现有装配。无法从任意定义生成新网格或新增盖层。 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_instrument`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1105) | 加载移液器 · 方法<br>绑定已装工具。两侧型号相同时需指定 mount，装配策略由运行准备阶段决定。 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_labware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L418) | 加载耗材 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_labware_by_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L637) | 按名称加载耗材 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_labware_from_definition`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L388) | 按定义加载耗材 · 方法<br>校验并绑定现有装配。无法从任意定义生成新网格或新增盖层。 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_lid_stack`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1621) | 加载盖子堆 · 方法<br>校验并绑定现有装配。无法从任意定义生成新网格或新增盖层。 | 2.23 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_module`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L942) | 加载模块 · 方法<br>绑定准备阶段已经安装的模块。具名调用返回 Promise，暂不支持 configuration。 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`load_trash_bin`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L677) | 加载收集桶 · 方法 | 2.16 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`load_waste_chute`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L706) | 加载废料槽 · 方法 | 2.16 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`loaded_instruments`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1230) | 已加载移液器 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`loaded_labwares`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L793) | 已加载耗材 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`loaded_modules`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1085) | 已加载模块 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`location_cache`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1356) | 位置缓存 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`location_cache.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1368) | 位置缓存 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`max_speeds`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L304) | 速度上限 · 属性 | 2.15 | 不适用 | — | — |
| [`move_labware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L821) | 移动耗材 · 方法<br>具名调用须显式指定 use_gripper 为 true。仅接受当前上下文绑定的对象，暂不支持人工转移及自定义拾放偏移。 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`move_lid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1763) | 移动盖子 · 方法 | 2.23 | 未实现 | — | — |
| [`params`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L284) | 运行参数 · 属性 | 2.18 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`pause`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1254) | 暂停 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`rail_lights_on`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1610) | 舱内照明开关状态 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`resume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1270) | 恢复运行 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`robot`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L250) | 机器人上下文 · 属性 | 2.22 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`set_rail_lights`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1473) | 切换舱内照明 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`wait_for_tasks`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1325) | 等待后台任务 · 方法 | 2.27 | 部分支持 | 类型可赋值 | 签名有差异 |

## RobotContext

[主机与运动轴](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L34)　上游基类 `publisher.CommandPublisher`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`api_version`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L65) | 协议接口版本 · 属性 | 2.22 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`axis_coordinates_for`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L209) | 轴坐标 · 方法 | 2.22 | 未实现 | — | — |
| [`build_axis_map`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L314) | 生成轴映射 · 方法 | 2.22 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`close_gripper_jaw`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L187) | 闭合夹爪 · 方法<br>仅模拟夹爪外观和设备状态，暂不接受自定义夹持力。 | 2.22 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`hardware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L69) | 硬件信息 · 属性 | 2.22 | 未实现 | — | — |
| [`move_axes_relative`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L157) | 轴相对移动 · 方法<br>仅开放滑台已抬起、且通过路径检查的 XY 平面移动。其他轴动作不在本接口的开放范围内。 | 2.22 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`move_axes_to`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L111) | 轴绝对移动 · 方法<br>仅开放滑台已抬起、且通过路径检查的 XY 平面移动。其他轴动作不在本接口的开放范围内。 | 2.22 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`move_to`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L76) | 移动到目标 · 方法 | 2.22 | 未实现 | — | — |
| [`open_gripper_jaw`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L201) | 张开夹爪 · 方法 | 2.22 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`plunger_coordinates_for_named_position`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L291) | 命名位置对应的柱塞坐标 · 方法 | 2.22 | 未实现 | — | — |
| [`plunger_coordinates_for_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L266) | 体积对应的柱塞坐标 · 方法 | 2.22 | 未实现 | — | — |

## InstrumentContext

[移液器](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L98)　上游基类 `publisher.CommandPublisher`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`active_channels`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3294) | 启用的通道数 · 属性 | 2.16 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`air_gap`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1302) | 空气间隔 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`api_version`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L148) | 协议接口版本 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`aspirate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L203) | 吸取 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`blow_out`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1056) | 吹出 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`channels`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3282) | 通道数 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`configure_for_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3370) | 容量配置 · 方法 | 2.15 | 未实现 | — | — |
| [`configure_nozzle_layout`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3467) | 喷嘴布局 · 方法 | 2.16 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`consolidate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1935) | 汇集 · 方法 | 2.15 | 未实现 | — | — |
| [`consolidate_with_liquid_class`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L2584) | 按液体类别汇集 · 方法 | 2.24 | 未实现 | — | — |
| [`current_tip_source_well`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3748) | 当前吸头来源孔 · 方法 | 2.25 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`current_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3243) | 当前体积 · 属性<br>基于虚拟标记和计数器，不提供传感器读数或液面效果。 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`default_speed`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L182) | 默认运动速度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`default_speed.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L194) | 默认运动速度 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`delay`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L2780) | 延时 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`detect_liquid_presence`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3614) | 液体检测 · 方法<br>基于虚拟标记和计数器，不提供传感器读数或液面效果。 | 2.20 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`dispense`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L409) | 分配 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`distribute`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1894) | 分发 · 方法 | 2.15 | 未实现 | — | — |
| [`distribute_with_liquid_class`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L2387) | 按液体类别分发 · 方法 | 2.24 | 未实现 | — | — |
| [`drop_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1697) | 退吸头 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`dynamic_mix`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L847) | 动态混合 · 方法 | 2.27 | 未实现 | — | — |
| [`flow_rate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3090) | 流量 · 属性 | 2.15 | 未实现 | — | — |
| [`get_minimum_liquid_sense_height`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L198) | 最低感应高度 · 方法 | 2.21 | 未实现 | — | — |
| [`has_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3251) | 是否有吸头 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`home`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1864) | 归位 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`home_plunger`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1883) | 柱塞归位 · 方法 | 2.15 | 未实现 | — | — |
| [`hw_pipette`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3270) | 移液器硬件信息 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`liquid_presence_detection`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3138) | 液体检测开关 · 属性<br>基于虚拟标记和计数器，不提供传感器读数或液面效果。 | 2.20 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`liquid_presence_detection.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3149) | 液体检测开关 · 写入<br>基于虚拟标记和计数器，不提供传感器读数或液面效果。 | 2.20 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`max_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3230) | 最大体积 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`measure_liquid_height`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3655) | 测量液面高度 · 方法 | 2.20 | 未实现 | — | — |
| [`min_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3220) | 最小体积 · 属性 | 2.15 | 未实现 | — | — |
| [`mix`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L671) | 混合 · 方法 | 2.15 | 未实现 | — | — |
| [`model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3212) | 型号 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`mount`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3054) | 安装侧 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`move_to`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L2803) | 移动到目标 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3197) | 名称 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`pick_up_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1459) | 取吸头 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`prepare_to_aspirate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3420) | 吸取准备 · 方法 | 2.16 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`require_liquid_presence`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3634) | 检查液体存在 · 方法<br>基于虚拟标记和计数器，不提供传感器读数或液面效果。 | 2.20 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`reset_tipracks`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L174) | 重置吸头架记录 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`resin_tip_dispense`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L2948) | 树脂吸头分配 · 方法 | 2.23 | 未实现 | — | — |
| [`resin_tip_seal`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L2884) | 树脂吸头密封 · 方法 | 2.23 | 未实现 | — | — |
| [`resin_tip_unseal`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L2919) | 树脂吸头解除密封 · 方法 | 2.23 | 未实现 | — | — |
| [`return_height`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3305) | 归还高度 · 属性 | 2.15 | 未实现 | — | — |
| [`return_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1430) | 归还吸头 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`speed`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3064) | 速度 · 属性 | 2.15 | 不适用 | — | — |
| [`starting_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L153) | 起始吸头 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`starting_tip.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L170) | 起始吸头 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`tip_racks`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3122) | 吸头架列表 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`tip_racks.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3133) | 吸头架列表 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`touch_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1178) | 触壁 · 方法 | 2.15 | 未实现 | — | — |
| [`transfer`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L1971) | 转移 · 方法 | 2.15 | 未实现 | — | — |
| [`transfer_with_liquid_class`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L2189) | 按液体类别转移 · 方法 | 2.24 | 未实现 | — | — |
| [`trash_container`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3156) | 废弃容器 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`trash_container.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3190) | 废弃容器 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`type`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3108) | 类型 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`well_bottom_clearance`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/instrument_context.py#L3319) | 孔底间隙 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## Task

[后台任务](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/tasks.py#L13)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`created_at`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/tasks.py#L26) | 创建时间 · 属性 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`done`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/tasks.py#L32) | 是否结束 · 属性 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`finished_at`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/tasks.py#L45) | 结束时间 · 属性 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`started`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/tasks.py#L38) | 是否已开始 · 属性 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |

## GroupedSteps

[步骤分组](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_command_annotations.py#L6)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`end_group`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_command_annotations.py#L21) | 结束步骤组 · 方法 | 2.29 | 部分支持 | 类型可赋值 | 类型可赋值 |

## HardwareManager

[硬件管理器](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/robot_context.py#L25)　上游基类 `NamedTuple`

- `readonly hardware: External<"SyncHardwareAPI">`

## ProtocolEngineCoreRequiredError

[执行核心错误](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/create_protocol_context.py#L40)　上游基类 `Exception`

## Deck

[甲板](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L53)　上游基类 `Mapping[DeckLocation, Optional[DeckItem]]`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`__getitem__`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L90) | 按键取值 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`__iter__`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L139) | 遍历 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`__len__`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L143) | 元素数量 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`calibration_positions`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L219) | 校准点列表 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`get_slot_center`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L198) | 甲板位中心 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`get_slot_definition`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L190) | 甲板位定义 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`highest_z`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L207) | 最高点 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`left_of`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L161) | 左邻位 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`position_for`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L177) | 甲板位位置 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`right_of`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L148) | 右邻位 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`slots`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L213) | 所有甲板位 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## Labware

[耗材](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L434)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`__getitem__`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L528) | 按键取值 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`api_version`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L524) | 协议接口版本 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`calibrated_offset`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L924) | 校准偏移 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`child`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L659) | 子对象 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`columns`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1079) | 按列分组 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`columns_by_index`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1137) | 列索引 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`columns_by_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1119) | 列名索引 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`highest_z`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1146) | 最高点 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`is_adapter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1171) | 是否为适配器 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`is_tiprack`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1162) | 是否为吸头架 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`load_empty`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1495) | 初始化为空 · 方法 | 2.22 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_labware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L665) | 加载耗材 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_labware_from_definition`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L752) | 按定义加载耗材 · 方法<br>校验并绑定现有装配。无法从任意定义生成新网格或新增盖层。 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_lid_stack`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L776) | 加载盖子堆 · 方法<br>校验并绑定现有装配。无法从任意定义生成新网格或新增盖层。 | 2.23 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_liquid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1395) | 登记液体 · 方法 | 2.22 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_liquid_by_well`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1447) | 按孔登记液体 · 方法 | 2.22 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L611) | 加载标识 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`magdeck_engage_height`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L632) | 磁力模块高度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L581) | 名称 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`name.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L593) | 名称 · 写入 | 2.15 | 不适用 | — | — |
| [`next_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1209) | 下一枚吸头 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`parameters`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L617) | 耗材参数 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`parent`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L543) | 父对象 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`previous_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1291) | 上一枚吸头 · 方法 | 2.15 | 不适用 | — | — |
| [`quirks`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L623) | 特殊属性 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`reset`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1363) | 重置耗材 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`return_tips`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1322) | 归还吸头组 · 方法 | 2.15 | 不适用 | — | — |
| [`rows`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1013) | 按行分组 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`rows_by_index`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1071) | 行索引 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`rows_by_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1052) | 行名索引 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`separate_calibration`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L491) | 独立校准 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_calibration`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L835) | 设置校准 · 方法 | 2.15 | 不适用 | — | — |
| [`set_empty`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1380) | 标记为空 · 方法 | 2.28 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_offset`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L851) | 设置偏移 · 方法 | 2.15 | 未实现 | — | — |
| [`tip_length`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1181) | 吸头长度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`tip_length.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1191) | 吸头长度 · 写入 | 2.15 | 不适用 | — | — |
| [`uri`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L533) | 耗材定义标识 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`use_tips`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1241) | 标记吸头使用 · 方法 | 2.15 | 不适用 | — | — |
| [`well`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L936) | 查找孔 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`wells`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L951) | 孔位列表 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`wells_by_index`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L1002) | 孔位索引 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`wells_by_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L988) | 孔名索引 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |

## Well

[孔位](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L101)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`api_version`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L126) | 协议接口版本 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`bottom`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L255) | 底部位置 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`center`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L269) | 中心位置 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`current_liquid_height`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L364) | 当前液面高度 · 方法 | 2.21 | 未实现 | — | — |
| [`current_liquid_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L369) | 当前液体体积 · 方法<br>基于虚拟标记和计数器，不提供传感器读数或液面效果。 | 2.21 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`depth`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L211) | 孔深 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`diameter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L184) | 直径 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`display_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L219) | 显示名称 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`estimate_liquid_height_after_pipetting`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L389) | 预计液面高度 · 方法 | 2.21 | 未实现 | — | — |
| [`from_center_cartesian`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L299) | 从中心算坐标 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`geometry`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L177) | 几何定义 · 属性 | 2.15 | 不适用 | — | — |
| [`has_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L137) | 是否有吸头 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`has_tip.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L160) | 是否有吸头 · 写入 | 2.15 | 不适用 | — | — |
| [`has_tracked_liquid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L374) | 是否跟踪液体 · 方法 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`height_from_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L384) | 根据体积查询高度 · 方法 | 2.24 | 未实现 | — | — |
| [`length`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L193) | 长度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`load_liquid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L344) | 登记液体 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`max_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L169) | 最大体积 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`meniscus`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L278) | 液面位置 · 方法 | 2.21 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`parent`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L131) | 父对象 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`top`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L241) | 顶部位置 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`volume_from_height`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L379) | 根据高度查询体积 · 方法 | 2.24 | 未实现 | — | — |
| [`well_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L230) | 孔名 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`width`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/labware.py#L202) | 宽度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## CalibrationPosition

[校准位置](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/deck.py#L27)

- `readonly displayName: string`
- `readonly id: string`
- `readonly position: readonly [number, number, number]`

## PointTarget

[点目标](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/validation.py#L677)　上游基类 `NamedTuple`

- `readonly in_place: boolean`
- `readonly location: External<"Location">`

## WellTarget

[孔目标](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/validation.py#L669)　上游基类 `NamedTuple`

- `readonly in_place: boolean`
- `readonly location: External<"Location"> | null`
- `readonly well: Well`

## OffDeckType

[甲板外位置](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_types.py#L9)　上游基类 `enum.Enum`

## TrashBin

[收集桶](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L78)　上游基类 `_DisposalLocation`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`area_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L141) | 区域名称 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`height`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L151) | 高度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`location`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L131) | 位置 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`offset`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L121) | 偏移量 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`top`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L103) | 顶部位置 · 方法 | 2.18 | 部分支持 | 类型可赋值 | 类型可赋值 |

## WasteChute

[废料槽](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L163)　上游基类 `_DisposalLocation`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`area_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L218) | 区域名称 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`height`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L235) | 高度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`location`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L208) | 位置 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`offset`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L198) | 偏移量 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`top`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L180) | 顶部位置 · 方法 | 2.18 | 部分支持 | 类型可赋值 | 类型可赋值 |

## DisposalOffset

[废弃位置偏移](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/disposal_locations.py#L24)

- `readonly x: number`
- `readonly y: number`
- `readonly z: number`

## DisposalTarget

[废弃目标](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/validation.py#L684)　上游基类 `NamedTuple`

- `readonly in_place: boolean`
- `readonly location: TrashBin | WasteChute`

## ModuleContext

[模块基类](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L62)　上游基类 `CommandPublisher`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`api_version`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L84) | 协议接口版本 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`geometry`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L418) | 几何定义 · 属性 | 2.15 | 不适用 | — | — |
| [`labware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L401) | 已装耗材 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_adapter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L340) | 加载适配器 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_adapter_from_definition`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L381) | 按定义加载适配器 · 方法<br>校验并绑定现有装配。无法从任意定义生成新网格或新增盖层。 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_labware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L135) | 加载耗材 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_labware_by_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L320) | 按名称加载耗材 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_labware_from_definition`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L296) | 按定义加载耗材 · 方法<br>校验并绑定现有装配。无法从任意定义生成新网格或新增盖层。 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`load_labware_object`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L103) | 加载耗材对象 · 方法 | 2.15 | 不适用 | — | — |
| [`model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L89) | 型号 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`parent`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L408) | 父对象 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`type`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L95) | 类型 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## AbsorbanceReaderContext

[吸光度读板仪](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1282)　上游基类 `ModuleContext`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`close_lid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1301) | 关盖 · 方法 | 2.21 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`initialize`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1320) | 初始化 · 方法 | 2.21 | 未实现 | — | — |
| [`is_lid_on`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1315) | 盖子是否在位 · 方法<br>作为方法调用 is_lid_on()。状态快照中的 state.is_lid_on 仍是布尔值。 | 2.21 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`open_lid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1310) | 开盖 · 方法 | 2.21 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`read`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1355) | 读取结果 · 方法 | 2.21 | 未实现 | — | — |
| [`serial_number`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1296) | 序列号 · 属性 | 2.21 | 部分支持 | 类型可赋值 | 类型可赋值 |

## FlexStackerContext

[堆栈模块](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1393)　上游基类 `ModuleContext`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`empty`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1826) | 清空堆栈 · 方法 | 2.25 | 未实现 | — | — |
| [`fill`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1793) | 填充堆栈 · 方法 | 2.25 | 未实现 | — | — |
| [`fill_items`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1809) | 按条目填充堆栈 · 方法 | 2.25 | 未实现 | — | — |
| [`get_current_storable_labware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1544) | 当前可存数量 · 方法 | 2.25 | 未实现 | — | — |
| [`get_current_storable_labware_from_list`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1499) | 列表当前可存数量 · 方法<br>只支持由相同类型的独立对象组成的列表。按可用高度核对容量，内部料仓未配置。 | 2.25 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`get_max_storable_labware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1528) | 最大可存数量 · 方法 | 2.25 | 未实现 | — | — |
| [`get_max_storable_labware_from_list`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1461) | 列表最大可存数量 · 方法<br>只支持由相同类型的独立对象组成的列表。按可用高度核对容量，内部料仓未配置。 | 2.25 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`get_stored_labware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1842) | 已存耗材 · 方法<br>仅反映内部料仓。当前存档未配置内部料仓，托盘上的对象不计入库存。 | 2.25 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`retrieve`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1412) | 取出耗材 · 方法 | 2.25 | 未实现 | — | — |
| [`serial_number`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1406) | 序列号 · 属性 | 2.25 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_stored_labware`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1622) | 设置已存耗材 · 方法 | 2.25 | 未实现 | — | — |
| [`set_stored_labware_items`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1563) | 设置已存条目 · 方法 | 2.25 | 未实现 | — | — |
| [`store`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1435) | 存入耗材 · 方法 | 2.25 | 未实现 | — | — |

## HeaterShakerContext

[加热振荡模块](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1031)　上游基类 `ModuleContext`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`close_labware_latch`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1241) | 关闭耗材锁扣 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`current_speed`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1068) | 当前转速 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`current_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1059) | 当前温度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`deactivate_heater`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1260) | 停用加热 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`deactivate_shaker`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1251) | 停用振荡 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`labware_latch_status`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1111) | 耗材锁扣状态 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`open_labware_latch`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1222) | 打开耗材锁扣 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`serial_number`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1044) | 序列号 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_and_wait_for_shake_speed`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1189) | 设置并等待振荡转速 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_and_wait_for_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1126) | 设置并等待温度 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_shake_speed`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1205) | 设置振荡转速 · 方法 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_target_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1144) | 设置目标温度 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`speed_status`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1096) | 转速状态 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`target_speed`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1074) | 目标转速 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`target_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1050) | 目标温度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`temperature_status`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1080) | 温控状态 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`wait_for_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1179) | 等待温度 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## MagneticBlockContext

[磁力块](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1269)　上游基类 `ModuleContext`

## MagneticModuleContext

[磁力模块](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L544)　上游基类 `ModuleContext`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`calibrate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L564) | 校准 · 方法 | 2.15 | 不适用 | — | — |
| [`disengage`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L644) | 解除吸附 · 方法 | 2.15 | 不适用 | — | — |
| [`engage`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L583) | 吸附 · 方法 | 2.15 | 不适用 | — | — |
| [`serial_number`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L558) | 序列号 · 属性 | 2.15 | 不适用 | — | — |
| [`status`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L650) | 状态 · 属性 | 2.15 | 不适用 | — | — |

## TemperatureModuleContext

[温控模块](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L442)　上游基类 `ModuleContext`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`await_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L497) | 等待温控完成 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`deactivate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L508) | 停用模块 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`serial_number`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L456) | 序列号 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L462) | 设置温度 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`start_set_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L475) | 启动温控 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`status`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L532) | 状态 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`target`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L523) | 目标温度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L514) | 温度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## ThermocyclerContext

[热循环仪](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L655)　上游基类 `ModuleContext`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`block_target_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L961) | 模块目标温度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`block_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L955) | 模块温度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`block_temperature_status`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L925) | 模块温控状态 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`close_lid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L680) | 关盖 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`current_cycle_index`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L997) | 当前循环索引 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`current_step_index`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1009) | 当前步骤索引 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`deactivate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L906) | 停用模块 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`deactivate_block`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L900) | 停用模块温控 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`deactivate_lid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L894) | 停用盖温控 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`execute_profile`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L825) | 执行程序段 · 方法<br>仅更新虚拟时间、目标和显示状态。暂不支持自定义变温速度及热负载参数。 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`hold_time`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L985) | 保持时长 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`lid_position`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L912) | 盖子位置 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`lid_target_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L973) | 盖子目标温度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`lid_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L967) | 盖子温度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`lid_temperature_status`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L939) | 盖子温控状态 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`open_lid`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L674) | 开盖 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`ramp_rate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L979) | 变温速率 · 属性 | 2.15 | 未实现 | — | — |
| [`serial_number`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L668) | 序列号 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_block_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L686) | 设置模块温度 · 方法<br>仅更新虚拟时间、目标和显示状态。暂不支持自定义变温速度及热负载参数。 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_lid_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L792) | 设置盖子温度 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`start_execute_profile`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L859) | 启动后台程序段 · 方法<br>仅更新虚拟时间、目标和显示状态。暂不支持自定义变温速度及热负载参数。 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`start_set_block_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L747) | 启动模块温控 · 方法<br>仅更新虚拟时间、目标和显示状态。暂不支持自定义变温速度及热负载参数。 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`start_set_lid_temperature`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L808) | 启动盖子温控 · 方法 | 2.27 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`total_cycle_count`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L991) | 总循环数 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`total_step_count`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1003) | 总步骤数 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## VacuumModuleContext

[真空模块](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1857)　上游基类 `ModuleContext`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`close_vent`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L2152) | 关闭通气阀 · 方法 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`load_adapter_to_dock`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1918) | 加载到停靠位 · 方法 | 2.31 | 未实现 | — | — |
| [`manifold_dock`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1902) | 歧管停靠位 · 属性 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`max_gauge_pressure_mbar`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1884) | 表压上限 · 属性 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`min_gauge_pressure_mbar`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1893) | 表压下限 · 属性 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`move_to_dock`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1961) | 移至停靠位 · 方法 | 2.31 | 未实现 | — | — |
| [`open_vent`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L2140) | 打开通气阀 · 方法 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`serial_number`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1878) | 序列号 · 属性 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`start_execute_profile`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L2086) | 启动后台程序段 · 方法 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`start_set_vacuum_power`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L2038) | 启动真空功率控制 · 方法 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`start_set_vacuum_pressure`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L1999) | 启动真空压力控制 · 方法 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`stop_vacuum_pump`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L2077) | 停止真空泵 · 方法 | 2.31 | 部分支持 | 类型可赋值 | 类型可赋值 |

## ParameterContext

[参数定义](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L36)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`add_bool`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L118) | 增加布尔参数 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`add_csv_file`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L175) | 增加文件参数 · 方法 | 2.20 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`add_float`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L81) | 增加小数参数 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`add_int`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L44) | 增加整数参数 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`add_str`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L146) | 增加文本参数 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`export_parameters_for_analysis`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L273) | 导出分析用参数 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`export_parameters_for_protocol`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L285) | 导出协议用参数 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`initialize_csv_files`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L231) | 初始化表格文件 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_parameters`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameter_context.py#L204) | 设置参数 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## Parameters

[运行参数](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameters.py#L7)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`get_all`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_parameters.py#L30) | 所有参数 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## CSVContext

[CSV 输出](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/csv_context.py#L9)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`write_row`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/csv_context.py#L17) | 写入行 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## CSVParameter

[CSV 参数](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocols/parameters/csv_parameter_interface.py#L10)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`contents`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocols/parameters/csv_parameter_interface.py#L39) | 文件内容 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`file`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocols/parameters/csv_parameter_interface.py#L17) | 文件 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`file_opened`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocols/parameters/csv_parameter_interface.py#L34) | 文件是否打开 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`parse_as_csv`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocols/parameters/csv_parameter_interface.py#L47) | 解析表格 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## Liquid

[液体标识](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid.py#L23)

- `readonly description: string | null`
- `readonly display_color: string | null`
- `readonly name: string`

## LiquidClass

[液体类别](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid.py#L41)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`create`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid.py#L49) | 创建类别 · 方法 | 2.15 | 未实现 | — | — |
| [`create_from`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid.py#L66) | 派生类别 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`display_name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid.py#L84) | 显示名称 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`get_for`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid.py#L107) | 查询匹配属性 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |
| [`name`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid.py#L80) | 名称 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`update_for`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid.py#L87) | 更新匹配属性 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 签名有差异 |

## LiquidHandlingPropertyByVolume

[分体积属性](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L70)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_dict`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L82) | 转为字典 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`as_list_of_tuples`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L86) | 转为元组列表 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`clear_values`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L132) | 清空记录 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`delete_for_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L124) | 移除指定体积条目 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`get_for_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L90) | 查询指定体积 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`reset_values`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L136) | 恢复默认值 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_for_all_volumes`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L113) | 设置全部体积 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`set_for_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L118) | 设置指定体积 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## TransferInfo

[转移信息](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_transfer_liquid_validation.py#L19)

- `readonly dest: ReadonlyArray<Well> | TrashBin | WasteChute`
- `readonly source: ReadonlyArray<Well>`
- `readonly tip_policy: External<"TransferTipPolicyV2">`
- `readonly tip_racks: ReadonlyArray<Labware>`
- `readonly tips: ReadonlyArray<Well> | null`
- `readonly trash_location: External<"Location"> | TrashBin | WasteChute`

## TransferProperties

[转移属性](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L682)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`aspirate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L688) | 吸取 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`dispense`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L693) | 分配 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`multi_dispense`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L698) | 多次分配 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## Clearances

[间隙](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/config.py#L4)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`aspirate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/config.py#L10) | 吸取 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`aspirate.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/config.py#L14) | 吸取 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`dispense`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/config.py#L18) | 分配 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`dispense.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/config.py#L22) | 分配 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## AspirateProperties

[吸取属性](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L557)　上游基类 `_BaseLiquidHandlingProperties`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L588) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`aspirate_position`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L564) | 吸取位置 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`aspirate_position.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L568) | 吸取位置 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`mix`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L585) | 混合 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`pre_wet`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L572) | 预处理 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`pre_wet.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L576) | 预处理 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`retract`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L581) | 退回属性 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## BlowoutProperties

[吹出属性](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L354)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L416) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`blowout_position`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L391) | 吹出位置 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`blowout_position.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L395) | 吹出位置 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`enabled`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L361) | 是否启用 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`enabled.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L365) | 是否启用 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`flow_rate`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L382) | 流量 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`flow_rate.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L386) | 流量 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`location`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L374) | 位置 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`location.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L378) | 位置 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## DelayProperties

[延时属性](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L197)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L221) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`duration`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L213) | 持续时间 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`duration.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L217) | 持续时间 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`enabled`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L202) | 是否启用 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`enabled.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L206) | 是否启用 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## MixProperties

[混合属性](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L302)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L346) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`enabled`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L308) | 是否启用 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`enabled.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L312) | 是否启用 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`repetitions`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L319) | 重复次数 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`repetitions.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L323) | 重复次数 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L328) | 体积 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`volume.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L332) | 体积 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## MultiDispenseProperties

[多次分配属性](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L642)　上游基类 `_BaseLiquidHandlingProperties`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L668) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`conditioning_by_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L661) | 各体积的预处理属性 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`dispense_position`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L649) | 分配位置 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`dispense_position.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L653) | 分配位置 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`disposal_by_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L665) | 各体积的废弃属性 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`retract`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L657) | 退回属性 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## SingleDispenseProperties

[单次分配属性](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L602)　上游基类 `_BaseLiquidHandlingProperties`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L628) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`dispense_position`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L609) | 分配位置 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`dispense_position.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L613) | 分配位置 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`mix`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L625) | 混合 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`push_out_by_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L617) | 各体积的推出属性 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`retract`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L621) | 退回属性 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## RetractAspirate

[吸取后退回](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L463)　上游基类 `_SubmergeRetractCommon`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`air_gap_by_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L477) | 各体积的空气间隔 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L484) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`end_position`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L469) | 终点 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`end_position.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L473) | 终点 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`touch_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L481) | 触壁 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## RetractDispense

[分配后退回](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L495)　上游基类 `_SubmergeRetractCommon`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`air_gap_by_volume`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L510) | 各体积的空气间隔 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L521) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`blowout`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L518) | 吹出属性 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`end_position`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L502) | 终点 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`end_position.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L506) | 终点 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`touch_tip`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L514) | 触壁 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## Submerge

[浸入](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L443)　上游基类 `_SubmergeRetractCommon`

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L454) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`start_position`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L447) | 起点 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`start_position.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L451) | 起点 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## TipPosition

[吸头位置](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L156)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L189) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`offset`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L173) | 偏移量 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`offset.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L177) | 偏移量 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`position_reference`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L161) | 位置参考系 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`position_reference.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L165) | 位置参考系 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## TouchTipProperties

[触壁属性](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L231)

| 声明 | 含义 | 最低等级 | 模拟器 | 开放接口 | 完整声明 |
| --- | --- | --- | --- | --- | --- |
| [`as_shared_data_model`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L294) | 转为共享数据模型 · 方法 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`enabled`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L238) | 是否启用 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`enabled.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L242) | 是否启用 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`mm_from_edge`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L262) | 相对边缘距离 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`mm_from_edge.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L266) | 相对边缘距离 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`speed`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L271) | 速度 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`speed.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L275) | 速度 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`z_offset`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L253) | 垂直偏移 · 属性 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |
| [`z_offset.setter`](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/_liquid_properties.py#L257) | 垂直偏移 · 写入 | 2.15 | 部分支持 | 类型可赋值 | 类型可赋值 |

## 签名差异定位

以下按两套声明中的参数与返回对象列出排查线索。具体可赋值性由 TypeScript 检查。

- [`ProtocolContext.load_adapter`](#protocolcontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ProtocolContext.load_adapter_from_definition`](#protocolcontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ProtocolContext.load_instrument`](#protocolcontext)　开放接口要求本地 Labware 实例，完整声明接受对应的上游对象类型。完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`ProtocolContext.load_labware`](#protocolcontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ProtocolContext.load_labware_by_name`](#protocolcontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ProtocolContext.load_labware_from_definition`](#protocolcontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ProtocolContext.load_lid_stack`](#protocolcontext)　开放接口要求本地 Labware 实例，完整声明接受对应的上游对象类型。完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ProtocolContext.loaded_instruments`](#protocolcontext)　完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`ProtocolContext.loaded_labwares`](#protocolcontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ProtocolContext.move_labware`](#protocolcontext)　开放接口要求本地 Labware、WasteChute、TrashBin 实例，完整声明接受对应的上游对象类型。

- [`ProtocolContext.robot`](#protocolcontext)　完整声明递归检查 RobotContext 的全部成员，其中 axis_coordinates_for 尚未开放。

- [`ProtocolContext.wait_for_tasks`](#protocolcontext)　开放接口要求本地 Task 实例，完整声明接受对应的上游对象类型。

- [`InstrumentContext.air_gap`](#instrumentcontext)　完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`InstrumentContext.aspirate`](#instrumentcontext)　开放接口要求本地 Well 实例，完整声明接受对应的上游对象类型。完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`InstrumentContext.blow_out`](#instrumentcontext)　开放接口要求本地 Well、TrashBin、WasteChute 实例，完整声明接受对应的上游对象类型。完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`InstrumentContext.configure_nozzle_layout`](#instrumentcontext)　开放接口要求本地 Labware 实例，完整声明接受对应的上游对象类型。

- [`InstrumentContext.current_tip_source_well`](#instrumentcontext)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`InstrumentContext.detect_liquid_presence`](#instrumentcontext)　开放接口要求本地 Well 实例，完整声明接受对应的上游对象类型。

- [`InstrumentContext.dispense`](#instrumentcontext)　开放接口要求本地 Well、TrashBin、WasteChute 实例，完整声明接受对应的上游对象类型。完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`InstrumentContext.drop_tip`](#instrumentcontext)　开放接口要求本地 Well、TrashBin、WasteChute 实例，完整声明接受对应的上游对象类型。完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`InstrumentContext.home`](#instrumentcontext)　完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`InstrumentContext.move_to`](#instrumentcontext)　开放接口要求本地 TrashBin、WasteChute 实例，完整声明接受对应的上游对象类型。完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`InstrumentContext.pick_up_tip`](#instrumentcontext)　开放接口要求本地 Well、Labware 实例，完整声明接受对应的上游对象类型。完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`InstrumentContext.require_liquid_presence`](#instrumentcontext)　开放接口要求本地 Well 实例，完整声明接受对应的上游对象类型。

- [`InstrumentContext.return_tip`](#instrumentcontext)　完整声明递归检查 InstrumentContext 的全部成员，其中 configure_for_volume 尚未开放。

- [`InstrumentContext.starting_tip`](#instrumentcontext)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`InstrumentContext.starting_tip.setter`](#instrumentcontext)　开放接口要求本地 Well 实例，完整声明接受对应的上游对象类型。

- [`InstrumentContext.tip_racks`](#instrumentcontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`InstrumentContext.tip_racks.setter`](#instrumentcontext)　开放接口要求本地 Labware 实例，完整声明接受对应的上游对象类型。

- [`InstrumentContext.trash_container`](#instrumentcontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。完整声明递归检查 TrashBin 的全部成员，包括其引用的对象类型。完整声明递归检查 WasteChute 的全部成员，包括其引用的对象类型。

- [`InstrumentContext.trash_container.setter`](#instrumentcontext)　开放接口要求本地 Labware、TrashBin、WasteChute 实例，完整声明接受对应的上游对象类型。

- [`Labware.__getitem__`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.child`](#labware)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`Labware.columns`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.columns_by_index`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.columns_by_name`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.load_empty`](#labware)　开放接口要求本地 Well 实例，完整声明接受对应的上游对象类型。

- [`Labware.load_labware`](#labware)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`Labware.load_labware_from_definition`](#labware)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`Labware.load_lid_stack`](#labware)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`Labware.load_liquid`](#labware)　开放接口要求本地 Well、Liquid 实例，完整声明接受对应的上游对象类型。

- [`Labware.load_liquid_by_well`](#labware)　开放接口要求本地 Well、Liquid 实例，完整声明接受对应的上游对象类型。

- [`Labware.next_tip`](#labware)　开放接口要求本地 Well 实例，完整声明接受对应的上游对象类型。完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.rows`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.rows_by_index`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.rows_by_name`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.well`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.wells`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.wells_by_index`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Labware.wells_by_name`](#labware)　完整声明递归检查 Well 的全部成员，其中 current_liquid_height 尚未开放。

- [`Well.parent`](#well)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ModuleContext.labware`](#modulecontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ModuleContext.load_adapter`](#modulecontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ModuleContext.load_adapter_from_definition`](#modulecontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ModuleContext.load_labware`](#modulecontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ModuleContext.load_labware_by_name`](#modulecontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`ModuleContext.load_labware_from_definition`](#modulecontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`FlexStackerContext.get_current_storable_labware_from_list`](#flexstackercontext)　开放接口要求本地 Labware 实例，完整声明接受对应的上游对象类型。完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`FlexStackerContext.get_max_storable_labware_from_list`](#flexstackercontext)　开放接口要求本地 Labware 实例，完整声明接受对应的上游对象类型。完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`FlexStackerContext.get_stored_labware`](#flexstackercontext)　完整声明递归检查 Labware 的全部成员，其中 name.setter 尚未开放。

- [`LiquidClass.create_from`](#liquidclass)　开放接口要求本地 TransferProperties 实例，完整声明接受对应的上游对象类型。完整声明递归检查 LiquidClass 的全部成员，其中 create 尚未开放。

- [`LiquidClass.get_for`](#liquidclass)　开放接口要求本地 InstrumentContext、Labware 实例，完整声明接受对应的上游对象类型。完整声明递归检查 TransferProperties 的全部成员，包括其引用的对象类型。

- [`LiquidClass.update_for`](#liquidclass)　开放接口要求本地 InstrumentContext、Labware、TransferProperties 实例，完整声明接受对应的上游对象类型。
