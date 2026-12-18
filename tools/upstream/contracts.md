# Flex 接口目录与支持状态

[固定版本](../../data/upstream.lock.json)的调用面由[对象索引](../../data/compatibility/api/index.json)、[命令索引](../../data/compatibility/commands/index.json)、[参数约束](../../data/compatibility/commands/constraints.json)和[调用候选](../../data/compatibility/mappings/index.json)生成。仅依赖仓库内数据和项目使用的 Node.js 版本。

```sh
node tools/upstream/contracts.mjs
node tools/upstream/contracts.mjs --check
node --experimental-strip-types --test tests/core-contracts.test.mjs
```

第一条更新 [TypeScript 目标契约](../../src/flex/core/interfaces.generated.ts)、[已开放的对象契约](../../src/flex/core/bindings.generated.ts)及[运行时目录](../../src/flex/core/catalog.generated.ts)。后两条只校验。新增成员默认不可用。在[审核清单](contract-policy.mjs)登记前，先核对对象、参数、版本、返回值、错误、状态和实际支持的分支。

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

- `ApiContracts` 描述目标成员与命名参数。现有兼容接口可能使用位置参数、不同返回值或有限参数。`External` 通过[依赖类型表](../../src/flex/core/dependencies.ts)映射到本地类型。对象参数需要本机实例身份，不能用外形相似的普通对象代替。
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

在项目锁定的 TypeScript 配置下，分别检查当前运行时成员能否赋给两种生成的声明。

- `result` 检查已开放的接口。输入对象使用本地实例类型 `Handles`，返回对象递归检查已开放成员。出现 `missing`、`mismatch`、生成声明缺失或编译错误会导致检查失败。
- `fullResult` 对照完整声明，包括尚未开放的嵌套成员。这里的差异单独列出供复核。即使类型显示同名，也可能有不同的结构。

签名检查不会启动模拟器。类型可赋值无法证明所有分支、版本和网格表现都已验证。用 `npm run docs:api` 生成[成员速查表](../../docs/members.md)和可离线检索的详情页，详见[中文参考](../../docs/api.md)。
