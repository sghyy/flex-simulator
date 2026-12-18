# Flex Simulator · TypeScript API 参考

[全部对象与成员](members.md) · [开放接口](../src/flex/core/bindings.generated.ts) · [完整声明](../src/flex/core/interfaces.generated.ts) · [依赖类型](../src/flex/core/dependencies.ts) · [运行时入口](../src/flex/api/flex.ts) · [接口维护与审计](../tools/upstream/contracts.md)

这套接口供前端调用浏览器内的虚拟 Flex。对象名和成员名沿用 [Opentrons 10.1.0](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api)，本地版本与上游版本[分别维护](../src/flex/baseline.json)。模拟器不连接实机。网页内的操作、脚本入口及设备状态共用同一台设备。

## 查一个成员

在仓库根目录安装依赖后，运行以下命令。

```sh
npm run docs:api
npm run docs:check
```

双击 `dist/docs/index.html` 即可检索。该文件可单独复制，搜索、筛选和签名对照均可离线使用。访问官方源码链接需要网络。应用构建会重新生成 `dist`，两者都要保留时，先构建应用，再生成文档。

- 按 `/` 搜索，按 Enter 打开首项。可输入 `rail_lights_on`、`舱内照明` 或多个词。URL 的片段标识对应完整成员名，例如 `#ProtocolContext.rail_lights_on`。
- 选中对象可查看类型字段和基类入口。例如[磁力块](members.md#magneticblockcontext)继承[模块基类](members.md#modulecontext)。对象计数只包括该对象直接声明的成员。
- 点击“部分支持”筛选已登记的实现。详情分别给出开放接口与完整声明的检查结果、运行时类型、上游默认值、版本门槛与源码位置。旧版本的参数变更可能不影响整个成员。
- 看到 `External<"APIVersion">` 等类型时，点击“依赖类型”下的标识即可查阅映射、引用的别名和字段。也可以从离线页面的 `#Dependencies` 进入 59 个依赖类型的索引，或直接阅读 [Dependencies 源文件](../src/flex/core/dependencies.ts)。
- 只需快速阅读时直接使用[中文速查表](members.md)。它和离线页面来自同一份对象索引。

## 从应用持有的 Flex 实例开始

下面的示例假定已有 `flex` 实例。在正在执行的会话内，请直接使用会话传入的 `protocol`。另建上下文无法绕过当前会话的操作权限。

```ts
const protocol = flex.createProtocolContext()
const lights = protocol.rail_lights_on
const closed = protocol.door_closed
const simulated = protocol.is_simulating()
```

属性直接读取，方法使用括号。例如读板仪通过 `reader.is_lid_on()` 查询盖子，设备状态快照中的 `state.is_lid_on` 是值。调用返回 `Promise` 的操作时使用 `await`，具名参数写入一个对象。下面的示例只操作虚拟舱内照明。

```ts
await protocol.set_rail_lights({ on: true })
const nowOn = protocol.rail_lights_on
```

### 对象关系

| 入口 | 读取内容 | 生命周期 |
| --- | --- | --- |
| [ProtocolContext](members.md#protocolcontext) | 协议视图、设备状态和已加载的对象 | 运行会话有自己的对象绑定。已安装与当前协议已加载的硬件分别记录 |
| [RobotContext](members.md#robotcontext) | 主机能力 | 由当前上下文访问，受设备操作权限约束 |
| [Deck](members.md#deck)、[Labware](members.md#labware)、[Well](members.md#well) | 甲板布局、耗材层级、孔位 | 位置由设备空间数据提供。改变装配后应从当前对象重新查询 |
| [ModuleContext](members.md#modulecontext)、[InstrumentContext](members.md#instrumentcontext) | 模块与工具状态 | 按实例区分同型号设备。对象重新装配或原会话结束后，不应复用旧引用 |
| [Task](members.md#task) | 创建、启动和完成状态 | 跟随创建任务的模拟时钟。后台操作返回时，目标状态可能仍在变化 |

三维场景消费设备提交的状态与运动进度。虚拟液体记录用于状态查询，不提供真实测量值或流体渲染。机械动作能否从特定视角看见，需独立核对模型与动画。

### 当前版本的使用边界

- **装配和绑定**　先在运行准备阶段选择核对实际布局或按目标应用配置。`flex.deck` 可查询设备装配，`protocol.deck` 只显示当前上下文已绑定的对象。具名形式如 `await protocol.load_module({ module_name: 'thermocyclerModuleV2', location: 'B1' })`。它要求模拟器中已有相应的部件。旧版位置参数重载仅供已有调用兼容。
- **机械运动**　具名 `move_labware` 只支持显式选择夹爪的分支。`RobotContext.move_axes_to` 和 `move_axes_relative` 只开放滑台已抬起、通过路径检查的 XY 平移。任意姿态与手工转移尚未实现。
- **虚拟状态**　任务时间由模拟时钟驱动。统计值和标记用于场景显示，未标记与明确为空是不同状态。当前只处理有限的单通道标记变化，没有液面、混合物或实测传感器模型。状态记录不代表所有机械分支和组合操作已经实现。
- **文件和截图**　`capture_image()` 在浏览器内生成当前三维视图的 PNG，按文件名从 `protocol.captured_images` 读取。无画布时会报告 `CameraUnavailable`。CSV 文件保存在当前上下文内。外部文件导入尚未开放。

## 先检查能力，再处理调用结果

下面的导入路径以仓库根目录为基准。默认使用本版本最高的 Protocol API 等级。传入等级只影响这次查询。

```ts
import {
  memberCapability, requireMember, UnsupportedCapabilityError,
} from './src/flex/api/flex.ts'

const info = memberCapability('ProtocolContext.rail_lights_on', '2.31')
if (info?.status === 'subset') console.log(info.declared, info.minimum)

try {
  requireMember('ProtocolContext.rail_lights_on', '2.31')
} catch (error) {
  if (!(error instanceof UnsupportedCapabilityError)) throw error
  console.warn(error.capability, error.reason)
}
```

| 查询状态 | 调用方处理 |
| --- | --- |
| `subset` | 有实现，按运行时签名调用。继续处理装配冲突、参数错误、设备占用或会话结束等错误 |
| `unimplemented` | 已收录上游声明，当前没有开放。不要从同名命令推断可用 |
| `not-applicable` | 其他机型专有或已被移除的成员 |
| `outside-version` | 对象或成员在指定 API 等级不可用 |
| `undefined` | 查无此成员。检查对象名、大小写及 `.setter` 后缀 |

`requireMember` 会拒绝未开放的能力。属性写入用 `Class.property.setter` 单独查询。查询到读取权限不代表可写。`.setter` 是目录键后缀，写入语法为 `object.property = value`，值的类型见对应写入条目。属性或方法返回了另一个对象时，应继续核对该对象的具体成员。

## 怎样理解类型报告

**运行时类型**来自当前代码。两项审计都检查运行时成员是否能单向赋给对应的 TypeScript 目标。分母仅包含已登记实现的成员。未开放的条目仍有完整声明，审计栏显示“—”。

| 报告字段 | 对照目标 | 常见差异 |
| --- | --- | --- |
| `result` | [开放接口](../src/flex/core/bindings.generated.ts) | 参数中的 `Handles` 指本地对象实例，返回对象递归检查已开放的成员。参数类型、可选性、返回类型或嵌套属性不一致都可能导致差异 |
| `fullResult` | [完整声明](../src/flex/core/interfaces.generated.ts) | 同一成员与上游完整对象类型比较，包含尚未开放的嵌套成员。即使外层签名同名，同名对象的内部结构仍可能不同 |

例如，写入接口可能需要持有实例身份的 `Handles.Well`，上游声明的 `Well` 只描述公开结构。返回对象的类型也可能缺少完整声明中的属性。两种情形都可能只通过开放接口检查。详情中的“差异定位”和[速查表附录](members.md#签名差异定位)按两套声明给出排查线索。

- **类型可赋值**不证明每个参数分支、错误、动画或历史版本已验证。**签名有差异**表示需要核查参数、返回值或嵌套类型。
- 关联命令来自静态源码索引。候选列表无法表示分支、权限、调用先后及机械终点。实际执行以当前开放的对象、命令和设备状态为准。
- 运行 `npm run contracts:audit` 可查看分对象的签名报告。更新索引或政策后，先执行 `npm run contracts:generate`，再生成、检查文档。检出仓库时无需已有 HTML，检查会在内存构建页面并核对速查表。已有 HTML 时也会检查其一致性。
