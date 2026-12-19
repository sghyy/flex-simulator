# 三维动作与时间轴

Flex Simulator 0.12.0 读取一份已经完成的 Flex 分析 JSON，在浏览器里重建三维画面。手动配置可独立使用。应用没有脚本执行入口、网络设备驱动或上传服务。硬件和文件格式以机器人软件 10.1.0 为参考。

## 查找画面

导入后停在开场，设备和开场部件已就位。主时间轴标出准备完成、到场、转挂、松开、等待、模块操作和错误等事件。相邻事件会随可用宽度合并，点开事件组可以直接选中其中一项。列表的三种视图共用一个播放位置。

| 视图 | 用途 |
| --- | --- |
| 命令 | 保留原文件顺序与步骤号，可按名称、ID 或 #步号查找 |
| 动作片段 | 展开一条记录内的多段动作，按 Shift 和左右方向键定位前后片段 |
| 关键事件 | 查看瞬时变化，定位到显示状态切换的时刻 |

空格暂停或继续，左右方向键逐步定位，Home 和 End 跳至两端。拖动可跨过手动等待。连续播放到等待时停下。打开索引后用 Page Up 和 Page Down 翻页，按 / 搜索。Esc 先关闭索引，再退出回放。机载屏幕同步进度。

## 在 TypeScript 中检查回放

这是应用内部的三维呈现接口。以下代码只读取已有记录，时间单位为毫秒。在 Node.js 下可使用项目测试所用的 TypeScript 支持。

```ts
import { makeRecording } from './src/flex/playback/timeline.ts'
import { navigationIndex } from './src/flex/timeline/navigation.ts'

const movie = makeRecording(JSON.parse(text), 'recording.json')
const index = navigationIndex(movie)
const ms = index.segments[0]?.at ?? 0
const pose = movie.motion.sample(ms)
const modules = movie.modules.sample(ms)
const tree = movie.instances(ms)
console.log(pose.pose, modules.railLights, tree.getChildren('B1'))
```

[文件适配](../src/flex/playback/timeline.ts)识别根对象、data 或 analysis 内的完整 commands。它保留原始索引并组织轨道，使用[场景动作](../src/flex/motion/actions.ts)和[模块轨道](../src/flex/playback/modules.ts)生成视觉片段。[播放时钟](../src/flex/playback/clock.ts)只负责时间、暂停、定位和倍速。Three.js 按同一时刻设置节点、父级、显隐和材质。重复采样、倒退和跳转不重复执行先前的动作。

[动作片段](../src/flex/timeline/clip.ts)提供 duration、endState、sample(ms)、segments 和 events。片段内部时间从零开始。sequence 顺次组合并平移事件，together 对齐起点，较短片段在终态等待。命令条目中的 start、end、segments 和 events 都使用整条回放的绝对时间。同一边界显示刚开始的片段，事件保留原始来源。载具与滑台同时运动，只占一段时间。

[手动场景](../src/flex/runtime/scene.ts)和回放共用[机构动作](../src/flex/motion/controls.ts)、运动几何与投影。装拆向导管理用户确认、手部与站位。手动配置保存在 flex-static/1，播放时独占场景，临时模型和播放进度不会写入装配或历史。关闭后恢复原装配、页面、视角和关节。若恢复中断，可以再次退出。

## 对象与挂载

[实例树](../src/flex/runtime/instances.ts)使用设备坐标，毫米、Z 向上。getInstance、getParent、getChildren 查询当前关系。getAnchor、getWorldPose 和 getLocalPose 查询锚点、设备坐标和父级相对位置，返回三维平移量。模型旋转和关节姿态由专用轨道补充。getWorldPose 不包含场景中桌面的平移与旋转。

- 开场汇总可识别的硬件。后续出现的物件按原记录生效。预加载模型并不会提前创建可见实例。
- 通过文件 ID 访问模块、移液器和耗材。夹持时被搬运的根对象挂到 extension，子件保持相对位置。脱离可见区域后保留 ID，跳回出场前则不存在。枪头阵列、退头组件与读板仪盖分别见 pose.tips、pose.ejector、pose.readers。
- attach、detach、reparent、setVisibility 返回新的树。未指定位置的转挂保留设备坐标。传入新位置时子件按相同增量移动。查询结果按只读数据使用。
- 普通物件以文件中的尺寸和孔位为准，专用模型的匹配条件见[几何说明](geometry.md)。

## 时间与精度

| 标记 | 画面含义 |
| --- | --- |
| 记录时长 | 文件给出的等待或计时任务在视觉时间轴上的剩余时长 |
| 视觉时长 | 位移、速度上限、加减速曲线或模型动作的估计时长 |
| 按终点示意 | 记录不足以还原中间细节，只还原可见终点 |
| 状态变化 | 没有明确可见位移，用文字、显隐或短暂停留表示 |

[基础时长](../src/flex/motion/timing.ts)统一使用毫秒。轴位移在[路径函数](../src/flex/motion/gantry.ts)中处理，指定的正速度限制整段路径，包括竖直段。上一步的结束姿态是下一步的起点。条件归位缺少分支结果时保留当前姿态。倍速只改变观看速度。时间轴最短显示间隔为 40 毫秒。等待用户继续的实际时长不计入总长。

### 能看到什么

| 内容 | 表现范围 |
| --- | --- |
| 主机与工具 | 归位、局部收回、挂载移动、夹爪、专用枪头与退头件 |
| 移动部件 | 搬运、换父级、出入场、叠放、盖体与锁扣、滑台、振荡 |
| 指示与等待 | 轨道灯、状态灯、文字状态、计时和手动等待 |
| 有限表现 | 温度等内部变化通过提示表达，未提供流体、隐藏机构和实机接触仿真 |

### 停止与排查

无有效记录、分析未成功、首帧缺少必要几何或首条记录失败时，文件不会进入可播放状态。遇到后续未知动作、缺少后续部件定义或无法构建的片段，保留之前的画面并显示原步骤号和原因。末尾进度只覆盖可播放部分，停止标志优先于完成状态。播放只用于观察，不能得出实机路径、公差、避障或执行时间结论。

本地开发时按 Ctrl + Alt + M 可打开动作检查面板。正式网页和离线包不包含开发面板。相关测试包括 [动作与挂载](../tests/motion-api.test.mjs)、[生命周期](../tests/playback-lifecycle.test.mjs)、[索引](../tests/timeline-browser.mjs)及[浏览器恢复](../tests/playback-browser.mjs)。
