# Flex 虚拟设备运行核心

基准为 [10.1.0 固定提交](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5)，API 2.31，Command Schema 18。以下路径均相对于该提交。对照原件见 [版本锁](../../data/upstream.lock.json)。

| 官方层次与入口 | 观察到的语义 | 本地边界 |
| --- | --- | --- |
| `api/src/opentrons/cli/analyze.py:478`，`protocol_runner/create_simulating_orchestrator.py:86` | 分析给出本次输入经过的命令、设备、参数及错误 | 只接收明确的布局或已完成的硬件要求。分析记录无法覆盖未走过的分支 |
| `app/src/transformations/commands/hooks/useRequiredProtocolHardwareFromAnalysis.ts:58` | 完成分析后核对位置、身份、兼容夹板和可寻址区域。磁力块按夹板处理 | 明确区分完整布局和局部依赖。按实例身份绑定，USB 只表示连接 |
| `robot-server/robot_server/runs/run_orchestrator_store.py:386`，`protocol_runner/run_orchestrator.py:171` | 正式运行有独立上下文和运行资源。同一时间只有一个活动协调器 | 一台持久的 Flex 持有可替换的准备会话。正式开始时复检并占用设备，结束后让旧绑定失效 |
| `protocol_api/core/engine/protocol.py:738,863`，`protocol_engine/execution/equipment.py:508` | 加载对象与实际设备分开管理 | 准备阶段处理装配策略。对象方法只绑定设备，运行时解析当前会话的引用 |
| `protocol_engine/protocol_engine.py:223,287,486` | 校验排队、等待结果、停止与收尾分开 | 单前台队列，后台模拟任务有独立时钟和等待者。停止不能重新启动 |
| `protocol_engine/state/commands.py:981`，`execution/queue_worker.py:75` | 恢复、准备、运行有各自的调度条件，执行器依次消费 | 准备在启动前结束。用户等待显式恢复，未核实的故障终止会话。没有固件级修复命令 |
| `protocol_engine/execution/command_executor.py:119`，`state/state.py:363` | 执行结果附带状态变更，统一分发后供视图读取 | 计算运动计划、验证、执行、提交。临时姿态只供显示。失败不写成功终态 |
| `protocol_engine/state/tasks.py`，`execution/task_handler.py` | 后台任务有独立身份与完成状态 | 虚拟时间驱动等待和演示，未模拟材料、热学或电机反馈 |
| `protocol_engine/state/geometry.py`，`state/motion.py` | 位置查询、设备状态与执行分层 | 设备毫米、Z 向上。三维模型绑定在渲染边界转换，估计量只用于展示 |

表内缩写目录从 `api/src/opentrons/` 起算，状态与执行子目录从 `protocol_engine/` 起算。开发对照仅用固定版本的虚拟核心，浏览器不依赖 Python，不连接实机。

## 覆盖审计

运行 `node --experimental-strip-types tools/upstream/runtime-coverage.mjs report.json` 生成当前清单。对照 48 个类、408 条成员映射、112 种命令结构及 113 个命令名称。静态可见的成员只说明有虚拟接口。需要源码复核的分支保留原标记。只有列入离线参考样例并通过 `npm run upstream:compare` 的具体输入可视为已对照。其余命令保留明确的未支持状态。
