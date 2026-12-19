# 配准与回放样例

- [analyses.json](analyses.json) 保留 11 份固定的测试分析结果，含原始软件版本、提交和每个输入的 SHA-256。数据由 [Opentrons 10.1.0 分析器](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/cli/analyze.py) 在隔离的虚拟环境中产生，供离线读取和正反向采样测试。上游[许可证](../../public/licenses/opentrons-data/LICENSE)和[声明](../../public/licenses/opentrons-data/NOTICE)随项目保留。
- [legacy-pairs.json](legacy-pairs.json) 保留 169 组模型装配配对，源自 [lab-twin-studio 的历史挂载定义](https://github.com/SGHY-IVD/lab-twin-studio/blob/8b5ae874f5c72e0be2207954cb5175b6154c7fa9/device-data/mount-rules/flex.labware.mount-rules.json)。源文件摘要和坐标约定见[配准检查](../legacy-pairs.test.mjs)。

这些样例不进入产品协议列表。
