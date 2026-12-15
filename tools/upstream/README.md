# Flex 数据同步与虚拟设备

0.7.0 采用[机器人软件 10.1.0](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5)作为参照。机器人软件、[Protocol API 等级](https://docs.opentrons.com/python-api/versioning/)、命令 Schema、数据契约和硬件修订分别管理。Flex 上游 API 范围为 2.15–2.31。这里的虚拟执行样例只覆盖 2.31 中的部分机械行为。

## 选择运行前的硬件准备策略

[硬件目标转换](../../src/flex/api/hardwareTarget.ts)接收完整的型号和位置清单。[运行前检查](../../src/flex/runtime/runSetup.ts)计算差异和候选装配。运行选择策略，`ProtocolContext` 的 `load_module` 和 `load_instrument` 始终只绑定已装上的实例。下面的例子可以在仓库根目录用 Node.js 22.16+ 配合 `--experimental-strip-types` 运行。

```js
import { Flex } from './src/flex/api/flex.ts'
import { hardwareTarget } from './src/flex/api/hardwareTarget.ts'
import { planHardware } from './src/flex/runtime/runSetup.ts'

const flex = new Flex()
const target = hardwareTarget({ left: 'flex_1channel_50', B1: 'thermocyclerModuleV2' })
const preview = planHardware(flex.assembly, target)
const check = await flex.prepareRun(target) // 默认 verify，不改装配
console.log(check.ready, check.changes) // 空机缺两件硬件，没有可用的 context

// 只有调用方明确选择替换，才执行这一步。传入预览时的快照可拒绝过期请求。
const result = await flex.prepareRun(target, 'simulate', preview.initial)
if (result.ready) {
  const pipette = result.context.load_instrument('flex_1channel_50', 'left')
  const cycler = result.context.load_module('thermocyclerModuleV2', 'B1')
  console.log(pipette.id, cycler.id)
}
```

- `verify` 检查缺少、多余、型号或位置不符、指定 USB 不符和耗材占位。匹配失败时返回差异，手动装配后再次调用即可。两种策略成功时都返回新的空绑定上下文，`changes` 表示本次准备之前的差异，`changed` 表示是否实际替换。设备忙、无效布局、过期预览和装载失败会拒绝请求。
- `simulate` 按目标替换整套硬件。空清单表示移除全部硬件。无画布时直接更新当前设备，连接三维应用时走与配置界面相同的模型预加载、提交和撤销流程。页面在移除冲突耗材前要求确认。直接调用 API 时由调用方先检查 `preview.changes` 中的 `blocked` 项。
- `hardwareTarget({ C3: 'magneticBlockV1', C4: 'flexStackerModuleV1' }, { C4: 6 })` 把逻辑地址归到同一块组合夹板。第二个参数只约束显式给出的 USB 口。一个型号对应多个固定件时，使用明确的本地配置键，例如 `vacuumShort`。已有装配可用 `hardwareRequirements(assembly, true)` 提取带端口的目标。
- 浏览器应用可用 `actions.setRunTarget(target)` 在机载「协议」页发布要求，默认回到只读校验。仅开发模式可通过 `window.flexDebug.actions` 和 `window.flexDebug.flex` 调试。发布目标不修改当前装配。硬件目标由调用方提供，目前没有协议文件分析器。

## 从一次开盖理解架构

在仓库根目录安装 npm 依赖后，用 Node.js 22.16+ 的 `--experimental-strip-types` 选项执行下列 ES 模块。运行此例不需要 WebGL、Python 或外部服务。

```js
import { Flex } from './src/flex/api/flex.ts'

const flex = new Flex()
const next = flex.prepare({ kind: 'set', slot: 'B1', part: 'cycler' })
flex.engine.reconcile(next)
const context = flex.createProtocolContext()
const cycler = context.load_module('thermocyclerModuleV2', 'B1')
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
| Engine State | [实例树](../../src/flex/runtime/devices.ts)、[对象入口](../../src/flex/api/flex.ts)、[执行与时间](../../src/flex/engine/engine.ts) | 装配身份、协议绑定和动态状态分开。显式定义可执行命令，未知命令拒绝。只保留最近 256 次已入队命令的终态 |
| Hardware Control | [龙门架](../../src/flex/motion/gantry.ts)、[局部配准](../../data/visual/registration.json)、[模型投影](../../src/flex/visual/connectRuntime.ts) | 关节行程、局部锚点、模型剪辑及取盖过渡。保留模型原点修正，避免作为官方参数回写。时间、避让高度和未标定轨迹用于展示 |
| 官方虚拟执行 | [Python 环境与样例](reference/README.md)、[对照器](compare.mjs) | 同一组空载机械操作按实例槽位归一化后比较。逐项检查命令、参数、结果、异常及 Engine State，单列公开属性差异 |
| 机载系统及服务 | [来源清单](../../data/upstream.lock.json)、[显示面](../../src/flex/display/screen.ts) | 对选择的机载与服务端目录做版本追踪。保留装卸向导，在实验室扩展模块控制页。没有实机连接或后台服务 |

### 状态和执行边界

- `Assembly` 是已装硬件的依据。UI 先验证变更，准备模型和台面后再提交。无画布调用方在成功准备后调用 `reconcile`。型号相同的不同实例分别持有状态。已拆件引用失效，撤销后即使恢复同一 ID 也需要重新取得引用。
- `load_module` 和 `load_instrument` 绑定已存在的装配，支持硬件目录中的规范型号及已实现的槽位规则。协议会话分别记录绑定。组合件的底座在第三列，堆栈逻辑地址在第四列，第三列的磁力块独立存在。USB 仍取自装配记录。
- 纯逻辑模式直接完成动作。浏览器只在运动期间推进模拟时间，投影层可以 `pause`、`resume`、`skip`、`cancel`。失败和取消时反向复位临时姿态。机械动作与已有引导装配共用设备，装配动画、工具拿取和人物动作继续由既有会话编排。机载模块页是模拟器扩展。
- `upstream:compare` 的 `capabilities` 列出每个命令的状态。六个双向模块动作已通过官方虚拟对照。归位、维护位和夹爪开合只覆盖模拟器所需机械子集。前窗开合用本地命名空间。温控、磁力块、堆栈和真空模块可查询已装实例。未实现的操作不会因更新索引自动开放。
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
npm run upstream:compare
npm test
npm run test:core
```

1. 获取时验证版本、Git 树和所选文件 blob。盘点时再验证已审阅的来源集合摘要，写入候选版本锁。接口和命令提取采用 Python AST，保持上游源码只读。默认版本还会生成本地硬件投影。
2. 在缓存的 `reports/9.0.0-to-10.1.0.json` 查阅字段、API 门槛、同签名实现变化、命令、机载页面和关联源码差异。硬件标记表示应检查的对象，是否需要重制模型取决于锚点和几何测试。
3. `upstream:build` 默认只写缓存的 `candidate/10.1.0/`。对比候选目录与仓库 `data/` 中的相应文件。完成审阅后才使用 `npm run upstream:build -- --accept <SHA256>`，该命令校验八份产物的完整集合、快照摘要、结构及跨文件引用。更新失败会尝试恢复写入前的数据。
4. `upstream:validate` 校验仓库现行数据。`upstream:reference` 单独生成参考候选，`--check` 重跑并与已审阅参考数据比对。`upstream:compare` 在不启动 Python 的情况下，重放已提交样例并输出覆盖范围。改动行为前后都应运行两种检查。
5. 新版本先用 `--version` 在缓存中调查。正式换基准需同时审阅 `fetch.py` 的提交、`inventory.py` 的输入摘要、[应用基准](../../src/flex/baseline.json)、数据转换、Schema、API 门槛、[参考环境](reference/README.md)和模型配准。新字段、新命令和索引变化默认不改变已开放能力。

额外检查使用 `python -B tests/definitions/test_hardware.py`、`python -B tests/reference/test_reference.py` 和 `python -B -m unittest discover -s tests/compatibility`。复测真实版本差异时将 `FLEX_INDEX_OLD`、`FLEX_INDEX_ROOT` 指向上述缓存中对应的 `candidate/9.0.0` 与 `candidate/10.1.0` 目录。
