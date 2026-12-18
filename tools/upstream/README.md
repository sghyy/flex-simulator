# Flex 数据同步与虚拟设备

0.10.0 采用[机器人软件 10.1.0](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5)作为参照。机器人软件、[Protocol API 等级](https://docs.opentrons.com/python-api/versioning/)、命令 Schema、数据契约和硬件修订分别管理。上游索引涉及 API 2.15–2.31，TypeScript 运行时按 2.31 实现部分虚拟设备行为。参见[运行核心、上游对应关系和覆盖审计](runtime.md)。

## 选择运行前的硬件准备策略

[硬件目标转换](../../src/flex/api/hardwareTarget.ts)把型号、位置、可选的 USB 约束和核对范围转换为 `RunRequirements`。[运行前检查](../../src/flex/runtime/runSetup.ts)生成差异及候选装配。`load_module`、`load_instrument` 和 `load_labware` 只绑定已经存在的对象。准备策略由调用方选择。

| 选项 | 含义 |
| --- | --- |
| `scope: 'exact'`（默认） | 核对整套硬件，额外硬件计入差异。`simulate` 下显式空清单表示移除所有硬件。 |
| `scope: 'dependencies'` | 核对本次要求的位置，保留其他无冲突的硬件，兼容时保留组合夹板的另一侧。空清单不改变装配。 |
| `analysis` | 可省略或传入 `'completed'`。传入 `'pending'` 或 `'failed'` 时阻止准备，分别返回 `AnalysisPending` 或 `AnalysisFailed` 错误。分析状态由调用方提供。 |
| `verify`（默认） | 保持装配不变。有差异时返回 `ready: false` 和 `changes`，修正后重新准备。 |
| `simulate` | 根据核对范围应用差异。无画布时直接提交，三维应用使用已有的模型加载和撤销事务。 |

以下示例在仓库根目录使用 Node.js 22.16+ 的 `node --experimental-strip-types --input-type=module` 读取标准输入。示例仅在内存中核对虚拟硬件和切换照明。

```js
import { Flex } from './src/flex/api/flex.ts'
import { hardwareTarget } from './src/flex/api/hardwareTarget.ts'
import { planHardware } from './src/flex/runtime/runSetup.ts'

const flex = new Flex()
const target = hardwareTarget({ left: 'flex_1channel_50' }, undefined, 'dependencies')
const preview = planHardware(flex.assembly, target)
const check = await flex.prepareRun(target)
console.log(check.ready, check.changes.map(d => d.kind)) // false [ 'missing' ]

// 本例从空装配开始。界面应在用户同意替换后才提交预览中的装配快照。
const result = await flex.prepareRun(target, 'simulate', preview.initial)
if (result.ready) {
  const { session } = result
  console.log(session.status) // ready
  await session.run(async context => {
    const instrument = await context.load_instrument({ instrument_name: 'flex_1channel_50', mount: 'left' })
    console.log(instrument.id === flex.pipettes.left.id) // true
    const initial = context.rail_lights_on
    await context.set_rail_lights({ on: !initial })
    await context.set_rail_lights({ on: initial })
  })
  console.log(session.status, session.history.length) // completed 2
}
```

- `planHardware(...).ready` 表示硬件匹配。调用 `prepareRun(...)` 并得到 `ready: true` 后才持有待启动的会话。`changes` 描述准备前的差异，`changed` 说明是否实际变更了装配。设备忙、无效布局、过期预览和装载失败都会拒绝请求。
- 直接调用 `simulate` 会应用变更。界面应先展示 `preview.changes` 中的 `missing`、`extra`、`different`、`usb` 和 `blocked`，尤其要确认移除占位耗材的 `blocked` 项。提交时传入同一份 `preview.initial`，不要从存档重新构造它。硬件目标不会自动放置耗材。
- `hardwareTarget({ C3: 'magneticBlockV1', C4: 'flexStackerModuleV1' }, { C4: 6 })` 把逻辑地址归到同一块组合夹板。第二个参数只约束显式给出的 USB 口，第三个参数选择核对范围。一个型号对应多个固定件时，使用明确的本地配置键，例如 `vacuumShort`。已有装配可用 `hardwareRequirements(assembly, true)` 提取带端口的目标。
- 浏览器应用可用 `actions.setRunTarget(target)` 在机载「协议」页发布要求，默认回到只读校验。仅开发模式可通过 `window.flexDebug.actions` 和 `window.flexDebug.flex` 调试。发布目标不修改当前装配。「双移液器与温控模块」使用依赖范围，其他三个内置目标和存档使用完整范围。只有存档目标默认指定已记录的 USB 接口。页面支持复检、确认准备和撤销最近一次替换，未提供协议文件分析器或启动按钮。

### 选择交互上下文或正式会话

- **独立交互**　`flex.createProtocolContext()` 和准备结果的 `result.context` 保留 0.7 的使用方式。绑定返回设备实例本身，动作直接走引擎。它们不拥有正式会话的队列、日志或设备占用权。
- **正式会话**　使用 `result.session.run(async context => { … })`。回调收到 `session.context`，其中的模块和工具绑定随会话结束失效。应在回调中用这个上下文取得对象，按实例 ID 比较身份。会话负责启动、排队、等待已提交命令完成及释放设备。也可显式配对 `session.start()` 和 `await session.finish()`。
- **复检**　`flex.runSession` 指向最近创建的会话，使用前检查 `.ready`。启动前复检装配修订号。装配变化后，即使撤销到相同布局，原会话也会变为 `stale`。重新准备、在机载页切换目标或策略都会使之前的待启动会话失效。应重新调用 `prepareRun` 取得新会话。
- **运行控制**　`session.pause()` 暂停队列，`session.resume()` 恢复暂停或用户等待，`session.stop()` 终止会话。暂停、等待和队列暂空时设备仍由该会话占用，禁止其他装配、撤销、手动开门和独立设备命令。结束后可从 `session.history` 查看本次记录。新会话的 `replay(records)` 只能重放同一次运行的成功记录，要求当前实例和状态仍能接受这些命令。

## 独立交互示例

在仓库根目录安装 npm 依赖后，用 Node.js 22.16+ 的 `--experimental-strip-types` 选项执行下列 ES 模块。运行此例不需要 WebGL、Python 或外部服务。

```js
import { Flex } from './src/flex/api/flex.ts'

const flex = new Flex()
const next = flex.prepare({ kind: 'set', slot: 'B1', part: 'cycler' })
flex.engine.reconcile(next)
const context = flex.createProtocolContext()
const cycler = await context.load_module({ module_name: 'thermocyclerModuleV2', location: 'B1' })
await cycler.close_lid()
await cycler.open_lid()
console.log(cycler === flex.deck.B1.module, cycler.lid_position)
console.log(flex.engine.history.map(entry => entry.commandType))
```

预期得到 `true open` 和顺序排列的 `thermocycler/closeLid`、`thermocycler/openLid`。已有设备通过 `flex.deck.B1.item`、`flex.gripper`、`flex.pipettes.left` 查询。通过 `mount`、`parent`、`children`、`usbPort`、`anchors` 和 `joints` 读取本实例的装配和局部几何信息。空位可能没有对象。

对应的官方调用依次经过 [Context](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/module_contexts.py#L674)、[Core](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/core/engine/module_core.py#L346-L352)、[引擎命令](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/thermocycler/open_lid.py#L47)和[状态更新](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/state/modules.py#L602-L615)。模拟器将 XY 与挂载轴带回参考位，用 `locationRevision` 标记旧位置失效，再采样盖体轨道。当前未建立协议移液器位置缓存。只有动作成功才提交新状态。

| 层级 | 仓库入口 | 范围和边界 |
| --- | --- | --- |
| Shared Data | [硬件目录](../../data/definitions/hardware.json)、[夹板](../../data/assembly/fixtures.json)、[运动锚点](../../data/kinematics/anchors.json) | 以设备毫米、Z 向上保存。保留来源、修订、比例与状态。运行时选用已核对的 3.0 移液器和 1.3 夹爪模型。未选修订保留在目录 |
| Python API | [AST 接口](../../data/compatibility/api/index.json) | 48 类、408 个公开成员声明，含辅助类型。继承看类关系，按类和成员联合定位。收录范围由静态提取规则决定 |
| API Core | [方法映射](../../data/compatibility/mappings/index.json) | 37 条直接关系、136 条查询分类、235 条待复核。静态关联仅作为审阅线索。动态分派、分支和多条命令的执行顺序仍要查源码 |
| Engine Commands | [命令](../../data/compatibility/commands/index.json)、[约束](../../data/compatibility/commands/constraints.json) | Schema 18 的 112 份请求与 113 个名称，含 pause 别名。另列只出现在源码的命令。结果、异常和状态文件引用来自源码 |
| Engine State | [实例树](../../src/flex/runtime/devices.ts)、[对象入口](../../src/flex/api/flex.ts)、[执行引擎](../../src/flex/engine/engine.ts)、[运行会话](../../src/flex/runner/runSession.ts) | 装配身份、会话绑定和动态状态分开。未知命令拒绝。引擎保留最近 256 条终态记录，会话另有自己的完整命令记录 |
| Hardware Control | [龙门架](../../src/flex/motion/gantry.ts)、[局部配准](../../data/visual/registration.json)、[模型投影](../../src/flex/visual/connectRuntime.ts) | 关节行程、局部锚点、模型剪辑及取盖过渡。保留模型原点修正，避免作为官方参数回写。时间、避让高度和未标定轨迹用于展示 |
| 官方虚拟执行 | [Python 环境与样例](reference/README.md)、[对照器](compare.mjs) | 同一组空载机械操作按实例槽位归一化后比较。逐项检查命令、参数、结果、异常及 Engine State，单列公开属性差异 |
| 机载系统及服务 | [来源清单](../../data/upstream.lock.json)、[显示面](../../src/flex/display/screen.ts) | 对选择的机载与服务端目录做版本追踪。保留装卸向导，在实验室扩展模块控制页。没有实机连接或后台服务 |

## 0.8.2 的内置演示

[目录](../../data/protocols/README.md)记录条目的来源。[展示分析](../../src/flex/runtime/protocolCatalog.ts)按已支持的参数生成装配要求与动作键。[运行控制](../../src/flex/runner/protocolRun.ts)复用当前 Flex 的装配事务和 RunSession。机载显示读取同一份分析和执行状态。变化的参数、内容修订和来源 API 等级参与分析标识。每次运行单独分配身份。

[浏览器复测](../../tests/protocol-browser.mjs)用投影到真实显示面的点击验证默认与对照分支。测试为节省时间调快虚拟时钟。表面靠近、落入废弃口及模拟等待只用于本地三维表现。展示条目不提供通用脚本执行或新增的完整上游命令兼容性。

## 虚拟对象接口范围

公开对象沿用部分上游名称。异步动作用 `await`，命名参数用对象。下表列出能调用的主要动作。机载模块控制页只开放部分盖体和锁扣操作，其他动作由前端代码调用。

| 对象 | 可调用或查询 | 当前限制 |
| --- | --- | --- |
| `ProtocolContext` | `set_rail_lights`、`delay`、`create_timer`、`wait_for_tasks`、`comment`、`pause` 和 `resume` | 使用虚拟时间。暂停等待用户响应需要正式会话。定时任务不能跨会话复用 |
| `RobotContext` | `home`、`maintenance`、前窗开合、夹爪开合 | 维护位仅覆盖已有演示，前窗属于模拟器扩展 |
| `ThermocyclerContext`、`AbsorbanceReaderContext` | 各有独立的 `open_lid`、`close_lid` 及盖体状态 | 读板仪搬盖需要夹爪，合盖要求槽内无耗材。没有读数模拟 |
| `HeaterShakerContext` | 锁扣开合、振荡和停止、目标状态与等待 | 运动供视觉预览，未模拟负载、惯性或电机反馈 |
| 温控、热循环和加热振荡模块 | 目标温度、等待及停用 | 按模拟时间更新状态，不预测实际温度或耗时 |
| 磁力块、堆栈和真空模块 | 被动挂载查询、`get_stored_labware`、`open_vent` 和 `close_vent` | 堆栈读取当前关联对象，真空模块仅更新通气状态 |
| `Labware`、`Well` | 查询已装载对象和孔位，`context.move_labware` 通过虚拟夹爪移动支持的对象 | 只接受本上下文绑定的对象。检查装配约束和夹持宽度，未支持手动搬运。部分抓点依据包围盒估算 |
| `InstrumentContext` | `move_to`、`pick_up_tip`、`return_tip` 和 `drop_tip` | `move_to` 仅对齐标准甲板位上无上层对象的孔位，保持收回高度。枪头可按登记的整组或部分布局预览，归还仅支持原孔。未覆盖弃置或液体行为 |

### 状态和执行边界

- `Assembly` 是已装硬件的依据。UI 先验证变更，准备模型和台面后再提交。无画布调用 `flex.prepare(change)` 只产生候选装配，需要调用 `flex.engine.reconcile(next)` 才提交。`prepareRun` 成功后无需再次提交。型号相同的不同实例分别持有状态。已拆件引用失效，撤销后即使恢复同一 ID 也需要重新取得引用。
- `pick_up_tip` 默认选择当前模型的完整布局。可用 `layout` 指定该模型登记的布局，用 `nozzle` 指定组内的对齐标记。这两项是虚拟模型选项。组内任一原孔不匹配时整组保持原状。`active_channels` 在挂载时报告实际持有数量，归还后恢复工具总通道数。参见[布局和回滚测试](../../tests/tip-layouts.test.mjs)。
- `load_module` 和 `load_instrument` 绑定已存在的装配，支持硬件目录中的规范型号及已实现的槽位规则。协议会话分别记录绑定。组合件的底座在第三列，堆栈逻辑地址在第四列，第三列的磁力块独立存在。USB 仍取自装配记录。
- 无画布时默认直接推进到前台动作终点。浏览器按帧采样机械姿态和模拟时间。失败或取消时复位当前动作的临时姿态，已成功提交的命令仍然生效。应用将一次正式会话中的连续搬运合并为一步装配撤销，独立交互的搬运逐次撤销。撤销装配不回放会话日志，也不恢复所有动态状态。
- [机械动画与官方运动分支对照](motion-visual.md)追踪实际硬件执行分支。界面上的归位、垂直收回、保留水平位置分别验证。内置演示首步的热循环开盖和运行起点有相同的归位目标，在显示时间线上合并。公开的 `move_to` 仍保持收回高度。内置展示单独用已核实的开口和局部遮挡表现接触，记录 `mesh-mouth` 或 `hover:*`，没有实机深度含义。
- 已通过官方虚拟对照的输入见 `npm run upstream:compare`，接口和命令分类见[覆盖审计](runtime.md#覆盖审计)。该对照仅检查接口和状态。动画要单独通过连续姿态、GLB 几何和浏览器节点比对。新增上游索引条目不会自动开放运行能力。
- 暂不执行用户 Python、液体处理或实验流程。保留已有装配存档和耗材目录。未覆盖完整 Python 重载语义、所有实机异常、任意装配下的碰撞检测和连续物理轨迹校准。

## 开发者复现

普通构建只读仓库文件。同步使用 Python 3.12、Node.js 22.16+ 和 `npm ci` 安装的开发依赖。缓存默认在忽略的 `.cache/upstream`，也可在执行以下命令前设置 `FLEX_UPSTREAM_CACHE` 到仓库外的本地目录。首次获取两个源码快照需要访问 GitHub。独立 Python 环境见[参考执行说明](reference/README.md)。

```sh
npm run upstream:fetch -- --version 10.1.0
npm run upstream:fetch -- --version 9.0.0
npm run upstream:inventory
npm run upstream:extract
npm run upstream:diff -- --from 9.0.0 --version 10.1.0
npm run upstream:build
npm run upstream:validate
npm run upstream:reference -- --check
npm run upstream:reference -- --controls --check
npm run upstream:compare
npm test
npm run test:core
npm run test:setup
```

1. 获取时验证版本、Git 树和所选文件 blob。盘点时再验证已审阅的来源集合摘要，写入候选版本锁。接口和命令提取采用 Python AST，保持上游源码只读。默认版本还会生成本地硬件投影。
2. 在缓存的 `reports/9.0.0-to-10.1.0.json` 查阅字段、API 门槛、同签名实现变化、命令、机载页面和关联源码差异。硬件标记表示应检查的对象，是否需要重制模型取决于锚点和几何测试。
3. `upstream:build` 默认只写缓存的 `candidate/10.1.0/`。对比候选目录与仓库 `data/` 中的相应文件。完成审阅后才使用 `npm run upstream:build -- --accept <SHA256>`，该命令校验八份产物的完整集合、快照摘要、结构及跨文件引用。更新失败会尝试恢复写入前的数据。
4. `upstream:validate` 校验仓库现行数据。`upstream:reference` 单独生成参考候选，`--check` 重跑并与已审阅参考数据比对。`upstream:compare` 在不启动 Python 的情况下，重放已提交样例并输出覆盖范围。改动行为前后都应运行两种检查。
5. 新版本先用 `--version` 在缓存中调查。正式换基准需同时审阅 `fetch.py` 的提交、`inventory.py` 的输入摘要、[应用基准](../../src/flex/baseline.json)、数据转换、Schema、API 门槛、[参考环境](reference/README.md)和模型配准。新字段、新命令和索引变化默认不改变已开放能力。

额外检查使用 `python -B tests/definitions/test_hardware.py`、`python -B tests/reference/test_reference.py` 和 `python -B -m unittest discover -s tests/compatibility`。复测真实版本差异时将 `FLEX_INDEX_OLD`、`FLEX_INDEX_ROOT` 指向上述缓存中对应的 `candidate/9.0.0` 与 `candidate/10.1.0` 目录。
