# Flex 官方虚拟执行对照

本工具在开发环境调用 [Opentrons 10.1.0 的模拟入口](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/simulate.py#L226)，按 API 等级 2.31 测试空载机械动作。只运行内置测试，禁用真实设备路径，不接收用户脚本。Web 应用和离线 HTML 均不依赖 Python。

## 复现

使用 CPython 3.12，在仓库根目录执行。安装依赖需要 PyPI 或预先准备的本地 wheel 缓存，安装后可断网复测。

```powershell
python -m venv .cache/upstream/.venv
.cache/upstream/.venv/Scripts/python.exe -m pip install -r tools/upstream/reference/requirements.txt
npm run upstream:reference -- --check
npm run upstream:reference -- --controls --check
npm run upstream:compare
```

macOS 和 Linux 使用 `.cache/upstream/.venv/bin/python` 安装依赖。自定义环境时提供 `FLEX_REFERENCE_VENV`，或者在 `FLEX_UPSTREAM_CACHE` 指定的目录下创建 `.venv`。也可直接在已激活的隔离环境中运行。Python 在临时配置目录启动，提示找不到设置或皮带校准时会采用模拟默认值。

`--check` 在内存里重跑并比较[官方结果](../../../tests/reference/official.json)，有差异即失败。省略该参数只写入缓存中的 `reference/10.1.0/official.json`。审阅后使用 `--accept <SHA256>` 重跑，只有结果与审阅摘要一致才会替换仓库中的参考记录。

执行前比对发行包版本和[固定提交](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5) 中 673 份 API 源码与 50 份共享数据 Python 源码。锁文件中的 SHA-256 取自各源码目录下按相对路径升序排列的 `路径 + NUL + Git blob ID + LF` 字节序列，排除打包时生成的 `_version.py`。更换版本要从新提交的 Git 文件树重算，不能单独更新包版本。

## 空场景控制对照

`--controls` 选择独立的[灯光与计时样例](../../../tests/reference/controls.json)。[采集器](controls.py)只调用固定的五个界面与计时方法，共八次。它记录方法签名、版本门槛和官方引擎实际发出的命令。动态任务 ID 按创建顺序命名，等待列表保留原顺序。对照检查布尔类型、延时的秒与分钟换算、可选消息、任务身份、结果和返回类型。它不验证墙钟耗时。按默认方式生成候选后，在单独审阅摘要后才使用 `--controls --accept <SHA256>` 更新该文件。

## 机械对照结果

三个模块依次在同一虚拟会话中加载。记录每次方法调用产生的命令、参数和状态，将易变的模块 UUID 映射为对应槽位。仅排除初始化和装载命令。另检查 C4 非法模块位置在命令入队前即被拒绝。测试不验证未经机械模型标定的空间终点。

- `result` 保留公开方法的返回值。
- `state` 读取 [Protocol Engine 中已提交的状态](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/state/modules.py#L515-L524)。热循环仪的布尔值转为 `open` 或 `closed`。振荡器锁扣采用引擎枚举。浏览器对照以此为准。
- `publicState` 单独保留 Python 属性的观测值。在本次虚拟模式下，热循环仪关盖后的属性仍报告 `open`，振荡器两次操作后的属性均为 `idle_unknown`。[这两个属性读取底层同步硬件对象](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_api/core/engine/module_core.py#L565-L567)，与虚拟执行时更新的引擎状态存在区别。读板仪的属性直接读取引擎状态。
