# Flex 虚拟设备运行核心

基准为 [10.1.0 固定提交](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5)，API 2.31，Command Schema 18。以下路径均相对于该提交。对照原件见 [版本锁](../../data/upstream.lock.json)。

| 官方层次与入口 | 观察到的语义 | 本地边界 |
| --- | --- | --- |
| `api/src/opentrons/cli/analyze.py:478`，`protocol_runner/create_simulating_orchestrator.py:86` | 分析给出本次输入经过的命令、设备、参数及错误 | 接收明确的布局、硬件要求和通过检查的离线分析子集。分析记录无法覆盖未走过的分支 |
| `app/src/transformations/commands/hooks/useRequiredProtocolHardwareFromAnalysis.ts:58` | 完成分析后核对位置、身份、兼容夹板和可寻址区域。磁力块按夹板处理 | 明确区分完整布局和局部依赖。按实例身份绑定，USB 只表示连接 |
| `robot-server/robot_server/runs/run_orchestrator_store.py:386`，`protocol_runner/run_orchestrator.py:171` | 正式运行有独立上下文和运行资源。同一时间只有一个活动协调器 | 一台持久的 Flex 持有可替换的准备会话。正式开始时复检并占用设备，结束后让旧绑定失效 |
| `protocol_api/core/engine/protocol.py:738,863`，`protocol_engine/execution/equipment.py:508` | 加载对象与实际设备分开管理 | 准备阶段处理装配策略。对象方法只绑定设备，运行时解析当前会话的引用 |
| `protocol_engine/protocol_engine.py:223,287,486` | 校验排队、等待结果、停止与收尾分开 | 单前台队列，后台模拟任务共享同一设备时钟并维护各自的等待者。停止不能重新启动 |
| `protocol_engine/state/commands.py:981`，`execution/queue_worker.py:75` | 恢复、准备、运行有各自的调度条件，执行器依次消费 | 准备在启动前结束。用户等待显式恢复，未核实的故障终止会话。没有固件级修复命令 |
| `protocol_engine/execution/command_executor.py:119`，`state/state.py:363` | 执行结果附带状态变更，统一分发后供视图读取 | 计算运动计划、验证、执行、提交。临时姿态只供显示。失败不写成功终态 |
| `protocol_engine/state/tasks.py`，`execution/task_handler.py` | 后台任务有独立身份与完成状态 | 虚拟时间驱动等待和演示，未模拟材料、热学或电机反馈 |
| `protocol_engine/state/geometry.py`，`state/motion.py` | 位置查询、设备状态与执行分层 | 设备毫米、Z 向上。三维模型绑定在渲染边界转换，估计量只用于展示 |

表内缩写目录从 `api/src/opentrons/` 起算，状态与执行子目录从 `protocol_engine/` 起算。接口与状态对照使用固定版本的虚拟核心，运动核对采用实际执行分支，浏览器不依赖 Python，不连接实机。

## 设备请求与来源

[设备命令与运行会话](../../docs/device-runtime.md)说明提交、会话独占、身份重绑和动作提交。查看[设备命令覆盖矩阵](../../docs/device-commands.md)区分请求校验和实际执行。官方分析记录仅用来核对输入和结果，机械运动另按[实际执行分支](motion-visual.md)验收。

设备画面只从模拟器自己的画布读取。命令层的截图需要运行会话和可用画布，支持 320 × 240 至每边 4096 像素的输出，默认 1920 × 1080。不支持色调、平移及变焦参数。无画布时会在接受分析件前报告不可用。

## 在无画布环境中使用 Flex

应用入口通过 [createDevice](../../src/app/device.ts) 创建一个虚拟 Flex。它持有设备、装配、时钟及本机操作者会话。纯 TypeScript 调用也可以直接构造 [Flex](../../src/flex/api/flex.ts)。在浏览器中切换展厅和实验室会沿用同一实例。

下面的代码可在仓库根目录使用 Node.js 22.16 的 `--experimental-strip-types --input-type=module` 模式执行。

```js
import { Flex, memberCapability } from './src/flex/api/flex.ts'

const flex = new Flex()
const context = flex.createProtocolContext()
const before = flex.snapshot()
await context.set_rail_lights({ on: false })
console.log(before.railLights, flex.snapshot().railLights)
console.log(memberCapability('ProtocolContext.set_rail_lights'))
```

### 查询和运行

- `flex.snapshot()` 返回该时刻的装配、挂载、USB、运动终点、当前指令、任务、操作所有者，以及已准备运行的状态、绑定和命令记录。只读快照不会随执行推进而改变。存档继续使用原有的 `flex-static/1`，快照仅用于观察。
- `engine.progress` 表示当前运动的临时采样。用 `engine.motion` 查询已提交的姿态。关闭画面时默认执行到有限动作终点。需要逐帧测试时，先调用 `engine.setManualTime(true)`，启动动作后通过 `engine.tick(ms)`、`pause()`、`resume()`、`skip()` 或 `cancel()` 控制，随后等待动作的 Promise。
- 设备时钟以模拟毫秒计时。等待人工输入期间后台任务可以继续，暂停冻结设备时钟，跳过只处理有限阶段。持续动作需通过有限步长推进。渐变从未知值开始时只提供进度与目标，系统不猜测初始读数。
- 运行准备保留 `verify` 和 `simulate`。正式执行使用返回的运行会话。装配修订发生变化后，应重新准备。查看[现有调用示例](README.md)和[接口目录](contracts.md)以确认可用子集。

### 扩展与验证

1. 先核对官方版本、对象成员及命令映射。新的声明默认关闭。检查 `npm run contracts:check` 与 `npm run contracts:audit` 的输出。
2. 在设备对象中完成参数和语义转换。只读查询走状态视图。由运行会话或即时入口向 [Engine](../../src/flex/engine/engine.ts) 提交影响设备的指令。操作会话的身份不能通过名称重建。
3. 在[硬件规划层](../../src/flex/hardware/plan.ts)定义前置检查、有限运动、后台效果或即时变更，复用现有基础运动。规划阶段不提交设备变更。命令成功时提交一次，取消丢弃未提交终点。装配编辑在资源就绪后核对修订和所有者。
4. 需要新网格表现时接入[场景投影](../../src/flex/visual/connectRuntime.ts)。投影可以准备、采样、还原和结束画面。资源预备失败阻止装配发布。运行中发生显示错误则通过 `engine.displayError` 和投影的 `fault` 回调报告，不让画面改变命令结果。
5. 增加无画布、正常播放、直接到终点及中断用例。用[架构测试](../../tests/architecture.test.mjs)复查依赖方向、会话互斥和跨入口一致性。校验真实运动依据与画面表现时，分别记录官方来源、模型约定和未验证的部分。

## 覆盖审计

通过[生成的接口目录](contracts.md)核查声明、版本和状态归属。参见[中文版参考](../../docs/api.md)和[逐项速查表](../../docs/members.md)。`npm run contracts:audit` 核对已开放成员的类型并另行列出与上游完整声明的差异。下方的历史审计采用原型名称口径，两者不能直接相减。

运行 `node --experimental-strip-types tools/upstream/runtime-coverage.mjs report.json` 生成当前清单。对照 48 个类、408 条成员映射、112 种命令结构及 113 个命令名称。静态可见的成员只说明有虚拟接口。需要源码复核的分支保留原标记。离线对照以 `npm run upstream:compare` 和 `npm run test:commands` 实际覆盖的输入为限。

### 0.8.1 的检查边界

| 登记状态 | 数量 | 对照方法 |
| --- | ---: | --- |
| reference-checked | 11 | 六个空载机械命令以及五个灯光、消息、延时、任务命令。执行两个参考采集检查和 Node 对照。只覆盖固定样例 |
| mechanical-subset | 25 | 本地执行的虚拟行为子集。对照点为姿态、状态、身份或时间，尚无相应的官方完整行为对照 |
| session-only | 1 | `waitForResume` 由会话负责。旧名 `pause` 归入同一命令。引擎单独调用时拒绝 |
| unimplemented | 63 | 保留源码与参数索引。调用引擎时拒绝 |
| internal / excluded | 10 / 2 | 上游内部行为及当前范围之外的入口 |

两个前窗命令仅在本地注册。接口审计发现 14 种虚拟对象、90 个可见成员，包含查询属性。成员名相同不能证明参数、版本门槛、结果或错误完全兼容。[前端调用](README.md)与[两个固定对照集](reference/README.md)分别说明用法与复核范围。

## 从准备到结束

1. 由应用生成硬件要求。`scope` 选择完整布局或所需依赖，`verify` 与 `simulate` 决定如何处置差异。分析待定、分析失败、配置不合法时拒绝准备。
2. `prepareRun` 持有装配快照。更改目标或重新装配会使待启动的会话过期。正式调用使用 `session.run` 的上下文。旧版独立的 `result.context` 不共享会话队列。
3. [RunSession](../../src/flex/runtime/runSession.ts) 通过修订号复检，独占设备，按 FIFO 执行命令。暂停、等待用户、暂时无命令和输入结束分别处理。等待用户时跳过动作不会替用户确认。
4. [Engine](../../src/flex/engine/engine.ts) 先验证实例、占用与支持范围，再交付临时的运动计划。动画只采样。到达终点才写入设备状态。停止时回滚当前预览，已提交结果保留。停止发生在提交与 Promise 回调之间时，记录仍以已提交结果为准。
5. 时钟、任务和模拟温度状态使用虚拟毫秒。暂停冻结推进。无前台命令时，待完成的任务或显示状态能让时钟继续到最后一个截止点。任务跨设备和跨会话使用会被拒绝。`Task.created_at` 和 `finished_at` 是设备时钟毫秒，和官方 Python 的日期时间类型有差异。
6. 收尾释放占用和临时绑定。重放只接受同一运行的成功记录，重新分配任务 ID，并保留等待顺序。调用方负责提供兼容的原始装配及状态。历史不包含完整的场景快照。

## 空间和可见性

[空间对象](../../src/flex/runtime/spatial.ts)由设备树管理，按实例复用。移动后重新查询位置，避免将插槽作为实例 ID。部件在运动中的父级、姿态和夹爪开度通过 `engine.progress` 投影，正式占用关系在提交前保持原样。拆卸或重新创建的实例会使旧引用失效。

[夹爪搬运](../../src/flex/motion/carry.ts)按登记的握点和模型外壳接触面计算闭合宽度，保留标称值与估算标识。[读板仪盖](../../src/flex/motion/readerTransfer.ts)使用独立轨迹。振荡平台停止时沿原始 GLB 的径向包络回中。热循环仪在已有压板行程内适应两款满裙板的顶面，饰件避让仅用于显示。

### 模型对位与检查

[枪头预览](../../src/flex/motion/tip.ts)使用[视觉配准表](../../data/visual/tip-fit.json)。枪头口相对喷嘴标记向上偏移 10.5 个场景毫米，出口按各自模型长度计算。插合超过原始间隙时才推动退头件。单通道和八通道的最大被动位移为 3.7，96 通道保持原位。它们只描述当前网格，不能据此推断主动退头行程或实机参数。

默认整组挂载，部分布局按标记间的相对位置匹配原孔。整组先校验，后统一切换归属。暂停、取消与跳到终点共享同一条投影曲线。归还仍限原位。`move_to` 按当前标记、同一物体上的其他标记或跨物体改变可视路径。未登记开口保持离面，已确认遮挡时拒绝该段。

[夹爪](../../src/flex/motion/obstacles.ts)和[移液器](../../src/flex/motion/tipClearance.ts)预览采用模型包围盒检查相邻物体，遇到干涉拒绝该段。凹槽等形状可能误判。该检查仅覆盖已登记的局部动作，不提供自动绕行或整机碰撞保证。更换 GLB 后用以下命令检查派生数据。更新时将 `--check` 改成 `--write`，检查差异后再执行测试。

```sh
node --experimental-strip-types scripts/derive-carry.mjs --check
node scripts/derive-tip-clearance.mjs --check
npm test
```

连续观察使用[独立浏览器验收](../../tests/command-projection-browser.mjs)。正式应用启动时不创建虚拟运行，也不按 URL 载入测试序列。
