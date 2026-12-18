# Flex 官方虚拟执行对照

本工具在开发环境调用 [Opentrons 10.1.0 的模拟入口](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/simulate.py#L226)，按 API 等级 2.31 测试空载机械动作。只运行内置测试，禁用真实设备路径，不接收用户脚本。Web 应用和离线 HTML 均不依赖 Python。

## 复现

使用 CPython 3.12，在仓库根目录执行。安装依赖需要 PyPI 或预先准备的本地 wheel 缓存，安装后可断网复测。

```powershell
python -m venv .cache/upstream/.venv
.cache/upstream/.venv/Scripts/python.exe -m pip install -r tools/upstream/reference/requirements.txt
npm run upstream:reference -- --check
npm run upstream:reference -- --controls --check
npm run upstream:reference -- --analyses --check
npm run upstream:compare
```

macOS 和 Linux 使用 `.cache/upstream/.venv/bin/python` 安装依赖。自定义环境时提供 `FLEX_REFERENCE_VENV`，或者在 `FLEX_UPSTREAM_CACHE` 指定的目录下创建 `.venv`。也可直接在已激活的隔离环境中运行。Python 在临时配置目录启动，提示找不到设置或皮带校准时会采用模拟默认值。

`--check` 在内存里重跑并比较[官方结果](../../../tests/reference/official.json)，有差异即失败。省略该参数只写入缓存中的 `reference/10.1.0/official.json`。审阅后使用 `--accept <SHA256>` 重跑，只有结果与审阅摘要一致才会替换仓库中的参考记录。

执行前比对发行包版本和[固定提交](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5) 中 673 份 API 源码与 50 份共享数据 Python 源码。锁文件中的 SHA-256 取自各源码目录下按相对路径升序排列的 `路径 + NUL + Git blob ID + LF` 字节序列，排除打包时生成的 `_version.py`。更换版本要从新提交的 Git 文件树重算，不能单独更新包版本。

## 官方离线分析记录

`--analyses` 使用 [10.1.0 官方分析器](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/cli/analyze.py#L321-L380) 和独立临时配置，仅分析 [11 份固定测试源码](analyses.py)。分析器使用虚拟设备，未访问实机。测试不接收外部文件，浏览器不执行 Python。使用 `--analyses --check` 与[提交的记录](../../../tests/reference/analyses.json)逐字对照。更新时先用 `--analyses` 生成候选，审阅后用 `--analyses --accept <SHA256>` 复跑并确认。

| 样例 | 用途 |
| --- | --- |
| `display` | 空机启动、注释、灯光和虚拟等待 |
| `lid`、`pair` | 空载盖体和两个同型号模块的独立状态，保留载入命令与模块引用 |
| `timer` | 两个独立任务及其反序引用 |
| `pause` | 用户确认与后续注释的先后关系。官方分析阶段不实际等待用户 |
| `csv` | 纯文本输出的名称、列数、标题行、带引号和逗号的文本，以及自动补齐的短行 |
| `wares` | 两块相同空板各有独立 ID。空托盘的父级是单独登记的支座 |
| `covered` | 空板和盖体的双向引用，以及盖体继承的上级位置链 |
| `stacker` | 空载堆栈模块的型号、槽位和实例绑定 |
| `rejected`、`missing` | 分别触发分析失败和缺少必填输入。即使已记录命令全部成功，仍需先检查整份分析的 `result` 和 `errors` |

`stacker` 样例仅声明一个空载模块。[Python API](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/protocol_context.py#L1056-L1066) 会[转换堆栈槽位](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/validation.py#L925-L944)。样例中声明的位置是 A4，分析得到的 `loadModule.params.location.slotName` 和模块表位置都是 A3。两处通过 `result.moduleId` 与 `modules[].id` 关联。

`wares` 和 `covered` 仅声明空外观。分析器自动生成的 `home` 保留在记录中。测试用[已有模型清单](../../../src/flex/data/wares.json)核对父子关系和 GLB 文件。清单中的这五种模型都标为近似外观，样例只验证身份和层级。

- [loadLabware](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/load_labware.py#L202-L219) 的 `result.labwareId` 对应 `analysis.labware[].id`。同一 `definitionUri` 可关联多个实例。嵌套物件的 `location.labwareId` 指向父级，其 `locationSequence` 开头为 `onLabware`，随后接父级位置链。
- [loadLid](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/load_lid.py#L118-L135) 的首段还包含盖体自身的 `lidId`。父板记录中的 `lid_id` 反向指向同一实例。三个位置分别使用官方字段名。

`csv` 样例不需要输入文件。官方 [CSVCore](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/core/engine/csv.py#L26-L40) 会在生成写行命令前用空字符串补齐短行。[分析环境的文件服务](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/resources/file_provider.py#L239-L248) 返回空的 `fileId`。样例原样保留创建结果和三次写入中的空引用，未生成实际 CSV 文件。回放时需要在会话内绑定这个引用。若多个文件共用空引用，单凭该字段无法区分它们。

每个样例保存源码的 SHA-256 和对应的 `analysis`。保留官方命令顺序、`commandType`、`key`、`status`、`params`、`result` 及嵌套错误。每份记录独立将随机 UUID 替换为稳定 UUID，同一标识的各次引用保持一致。时间戳和含本机路径的异常栈不参与比较。记录只供测试离线命令与状态，无法证明网格路径或实机时序。只读检查样例完整性可运行 `python -B tests/reference/test_reference.py`，无需安装官方 Python 包。

## 空场景控制对照

`--controls` 选择独立的[灯光与计时样例](../../../tests/reference/controls.json)。[采集器](controls.py)只调用固定的五个界面与计时方法，共八次。它记录方法签名、版本门槛和官方引擎实际发出的命令。动态任务 ID 按创建顺序命名，等待列表保留原顺序。对照检查布尔类型、延时的秒与分钟换算、可选消息、任务身份、结果和返回类型。它不验证墙钟耗时。按默认方式生成候选后，在单独审阅摘要后才使用 `--controls --accept <SHA256>` 更新该文件。

## 机械对照结果

三个模块依次在同一虚拟会话中加载。记录每次方法调用产生的命令、参数和状态，将易变的模块 UUID 映射为对应槽位。仅排除初始化和装载命令。另检查 C4 非法模块位置在命令入队前即被拒绝。测试不验证未经机械模型标定的空间终点。

- `result` 保留公开方法的返回值。
- `state` 读取 [Protocol Engine 中已提交的状态](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/state/modules.py#L515-L524)。热循环仪的布尔值转为 `open` 或 `closed`。振荡器锁扣采用引擎枚举。浏览器对照以此为准。
- `publicState` 单独保留 Python 属性的观测值。在本次虚拟模式下，热循环仪关盖后的属性仍报告 `open`，振荡器两次操作后的属性均为 `idle_unknown`。[这两个属性读取底层同步硬件对象](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/core/engine/module_core.py#L565-L567)，与虚拟执行时更新的引擎状态存在区别。读板仪的属性直接读取引擎状态。
