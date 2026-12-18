# Flex 接口目录与支持状态

[固定版本](../../data/upstream.lock.json)的调用面由[对象索引](../../data/compatibility/api/index.json)、[命令索引](../../data/compatibility/commands/index.json)、[参数约束](../../data/compatibility/commands/constraints.json)和[调用候选](../../data/compatibility/mappings/index.json)生成。仅依赖仓库内数据和项目使用的 Node.js 版本。

```sh
node tools/upstream/contracts.mjs
node tools/upstream/contracts.mjs --check
node --experimental-strip-types --test tests/core-contracts.test.mjs
```

第一条更新 [TypeScript 目标契约](../../src/flex/core/interfaces.generated.ts)及[运行时目录](../../src/flex/core/catalog.generated.ts)。后两条只校验。新增成员默认不可用。在[审核清单](contract-policy.mjs)登记前，先核对对象、参数、版本、返回值、错误、状态和实际支持的分支。

## 查询

从 [Flex 入口](../../src/flex/api/flex.ts) 导入以下接口。

| 接口 | 用途 |
| --- | --- |
| `memberCapability('ProtocolContext.deck', '2.31')` | 查看声明、版本门槛、状态归属和候选命令。缺省采用当前最高 API 等级 |
| `memberCapability('Well.has_tip.setter')` | 单独检查写入权限，读取能力不代表写入能力 |
| `commandCapability('pause')` | 查看官方别名指向的规范名称、来源和执行类别 |
| `requireMember`、`requireCommand` | 未知、版本不符或未开放时抛出 `UnsupportedCapabilityError` |
| `guardedApi(klass, target, level?)` | 为一个已有对象提供可选的访问检查，保留实例的本地调用签名和接收者。返回对象及其他引用保持原身份 |

已开放的能力均标为 `subset`，范围由实际实现和测试限定。其他状态包括未实现、平台不适用、内部接口和指定版本不可用。直接查询未知名称返回 `undefined`。运行时仍须执行会话权限、装配、参数与状态检查。访问检查只用于受信任的应用调用，不提供安全沙箱。

## 阅读边界

- `ApiContracts` 描述目标成员与命名参数。现有兼容接口可能使用位置参数、不同返回值或有限参数。未收录的上游类型保留为带名称的 `External`，不据此构造虚假实例。
- `CommandContracts` 按请求类型归一，`CommandByName` 覆盖官方名称及别名。数值上下限等约束保留在 JSON Schema。命令索引标记为源码独有的条目和模拟器本地扩展单列。
- `candidateCommands` 记录静态调用候选。调用顺序、分支条件和权限仍由实际实现确定。对象绑定可能已有实现，相应的底层请求仍未开放。
- `minimum` 合并 Flex 版本下限、已核实的类级门槛与成员装饰器。参数或返回值的变化另见 `versionNotes` 和 `versionChecks`。版本查询不保证所有历史分支均已复刻。
- `owner` 与 `execution` 标注主要职责和执行类别，包含未实现项的初步归类。它们不能用来推断全部状态写入、机械动作或操作顺序。

## 核对当前签名

```sh
node tools/upstream/contract-audit.mjs
node tools/upstream/contract-audit.mjs --json
```

第一条按类列出已有子集的签名差异。第二条把所有 `subset` 成员逐项输出到标准输出，含当前签名、目标签名、判定、分类计数及总数。可用 `npm run contracts:audit` 查看报告，用 `npm run --silent contracts:audit -- --json` 获取纯 JSON。

检查方向为 **当前运行时成员 → 生成的目标成员**。在项目锁定的 TypeScript 配置下，`assignable` 表示当前成员可赋给目标类型。`mismatch` 是待复核差异，涵盖位置参数与命名参数、返回类型、嵌套对象以及尚未展开的外部类型。不同上下文的同名类型即使显示相同也可能具有不同结构。已知签名差异仅作报告，缺少已登记的运行时成员（`missing`）、生成声明缺失或编译错误会令检查失败。

这项只读检查不会启动模拟器。结果单独统计，不作为完整行为、版本兼容或网格验收的依据。
