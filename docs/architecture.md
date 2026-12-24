# Flex Simulator 架构和扩展接口

## 网页入口与会话

[主菜单](../src/main.ts) 仅创建 DOM 界面并读取偏好。[协议列表](../src/app/catalogue.ts) 查询本地索引后关闭数据库连接。选择模式时，[会话入口](../src/app/session.ts) 创建一个同源 iframe，子页面动态导入 [三维应用](../src/runtime.ts)。退出时关闭设备显示、释放渲染器和上下文，再移除子页面。部署须允许同源页面嵌入，不能使用禁止所有嵌入的响应头。

| 模式 | 首次进入 | 工作范围 |
| --- | --- | --- |
| 展厅 | 主机和展厅 | 产品观察、固定机位选配、清单、出图和配置比较 |
| 实验室 | 主机、实验室与交互资源 | 第一人称、装配引导和机载校验，不创建导演 |
| 协议回放 | 选择条目后加载设备、播放器和导演 | 独立背景和布光，导演与机内镜头，退出返回协议列表 |

主菜单和暂停菜单复用[设置草稿](../src/app/controls.ts)，只有保存才应用到运行时。图形预设不会根据帧率改变。静止时按需绘制。旧单文件和开发调试入口保留直接启动路径，测试可通过开发服务器的 `?direct-scene` 访问。下文中关于场景内直接换景的说明适用于该兼容路径。

## 实验室引导与装配

网页实验室按需加载[实验室引导](../src/app/lab.ts)。选中的记录由当前会话管理，与机载协议列表同步。[检查清单](../src/ui/labChecklist.ts)读取机载接口提供的硬件检查结果，按工具和甲板分组，并列出所需的空位。向导可定位机载页面，实际的装配与启动仍由机载界面处理。

实验室在启动前检查当前装配，并在读取原文件后按同一装配重建已校验的临时投影。配置变化会使旧结果失效。独立回放沿用录制时的硬件。实验室与展厅共享浏览器装配存档，只有显式载入才会替换当前装配和工作台清单。载入使用原有装配事务和失败回滚路径。

## 展厅展示与出图

网页版展厅按需加载 [showroom](../src/ui/showroom.ts)。观察时使用轨道相机和四个机位。宽屏两侧常驻选配入口与清单，手势期间改变界面透明度和命中区域，保持同一取景范围。选配沿用装配事务、撤销栈和本地存档。进入配置时暂停自由轨道控制，按工具、机顶、甲板、清单选取预设机位。同一区域内换件不重复运镜。临时拖动以机位目标为中心，在限幅内转动，保留观察距离。松手、取消触控、失焦或视口变化时回到该机位。面板尺寸、相机偏移与图片裁剪共用 [showroomFrame](../src/ui/showroomLayout.ts)。清单从已提交装配按实例计数。

[图片导出](../src/ui/showroomPhoto.ts) 在场景完成绘制、界面开始绘制前复制当前帧，无需开启持久绘图缓冲。普通照片保留原渲染尺寸，带清单图片以 1440 像素宽排版。仅生成本地 PNG，图片不包含可再次导入的装配信息。

## 一次回放经过哪些层

```text
协议库 / 文件选择 / 拖入
  → 读取记录、确认可以解释的范围、整理装配
  → 解释每条记录的含义、对象 ID 和目标
  → Motion API 生成动作片段，模块和液量轨道记录变化
  → 时间轴编排片段和事件
  → 播放器按绝对时间采样
       ├─ 实例树、设备状态及语义查询 → 时间轴、机载显示、报告
       └─ Three.js 场景投影 → 当前画面的定位、选中、镜头和标签
```

| 要修改的行为 | 入口 | 约束 |
| --- | --- | --- |
| 文件字段、兼容性和停止原因 | [读取](../src/flex/playback/source.ts)、[连续性](../src/flex/playback/continuity.ts)、[布局](../src/flex/playback/layout.ts) | 保留可确定的前段和第一个停止原因。预载模型不代表它已经出现在画面中 |
| 一条记录的含义 | [语义](../src/flex/playback/semantics.ts)、[动作转换](../src/flex/playback/motion.ts)、[模块转换](../src/flex/playback/modules.ts) | 文件字段和人工移交策略在这里解释。给下层传对象、目标、方式和数值 |
| 位置、父子关系和挂载 | [装配](../src/flex/runtime/scene.ts)、[定位](../src/flex/runtime/placement.ts)、[实例树](../src/flex/runtime/instances.ts) | 用户装配由 SceneController 持有。回放只在临时实例树中体现到场、转挂和离场 |
| 机械轨迹和持续时间 | [Motion API](../src/flex/motion/actions.ts)、[动作类型](../src/flex/motion/types.ts)、[机械控制](../src/flex/motion/controls.ts)、[时间参数](../src/flex/motion/timing.ts) | 接受已解释的动作。输出可以按时间采样的片段，不读取原文件或操作网格 |
| 组合片段、等待、事件、状态 | [片段](../src/flex/timeline/clip.ts)、[编排](../src/flex/playback/timeline.ts)、[液量取样](../src/flex/playback/liquidSampling.ts) | 记录中的命令、时间片段和瞬时事件有不同的边界。暂停、拖动和倍速共用同一份记录 |
| 文件和播放控制 | [文件入口](../src/flex/playback/fileControls.ts)、[播放器](../src/flex/playback/player.ts)、[时钟](../src/flex/playback/clock.ts)、[场景接管](../src/flex/playback/stage.ts) | 浏览器事件、播放位置、临时装配的生命周期各有一个归属。恢复失败保留退出重试 |
| 导航和页面 | [导航索引](../src/flex/timeline/navigation.ts)、[回放界面](../src/ui/playbackPanel.ts)、[界面类型](../src/ui/hudTypes.ts) | 交互委托给播放器。过滤、分组、显示语言和标注开关不得改变时间轴 |
| 网格、光照和材质 | [动作投影](../src/flex/playback/motionView.ts)、[模块投影](../src/flex/playback/modulesView.ts)、[临时材质](../src/flex/visual/surfaceLayers.ts) | 处理当前画面的姿态和显示。保留共享原材质与资源所有权 |

手动安装继续由机载页面、装配和安装会话决定。安装分镜、人物和相机可以随体验打磨，不能作为记录分析器或改变回放的提交时机。应用只展示已有分析结果，不运行用户脚本，也没有设备控制服务。

## 设备、环境与输入

[机载应用](../src/flex/display/onboardApp.ts)持有导航、偏好、休眠和操作权限。[页面绘制](../src/flex/display/onboardRenderer.ts)与[屏幕输入](../src/flex/display/screen.ts)复用同一份页面状态和 1024 × 600 画布。[屏幕表面](../src/flex/visual/screenSurface.ts)负责纹理刷新与命中坐标。主入口创建一次应用，换景时只更新操作权限，不重建页面。网页展厅与独立播放器只展示机载屏，交互、装拆与维护引导留给实验室。

[交互权限](../src/ui/interaction.ts)区分设备活动与输入归属。独立播放器由导演控制观察，收起控制仍保留选中的机位。回放期间锁定装配写入。旧版直接入口在收起播放器后可恢复各环境的交互。浏览器鼠标接管单独判断。

在旧版直接入口切换环境时，[场景](../src/world/studio.ts)和[台面](../src/world/bench.ts)先准备资源，继续绘制原环境。目标台面根据当前显示的装配和用户的库存布置。准备完成后在同一帧切换，保留同一时钟、机身与屏幕。准备失败保留原环境。退出回放时在当前环境恢复用户装配。

[手机放大](../src/ui/displayZoom.ts)只在机载屏可读、可见且允许使用时出现。弹窗挂接原画布，关闭时解除挂接。机载应用继续处理按键、列表和对话框。手势变换由[触控映射](../src/ui/zoomGlass.ts)换回屏幕逻辑坐标。旋屏和失焦撤销未提交的手势。

[入场镜头](../src/world/arrival.ts)在绘制前对视点叠加短时偏移，随后恢复位置和姿态。普通入场限制单帧时间增量，避免冷启动卡顿跳过动作。回放换景按实际经过时间交接，遇到人工等待立即结束。用户书签、走位、视场角和回放时钟都不写入这段偏移。

## 设备灯光和金属表面

- [人工干预解析](../src/flex/playback/interventions.ts)提供需要提示的模块身份。播放器区分操作者暂停与拖动中临时停帧，[灯光时钟](../src/flex/visual/indicatorClock.ts)只驱动正在变化的发光面，灯效结束后取消连续刷新。
- [示意温度](../src/flex/playback/thermalDisplay.ts)按模块和回放时刻查询。暂停冻结读数，重新定位从同一条轨迹取样。没有记录支持的温度程序不生成额外动作。
- [加工铝表面](../src/flex/visual/machinedAlloy.ts)限定在热循环仪座和列明的热控适配器。保留原法线与粗糙度贴图，复用甲板投影的遮挡数据。适配器的独立钢件和非热控附件保留原有分区。

## 协议库与机载呈现

[本地库](../src/flex/playback/library.ts)保留原件和轻量列表摘要。打开详情时按文件身份读取展示数据，旧条目从原件恢复。列表不保存参数值。详情用参数定义、默认值和范围，准备页只读显示本次分析采用的值。[配置核对](../src/flex/playback/requirements.ts)只核对协议用到的工具和区域，计入后续目的地及跨位占用。独立的完整布局比较仍检查双方差异。设置中的临时配置只在当前会话生效，协议库的单次选择不改全局偏好。

[机载屏](../src/flex/display/onboardReplay.ts)通过 [OnboardPlayback](../src/flex/display/onboardPort.ts) 读取同一回放会话。详情页读初始甲板。移交提示读本步开始时的甲板和目标。三维画面读当前设备时刻。三个视图共用实例身份。机载进度以步骤为单位，外层按设备时长显示百分比。

| 回放事件 | 机载显示 | 时间处理 |
| --- | --- | --- |
| 点击暂停 | 运行页切换状态 | 停在当前设备时刻 |
| 脚本暂停、需确认的移交、需要人工确认的堆栈事件 | 显示对应的确认弹窗 | 到达边界才停下。人工等待的现实时间独立计量 |
| 定时等待 | 显示原记录的时长和消息 | 保持设备时长，外层允许跳至本次等待结束 |
| 无需确认的移交和库存记录 | 正常显示步骤 | 自动推进 |

设计依据为 Opentrons 10.1.0 的[只读参数页](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/app/src/organisms/ODD/ProtocolSetup/ProtocolSetupParameters/ViewOnlyParameters.tsx)和[机载干预界面](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5/app/src/organisms/InterventionModal)。本应用显示已保存的记录，只提供离线体验。

## 环境、观察方式和时间

展厅与实验室决定空间。观察方式由当前输入归属确定。展厅允许轨道观察，实验室允许第一人称，两边共用机载应用。外层预览默认进入自动导演，机载启动保留当前观察视角。进入播放器前保存观察姿态、清除输入，退出观察时恢复姿态。只有结束会话才恢复原装配。

[播放控制台](../src/ui/replayControls.ts)拥有调速、定位、倒放和循环权限。[观察机位](../src/world/replayDirector.ts)接收只读帧，采用场景时间平滑跟随。[空间信息](../src/world/replayLabel.ts)在场景后、界面前绘制。独立回放保留循环和方向，旧版直接入口切回环境时停止跟踪和标注、恢复正向时间并清除循环。操作者的位置独立于设备时间。

## 语义和动作如何分工

以一次画面中的物件转移为例。读取层找出来源、去向和人工等待语义。动作转换层把目标转换为本地挂载描述。Motion API 收到 `Transfer`，其中 `via` 为 `manual` 或 `gripper`。是否要暂停由时间轴记录，动作层只生成相应的轨迹、转挂和释放阶段。相机读取当前对象，材质层展示移交或提示。改变标签和过渡样式不改变实例的父级。

片段内的 `sample(ms)` 使用相对毫秒。整条记录、时钟和下文接口使用绝对毫秒。事件时刻应直接传给 `player.jump(at)`。先算百分比再乘回总时长可能落在前一帧。正向连续播放会在规定的等待点停住。倒放按时间采样，循环越界视作定位，不派发跨越整段的历史事件。直接定位只还原所需画面。

## 供新功能使用的只读接口

从现有播放器取得 [player.presentation](../src/flex/playback/observers.ts)。新镜头、标签、音效和观察工具只接收这个对象及各自需要的视图资源。接管前、退出后 `port.query` 为 `undefined`。每次导入会建立一份新的 [ReplayQuery](../src/flex/playback/query.ts)，跨文件不可复用选中 ID 或缓存的查询对象。

| 接口 | 结果与用途 |
| --- | --- |
| `getCurrentAction(ms?)`、`getAction(step)` | 当前动作或指定步骤的只读说明，含步骤号、类型、双语标题、主对象、操作对象、位置名、时间区间、等待和停止信息。步骤号从 1 开始。事件恰好落在下一步开始时按事件自己的 step 取原步骤 |
| `getCurrentPhase(ms?)`、`getActiveObjects(ms?)` | 当前动作分段和相关文件 ID。没有可定位目标时允许为空 |
| `getUpcomingEvents(count?, ms?)`、`eventsBetween(fromMs, toMs)` | 默认取未来三项。后者返回前开后闭区间内的全部事件，同一毫秒可有多项 |
| `getDiagnostics(ms?)` | 在给定时间有效的异常及依据。时间轴的历史标记和完整报告仍可独立查看 |
| `getHardwarePart(slot)`、`getCurrentState(ms?)`、`getModule(id, ms?)` | 静态硬件型号、运动和灯光快照、指定模块的独立状态。静态硬件表排除预载的活动物件 |
| `getLiquid(id, well, ms?)`、`getTipLayers(side, mouth, ms?)` | 已有画面的液量示意和分段快照。缺失值保持未知 |
| `spaceAt(ms?)` | 当前或指定时间的只读空间快照，可在没有画布的环境中使用 |
| `port.locate(id, well?)` | 当前画面中的世界坐标，用于镜头和锚定标签。隐藏、离场、无几何依据时返回 undefined |
| `port.highlight(id?)` | 请求一个选中对象。省略或找不到 ID 会清除选中。只修改当前临时画面的选中效果 |
| `port.observe(listener)` | 订阅当前和后续回放，返回取消订阅函数。已经打开文件时立即收到一次 snapshot |

### 两种位置分别用于什么

[空间快照](../src/flex/runtime/space.ts)来自 `scene.space()`、`scene.inspection().space()` 或 `query.spaceAt(ms)`。设备坐标以毫米计、Z 向上。`ids()`、`getInstance`、`getParent`、`getChildren` 查身份和挂载。`getWorldPose` 是设备内的绝对位置，`getLocalPose` 是相对父级的位置。`getWell(id,name)` 返回孔底、孔口和深度。`getAnchor(id,name?)`、`getBounds(id)` 在有依据时提供锚点和范围。保留的快照不会被后来的拖动改写。

[画面定位](../src/flex/visual/target.ts)以米计、Y 向上。它使用已经投影的模型，包含画面上的人工抬升等临时偏移。有孔名时取孔口，否则取物件几何中心或硬件自身可见网格的包围盒中心。这个结果不代表通过了视锥或遮挡检测。也不能用它反写设备坐标。

### 订阅画面和一次性事件

```ts
import type { ReplayPresentation } from '../src/flex/playback/observers.ts'

function attach(port: ReplayPresentation, caption: (text: string) => void) {
  return port.observe(frame => {
    if (frame.reason === 'exit' || frame.reason === 'error') {
      caption('')
      return
    }
    caption(frame.phase?.label ?? frame.action.label)
    for (const event of frame.events) {
      const owner = frame.query.getAction(event.step)
      console.debug(owner?.id, event.kind, event.startMs)
    }
  })
}
```

画面应用后发布帧通知。`tick` 只有向前越过事件时才携带它们。初次订阅、导入、调速、暂停、继续、拖动、刷新和退出均不补播声音。零时刻的开场用 `mount` 处理。等待、跳转和倒拖后按当前帧重建画面。订阅回调同步执行，避免长任务。同步抛错的订阅会被隔离并移除。调用方负责在界面关闭时取消订阅并释放自己的标签、声音等资源。

## 开发验证

运行 `npm run dev` 后在地址后附加 `?replayDemo=1`。在展厅导入已有回放，定位到有目标的步骤，可观察当前目标的跟随、标签和选中效果。[示例](../src/dev/replayDemo.ts)可以通过控制台的 `flexDebug.replayDemo.configure({follow:false, label:true, highlight:false})` 独立调整三项效果。`flexDebug.replayDemo.enable(false)` 关闭示例并恢复视角。示例使用立即定位来检验坐标，正式网页与离线包不含该工具。

- `npm test` 先检查导入方向、循环和越层访问，再运行无画布测试。单独检查可用 `npm run audit:architecture -- --out graph.json`。检查器对静态源码生效，不能证明所有动态语义都正确。
- `npm run test:release-ui` 覆盖入场、横竖屏控件、机载屏放大、手势与灯效。
- `npm run test:experience` 覆盖正式库、双端控制、摄像机和触控。
- `npm run test:presentation` 在 Chrome 中检查跟随、反向跳转、单独开关、事件和退出恢复。`npm run test:playback`、`npm run test:timeline`、`npm run test:inspector` 覆盖文件操作、索引和开发面板。
- 对本地保留的同一批记录，先用 `npm run audit:equivalence -- --manifest list.json --out baseline.json` 保存旧版签名。修改后指定另一输出文件并加 `--against baseline.json`。签名包括命令、片段、事件、报告及各取样时刻的挂载和设备状态，排除导入时随机产生的模型 ID。
- `npm run audit:release -- --help` 列出批量回归需要的本地材料。完整检查还需已保存的分析、独立预期、基线和指定版本的参考数据模型环境。它们不属于应用运行依赖。

## 后续开发如何选入口

- [独立回放](../src/app/replay.ts)只在网页回放会话载入。它使用[程序化背景与环境贴图](../src/world/replaySet.ts)，跳过两套房间的 HDR、展台陈设和台外布线。底层沿用设备的展示坐标系。播放器直接修改回放模式的预设，保留回放帧率上限，写入时合并已保存的其他设置。
- [模式设置](../src/graphics/modes.ts)将三组固定参数与共享常规偏好一并导出为 `flex-settings/2`。旧版全局设置分配给三组，再应用旧回放档位。只有当前模式连接渲染器，其余配置在内存中编辑。直接场景入口继续使用原有的单组设置。
- [加载界面](../src/app/scenes.ts)与主菜单共用带内容指纹的 WebP 首图。等待期间每 5 秒低优先级请求当前模式的下一张图，复用预取的网络条件判断。图片解码完成才淡入。失败时保持原图，页面隐藏时暂停，场景就绪或加载失败时停止计时，进入场景后移除图片。各模式按渲染器启动、资源加载、装配、环境准备、首帧与回放准备、入场六个阶段报告状态。只对已知总量的任务计算百分比。镜头动画与提示计时均不阻塞资源请求。
- [机内摄像头](../src/flex/visual/deckPreview.ts)与机载预览从同一模型读取镜片和瞳孔中心。导演在进出机内视角时直接切镜头，沿用主渲染通道。隐藏控制仍由导演持有相机。
- 导演模式从当前动作和后续事件选择焦点，使用画面定位驱动相机。摄影策略独立管理，不改变回放时间。
- UI 和三维信息使用同一查询对象。原始字段新增含义时，先在语义层解释，再决定是否公开新的只读字段。
- 更换外观时修改基础材质配方。短暂选中、透视、移交渐隐、异常遮罩通过临时材质层组合，避免多个功能各自恢复同一材质。
- 做性能优化时分开量取文件整理、片段取样、网格更新和实际绘制。用同一输入和时刻对照正确性，另做同机位帧时间测量。静止画面保持按需绘制。

### 内置记录的加载

[目录](../src/flex/playback/builtins.ts)提供三个预先计算的条目，主菜单、实验室引导与机载屏共享同一份清单。每条记录独立打包为带指纹的动态模块。首次打开详情或播放时才加载对应数据，使用独立副本构建时间轴。IndexedDB 只保存每条内置记录最近使用的时间。用户导入的原始记录和本机装配仍沿用原存储结构。来源和近似模型数量见[第三方说明](../THIRD_PARTY_NOTICES.md#protocol-library)。

### 模块内部空间与交接

[堆栈库存](../src/flex/runtime/hopper.ts)作为可选的硬件实例属性，随装配事务保存和撤销。第 3 列是安装位，第 4 列独立承载托板耗材。手动配置使用匹配版本的耗材、层间重叠和硬件定义中的高度限制。未配置库存的旧文件仍能打开。

[展厅位置](../src/ui/showroomSeats.ts)把共享底板映射为第 3 列和第 4 列两个选配入口，层级地址仅用于界面和清单。组合由[共享安装位](../src/flex/runtime/sharedFixtures.ts)根据硬件定义匹配。编辑先生成并校验一份候选装配，再按用户所见的位置比较实际移除项。确认和撤销都以整份装配为单位。存档继续使用物理地址。

同一实例的位置、外侧设备和库存保持不变时，展厅可以按[模块资源清单](../src/flex/visual/modules.ts)的差异准备底板及附件，提交时才替换节点。未变化的塔身、门、托板、侧板和仓内实例沿用原对象。实验室安装动画及回放继续按原有事务准备模型。

回放按文件产生的实例 ID 更新[模块时间轨](../src/flex/playback/modules.ts)。在库存中的物件保持 offDeck，投影阶段将其显示在仓内，抓手只能从记录指定的交接位置取件。仅有数量时保留读数，不虚构耗材身份。[共享动作投影](../src/flex/visual/stacker.ts)读取已登记的 GLB 关节和基准点。门槛、升降与支爪时序供视觉展示，外部托板沿用硬件定义。展厅演示只移动模型，结束时还原，不更改库存或回放时间。
