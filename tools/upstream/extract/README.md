# Python 接口与命令索引

本目录使用 Python 标准库解析锁定的 Opentrons 源码，不导入上游包。正式更新走仓库的 `npm run upstream:diff` 和 `npm run upstream:build`。单独试算可用 `python -B tools/upstream/extract/index.py ROOT OUT`，其中 ROOT 是该版本的官方源码根，OUT 是独立的候选目录。

## 怎样查一条映射

以 `ThermocyclerContext.open_lid` 为例，从候选目录或 `data/` 下的 `compatibility/` 读取以下文件。

1. `api/index.json` 的 `classes` 从类名进入，再查 `members.open_lid`，读取参数、返回类型、装饰器门槛、版本注记和定义位置。继承的方法保留在声明类，按 `bases` 追溯。公共属性与其 setter 分列。顶层导出清单另列于 `exports`，辅助类与主动导出类用 `exported` 区分。
2. `mappings/index.json` 的 `methods["ThermocyclerContext.open_lid"]` 记录经过的 Core 方法、来源及候选命令。键包含所属对象，读板仪的同名方法会指向另一命令。
3. `commands/index.json` 的 `aliases` 把名称归一化，`commands["thermocycler/openLid"]` 给出请求模型、执行代码位置、返回模型、错误类型和显式状态引用。以 `request` 为键，从 `commands/constraints.json` 的 `$defs` 读取约束和引用。保留上游验证结构，略去展示标题、示例和说明。原始文件由来源锁定位。
4. 结合 `effects`、`stateReferences` 与实际源码检查关联动作、状态失效及成功/失败分支。热循环仪的盖状态在结果处理时更新。关联的机械动作也可能改变其他设备的位置记录。

## 证据与限制

- `direct` 表示静态调用链找到一个确定的候选命令，`query` 表示未识别到发命令的普通属性，`review` 包含条件调用、动态分派、多命令、未解析的方法等。命令数组是去重集合，不能拿它当作实际执行顺序。映射不自动授予模拟器执行能力。
- 命令请求以最高版上游 Schema 和 Python `CommandCreate` 联合类型交叉核对。只有源文件、没有注册的条目进入 `sourceOnly`。结果及错误类型来自 Python 模型，`raises`、`effects` 和状态引用给出可见的静态证据，间接传播的错误等仍需官方虚拟执行对照。
- `versionNotes` 含参数级废弃等提示，`versionChecks` 含源码中显式版本判断。仅装饰器的版本门槛可直接用于 `aboveMax`，不能只用类是否存在推断某个版本可调用的方法。9.0.0 已有真空模块的类声明，但唯一自有属性的门槛 2.29 高于该版上限 2.28。
- 差异报告比较成员声明、命令结构、约束、候选映射和 Python AST。忽略行号、注释、格式及普通文档字符串的变化。`implementationOnly` 和 `reviewSources` 是复核入口，不能单独证明行为有变化。跨版本比对使用同一 Python 小版本生成两次索引。
- 从仓库根执行 `python -B -m unittest discover -s tests/compatibility`。测试默认读取已接受的数据。设置 `FLEX_INDEX_ROOT` 可读取 10.1.0 候选目录，额外设置 `FLEX_INDEX_OLD` 指向 9.0.0 候选目录可验证真实升级差异。
