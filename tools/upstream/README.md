# Flex 硬件与回放格式来源

应用使用仓库中的硬件定义和三维资产。浏览器加载已有分析文件，构建及回放均无需 Python。维护上游数据时使用 Python 3.11 或更新版本、仓库锁定的 npm 依赖和 Node.js。

[来源锁](../../data/upstream.lock.json)记录 [Opentrons 10.1.0](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5) 及各文件的摘要。保留[许可证](../../public/licenses/opentrons-data/LICENSE)和[声明](../../public/licenses/opentrons-data/NOTICE)。

## 核对当前数据

在仓库根目录执行以下命令，均可离线运行。

```sh
npm run upstream:validate
python -B tests/compatibility/test_pipeline.py
python -B tests/definitions/test_hardware.py
npm test
```

[转换程序](transform/hardware.py)提取硬件型号、修订、甲板安装关系与几何锚点。校验包括本地 Schema、跨文件几何引用、机载夹板组合、模型修订及 GLB 配准来源。耗材的常用模型按[坐标记录](../../src/flex/data/spatial.json)核对版本。回放输入的格式变更可对照[分析入口](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/cli/analyze.py)、[分析响应](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/robot-server/robot_server/protocols/analysis_models.py)及[命令定义](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/commands/command_unions.py)。[动作参考](motion-visual.md)列出网格运动取舍。

## 生成候选

```sh
npm run upstream:fetch -- --version 10.1.0
npm run upstream:build
```

首次获取需要网络。缓存默认位于忽略的 `.cache/upstream`，可通过 `FLEX_UPSTREAM_CACHE` 指定。上游源码仅供读取。工具在校验缓存后，从锁定的数据和枚举声明中提取定义。单独盘点用 `npm run upstream:inventory`，单独提取用 `npm run upstream:extract`。候选产物位于缓存的 `candidate/10.1.0`，范围为 `upstream.lock.json`、`definitions/hardware.json`、`assembly/fixtures.json` 和 `kinematics/anchors.json`。

审阅候选差异和测试结果后，可用 `npm run upstream:build -- --accept <SHA256>` 写入仓库数据。使用上一步实际打印的摘要。缺件、文件摘要变化或校验失败时保留旧版。

## 比较来源版本

另行获取 `npm run upstream:fetch -- --version 9.0.0` 后，运行 `npm run upstream:diff -- --from 9.0.0 --version 10.1.0`。缓存的 `reports` 中记录硬件字段差异以及耗材、格式和机载页面等来源文件变化。新增定义、几何接触、动画时间和格式兼容性各自需要复核。版本差异报告不会自动开放新动作。
