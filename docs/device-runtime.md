# 统一设备命令与运行会话

机载界面、TypeScript 对象和完成分析的命令记录可以分别组织输入。虚拟设备统一负责校验、装配身份、命令次序、执行状态和机械表现。用 [命令覆盖矩阵](device-commands.md) 查每个命令当前可用的入口和来源。这里的接口只控制浏览器或 Node.js 中的虚拟 Flex。

## 一次交互怎样落到设备上

```text
机载操作          TypeScript 对象             离线分析结果
    │                    │                         │
    │                    │               结果检查、能力检查、引用解析
    │                    │                         │
    └───────── DeviceRequest ──────────── RunSession 队列
                       │                         │
                 参数与实例匹配  ◀─────────────────┘
                       │
               设备计划和虚拟时钟
                       │
       运动中的临时姿态 ─┴─ 命令完成后的已提交状态
             │                         │
          Three.js                机载屏、查询和记录
```

[即时操作](../src/app/device.ts)直接提交设备请求，不需要创建一个协议。正式运行使用 `runDevice`，可在没有 `ProtocolContext` 工厂时运行和回放。调用脚本接口时，才按需创建 `ProtocolContext`。正式运行独占设备，只有[当前会话](../src/flex/runner/runSession.ts)可以排队。暂停、继续、停止属于会话控制。切换页面和相机不会提交机械动作。维护向导单独持有操作权限，人体表演和前窗的中间画面由装配引导控制，完成时通过设备计划提交终点。

```ts
import { Flex } from './src/flex/api/flex.ts'

const flex = new Flex()
await flex.engine.submit({
  commandType: 'setRailLights',
  key: 'inspection-light',
  params: { on: true },
})
const after = flex.snapshot()
```

[请求类型与运行时检查](../src/flex/commands/request.ts)取自项目锁定的 Schema 18。公开输入使用 `commandType` 和嵌套的 `params`。可选的 `key` 用于关联记录。检查包括枚举、嵌套对象、联合类型、数组长度、未知字段和 JSON 值。命令名可识别仍可能因参数、硬件、运行策略或当前状态而被拒绝。

[转换器](../src/flex/commands/translate.ts)将已开放请求转换成内部计划输入。部分旧的虚拟画面能力仍使用内部字段，只有局部的模型标记和可视效果。它们与新请求共用[同一计划器](../src/flex/hardware/plan.ts)和状态，未通过正式参数转换的命令仍列为未接通。内部命令字段不是可导入的数据格式。

## 离线分析对照

[采集工具](../tools/upstream/reference/README.md)在固定开发环境中分析仓库内的有限测试源，保留命令顺序、参数、记录之间的引用、状态和错误。测试记录保存在[独立文件](../tests/reference/analyses.json)，生产目录默认空白。网页不执行 Python，不会自动寻找或下载协议。

1. [读取分析结果](../src/flex/commands/analysis.ts)先检查整份分析是否成功、机器人类型、版本、命令状态、引用关系和能力范围。失败与缺参记录即使含有成功前缀也不能启动。分析中的序列号和运行 ID 不会成为本地硬件身份。
2. 在临时实例树上解析硬件依赖、可用参数和引用。默认 `verify` 返回差异，`simulate` 通过应用已有的装配事务应用差异。无冲突的额外硬件保留。准备以后配置改变会令旧会话失效。
3. 分析记录和[机载运行控制器](../src/flex/runner/protocolRun.ts)共用 `runSequence`。命令按输入次序提交。依赖耗材表、偏移及液体状态的外部分析件仍在入口处拒绝，不会跳过这些记录继续播放。绑定、计时器和内存文件的结果映射到本次会话的 ID。同型号模块不按型号猜测。空文件编号只能无歧义地对应一个文件。
4. `session.history` 记录来源、原命令 ID、实际请求、结果、时间和错误。可用 `receipt` 查看已提供的结构化回执。文件保存在会话内存中。运行时遇到动态前置条件失败时中止后续提交，已经完成的动作仍然有效。
5. 分析输出不控制网格的位置。瞬时姿态与最终提交分开，逐帧执行、暂停、取消和直接到达终点各自验证。上游虚拟执行可能略过中间运动，机械判断另查[实际执行分支](../tools/upstream/motion-visual.md)。视觉高度、插值、灯效周期与时长属于模拟器表现。

## 在独立检出中复核

| 命令 | 核查范围 |
| --- | --- |
| `npm run commands:check` | 核实生成的覆盖矩阵与当前入口、样例一致 |
| `npm run test:commands` | 校验请求、失败前缀、实例隔离、会话、计时器、文件及机载与无画布的结果 |
| `npm run test:projection` | Chrome 对照模型的盖体、双锁扣和舱灯。设置环境变量 `FLEX_PROJECTION_CAPTURE` 可保存图像和采样记录 |
| `npm run upstream:reference -- --analyses --check` | 仅维护者需要固定 Python 环境，重新采集并比较离线分析件 |

当前接受的格式限于已验证的离线分析子集。未覆盖的行为会被拒绝。没有主机网络控制、网页上传入口或任意脚本执行功能。完整协议兼容性、全机构碰撞检查和实机轨迹精度均未通过验证。
