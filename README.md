# Flex Simulator

> **1.0 compatibility baseline** · Back up original files before switching from 0.x. Settings may start at defaults. Migration of older profiles is not guaranteed.
>
> **兼容性从 1.0 开始**　从 0.x 切换前请备份原始文件。设置可能恢复为默认值，旧版资料不保证自动迁移。

**[Open in English](https://sghyy.github.io/flex-simulator/)** · **[国内站 · 简体中文](https://flex.qpcr.online/)** · [Windows x64](https://github.com/sghyy/flex-simulator/releases/latest) · [Release notes](CHANGELOG.md) · [中文说明](#中文说明) · [使用与开发指南](docs/guide.zh-CN.md)

Explore a virtual Opentrons Flex, arrange a deck and replay a recorded analysis in your browser. Source version **1.1.0** uses Flex robot software 10.1.0 as its reference. Use a desktop browser with WebGL 2 and hardware acceleration enabled.

![Flex Simulator showroom / 展厅整机预览](public/models/local/gallery-cover.webp)

Web updates can ship between desktop releases. Windows checks only stable desktop releases and can skip intermediate web versions. Check **About** for the running version.
网页可先行更新，桌面端只检查正式桌面版，可跳过中间的网页版本。请在「关于」确认运行版本。

## Windows desktop

For an installation wizard in Simplified Chinese choose **-zh-CN.msi**. The other MSI uses English. Both install the same app.

[Desktop releases](https://github.com/sghyy/flex-simulator/releases) · Starting with 1.0, Windows x64 downloads are MSI installers. Close the app before upgrading. Choose a folder in the wizard. The desktop shortcut is selected by default.

**Windows packages are unsigned.** [Code signing policy](docs/code-signing.md) · [Privacy policy](docs/privacy.md)

The [desktop application](app-shell/README.md) bundles its own Python runtime and the Opentrons 10.1.0 analyzer. Choose **Protocol Replay → Import Python protocol** to select a trusted .py file. Review the parameters, analyze any changes and choose **Save only** or **Save and replay**. The web builds continue to import completed JSON records. Desktop analysis executes Python with your account permissions. Only open files from a trusted source.

**Compatibility** · The bundled Opentrons 10.1.0 desktop analyzer accepts Flex protocols up to **API Level 2.31**. [3D replay coverage](docs/replay-coverage.md) varies by command. Vacuum Module playback reports pump and vent states. It does not predict physical pressure or validate every dock movement.

**Desktop updates** · Choose **About → Check for updates** to compare with the latest stable GitHub release. Optional startup checks run at most once a day. You choose whether to open the release page. Under **Run parameters → Custom labware**, you can attach several local definition JSON files. Missing definitions reported during analysis appear here, with their names, namespaces and versions. Built-in and embedded definitions require no extra files.

## Try it in the browser

Choose a mode from the main menu to load its 3D assets. **Esc** or **☰** opens the pause menu. Save changes before returning to the launcher.

1. In **Showroom**, wide screens keep component shortcuts and a live parts list beside the instrument. Drag or zoom to hide the controls temporarily. Select **Configure** or press **C** to edit. Under **Finish**, switch between Opentrons Flex and a Millipore® AAW™ visualization. The finish travels with saved and exported layouts. It applies only in the showroom. The 96-channel head retains its original finish. The camera frames each section. Drag to inspect another angle and release to return. The 3D model updates after each selection. On the deck, choose a module to see compatible items for the next layer. Select a numbered layer to edit it. Choose **Summary** to save your layout, export JSON or preview a PNG with the installed parts and quantities. Choose **Done** to orbit, zoom or switch views. **Photo** opens a preview of the current view. Zoom in, add a parts list or download the PNG. Compatible phones also offer system sharing.
2. Open **Laboratory → Lab guide** and select **Flex · Universal Lab Demo**. Follow the device prompts to match the listed instruments and deck modules. Reopen the guide, choose **Review setup**, then start the simulation on the device display. To bring in a saved showroom layout, choose **☰ → Load saved layout**. Walk with **WASD** and press **4** to inspect the touchscreen.
3. For a replay without a file, open **Protocol Replay → Flex · Universal Lab Demo → Start replay**. Press **Space** to play or pause. Drag along the timeline to inspect a step. Select **Onboard** for a fixed view from the camera inside the simulated Flex. Open the camera menu for **Top**, **Front**, **Left side** or **Right side**. These fixed views cut away the near side of the enclosure. **3D labels** start on and can be turned off in the camera menu. **H** temporarily hides labels and controls without switching cameras. Choose quality next to playback speed. The browser remembers this preset for replay alone.
4. **Settings → Graphics** offers four fixed presets and advanced controls. Each mode remembers its own graphics settings. Showroom starts at Ultra (30 FPS), Laboratory at High (60 FPS) and Protocol Replay at Balanced (30 FPS). These are caps. The player uses the replay preset from Settings unless a recording has its own override. **General → FPS meter** offers Off, Simple and Detailed. Select **Save settings** to keep your preferences. The meter shows FPS and average frame interval in milliseconds. A dash means the scene is idle or still collecting frames.

**Auto camera** · Auto frames the moving part and its destination together when both can be located. It looks ahead and changes angle only for a sustained visibility gain during playback. Auto holds a closer view through fine movements and short pauses. A localized alert brings the main camera closer even on narrow screens. Open the camera selector for **Playback controls** to change views, switch labels and highlighting, or set an A–B loop. The top bar has a separate fullscreen button. In the desktop app, **F11** also toggles fullscreen. Related steps can share a headline. The timeline keeps each original step and accepts the original command name in search. With **3D labels** and scene diagnostics enabled, a second overhead view can appear for a localized warning or error when there is room. Hide labels or select a manual view to dismiss it. Visibility estimates use bounding boxes and can miss partial obstructions.

**Flex Stacker on the web** · In **Showroom → Configure → Deck**, select **A4–D4** to add a Stacker or staging area. Choose the adjacent position in column 3 for a magnetic block or **D3** for a waste chute. The simulator fits the matching plate automatically. If an edit would remove other parts or inventory, review the list before confirming. **Undo** restores the whole change. Select the Stacker to choose a labware type in **Stacker inventory**. The hopper holds one type at a time. A full set of six lidded tip racks leaves the column 4 shuttle separate. With the shuttle empty, **Preview transfer** demonstrates the motion and restores the layout. Use **Doors** in the overview to inspect the front window and each tower. Saved layouts and exported lists include the hopper contents.

**Onboard camera** · In Showroom, choose **Onboard** or press **5**. Enable the virtual camera on first use. **Camera settings** shares zoom, brightness, contrast, saturation and usage preferences with the Laboratory touchscreen and the Replay viewer on the same site or desktop profile. **Photo** exports the 16∶9 view without controls. Press **5** again to return.

The GitHub Pages build starts in English and the CloudBase build in Simplified Chinese. Switch languages on the main menu or select **Settings → General → Language → Browser**. Each site remembers its own preference.

Hover or focus a mode to preview it. Selecting a scene requests fullscreen when supported. To opt out, turn off **Settings → General → Fullscreen on launch**. You can also switch from the pause menu. If fullscreen is unavailable, the scene opens in the current window.

**Built-in recordings** come from the [Opentrons Protocol Library](https://library.opentrons.com/). Try **Universal Lab Demo** for gripper and module motion, **KAPA** for library quantification or **Pierce** for a protein assay. Two short equipment demos show partial tip pickup and plate reader motion. Open **Protocol Replay → Official library** to choose from 64 prepared replays. 63 play to the end. **IDT xGen EZ 48x** stops at the first failed event in its published analysis (step 1,365). Quick access shows five starters, your imports and recently viewed recordings. On a phone, tap a row to open its settings. **Back to list** keeps your search and position. Open **＋ Import** for file options and the Windows download link. Browsing, filtering and changing materials load no analysis files. Start replay to load just the selected recording. Some items use approximate geometry. These are visual replays with generic liquid labels. See [sources and adaptations](THIRD_PARTY_NOTICES.md#protocol-library).

**Before playback** choose Original for surface details, White for shape, Studio clay for soft shading or Flat colors for simpler lighting. Each built-in recording has a still captured from its replay. Imports share a sample image. The four material thumbnails use one reference scene for comparison. Turn off transparency to tint mounted tips by liquid color. You can save a separate look and quality for each recording. Change speed and quality in the player, or return to the library for materials and transparency.

The menu loads one cover per mode. During longer waits, two more views of the selected mode can fade in. The scene opens as soon as it is ready. The percentage tracks the current download. Scene setup and drawing use a stage indicator. Choose the back arrow to cancel, or enable reduced motion in your system to skip camera moves and image changes.

## Get a protocol analysis JSON

The player reads a completed Flex analysis with command results. You only need Python if you want to generate this file yourself. If you already have one, skip to step 3.

**1. Prepare a file.** Install [Python 3.12](https://www.python.org/downloads/) on your computer. Create an empty folder and open a terminal there. Save the example below as plain text named `flex_demo.py`. This checks the import with a comment and a two-second pause. Use the built-in showcase to see movement.

```python
requirements = {"robotType": "Flex", "apiLevel": "2.20"}
metadata = {"protocolName": "Flex replay check"}

def run(protocol):
    protocol.comment("Flex replay check")
    protocol.delay(seconds=2)
```

**2. Generate the file locally.** Use the commands for your system. The first two commands create an isolated environment and install the [Opentrons package](https://pypi.org/project/opentrons/10.1.0/). For subsequent analyses in this folder, repeat only the last command. You can substitute your own trusted Flex Python file for `flex_demo.py`. Analysis executes Python locally, so only use scripts you trust.

In the desktop library, choose **Export analysis JSON** under a saved Python analysis to share that exact result. Check metadata and parameter values before sharing. Both editions can import it. In the web library, open **Import Python protocol → Generate JSON in Windows CMD** to copy setup and analysis commands for a trusted file named `protocol.py`.

#### Windows PowerShell

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install opentrons==10.1.0
.\.venv\Scripts\python.exe -m opentrons.cli analyze --check --json-output analysis.json flex_demo.py
```

#### macOS and Linux

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install opentrons==10.1.0
.venv/bin/python -m opentrons.cli analyze --check --json-output analysis.json flex_demo.py
```

**3. Import and replay.** After the command succeeds, open the [simulator](https://sghyy.github.io/flex-simulator/). Choose **Protocol Replay → Import analysis JSON**, select `analysis.json`, click **Start replay**, then press **Space**. The demo appears as **Flex replay check**. Imported recordings are also listed in the lab on this site.

If analysis fails, check the terminal error before importing. A successful export from this version contains `"result": "ok"` and a nonempty `commands` array. The plain-text log from `opentrons_simulate`, a Python source file, an unprocessed design and the viewer’s exported report cannot be used as analysis files.

Imported records stay in this browser, normally in IndexedDB. Clearing site data removes local copies. Keep the original file. This independent visualization does not connect to a robot or validate real-world timing, clearances or safety.

## 中文说明

简体中文安装向导请选择 **-zh-CN.msi**，英文向导请选择 **-x64.msi**。应用内语言可单独切换。

[桌面版发布页](https://github.com/sghyy/flex-simulator/releases) · 从 1.0 起，Windows x64 只发布 MSI 安装包。升级前请退出程序，可在向导中选择安装目录。桌面快捷方式默认选中，可取消。

**Windows 发行包尚未签名。** [代码签名政策](docs/code-signing.md) · [隐私说明](docs/privacy.md)

[桌面版](app-shell/README.md) 自带 Python 和 Opentrons 10.1.0 分析器。在「协议回放 → 导入 Python 协议」选择可信的 .py 文件，查看运行参数，修改后重新分析，选择「仅保存」或「保存并回放」。网页仍导入已完成的分析 JSON。桌面分析会以当前用户权限运行脚本，请确认来源可信。

**兼容范围**　桌面版随附 Opentrons 10.1.0，Flex 协议分析最高支持 **API Level 2.31**。[三维回放按命令区分](docs/replay-coverage.md)。真空模块目前展示泵和通气阀状态，不预测实际压力，停靠动作尚未逐项验证。

**桌面更新**　从「关于 → 检查更新」手动查询 GitHub 正式版，也可开启每日启动检查，按需打开发布页。导入时，「运行参数 → 自定义耗材」可一次选择多个定义 JSON。分析器报告缺失时会列出命名空间、名称和版本。已内置或已内嵌的定义无需另选。

**[国内站](https://flex.qpcr.online/)** · [国际站](https://sghyy.github.io/flex-simulator/) · [版本记录](CHANGELOG.md) · [完整使用与开发指南](docs/guide.zh-CN.md)

Flex Simulator 是可以在浏览器里搭配 Opentrons Flex 硬件、查看装配和回放分析记录的三维模拟器。源码版本 **1.1.0** 参考 Flex 机器人软件 10.1.0。建议使用开启硬件加速、支持 WebGL 2 的桌面浏览器。

从主菜单选择模式后，模拟器会加载对应的三维资源。按 **Esc** 或点 **☰** 暂停，返回主菜单前请保存更改。

- **界面语言**　GitHub Pages 版首次默认英文，腾讯云 CloudBase 版首次默认简体中文。主菜单可切换语言，设置里也可以选择跟随浏览器。两站分别记住偏好，设备语言默认跟随界面，也能单独设置。
- **展厅配置**　宽屏两侧常驻选配入口和清单，拖动或缩放时自动隐去。点「开始配置」或按 **C**，在「外观」中切换 Opentrons Flex 和 Millipore® AAW™ 模拟涂装。外观随配置保存和导出，仅在展厅生效。96 通道移液器保留 Flex 原色。镜头跟随选配区域，拖动可临时查看其他角度，松手复位。选择工具或甲板配件后实时显示装配。放置模块后自动显示上层可选的适配器或耗材，点层级编号即可逐层编辑。打开「清单」保存方案、导出 JSON 或预览带配置和数量的整机图。点「完成」后可环绕、缩放和切换机位。点「拍照」预览当前视角，可放大、附上配置清单或下载 PNG。支持文件分享的手机可调出系统分享菜单。
- **网页版堆栈**　在「展厅 → 开始配置 → 甲板」中点 **A4–D4** 安装堆栈或扩展板。点同行第 3 列可加磁力块，**D3** 还可加废料槽，底板会自动匹配。若操作会额外移除其他部件或库存，确认前可以查看清单。点「撤销」可一次恢复整组配置。选中堆栈后，在「堆栈库存」里选择一种耗材和数量。仓内可放 6 盒带盖枪头，第 4 列托板独立计数。托板为空时可点「演示取放」，结束后自动复位。整机视图的「舱门」可以开关前窗及各仓门。保存配置和导出清单均包含仓内耗材。
- **机内摄像头**　在展厅点「机内摄像头」或按 **5**，首次使用时启用。图像和使用偏好与实验室机载屏、回放播放器共用，保存在当前站点或桌面应用内。「拍照」导出不含界面的 16∶9 图片。再按 **5** 返回。
- **实验室**　打开「实验室 → 实验室引导」，选择 **Flex · Universal Lab Demo**。按清单跟随机载向导完成工具和甲板装配，回到引导点「查看运行准备」，在机载屏上启动模拟。也可以从「☰ → 载入保存的装配」接续展厅存档。用 **WASD** 走动，按 **4** 查看机载屏。
- **观看回放**　打开「协议回放 → Flex · Universal Lab Demo → 开始回放」。空格播放或暂停，拖动时间轴查看步骤。点顶部「机内摄像头」切到机内固定视角，展开机位菜单可选顶视图、正视图、左视图或右视图，透过外壳观察内部。空间信息默认开启，在播放控制台可关闭。按 H 临时隐藏标签和控制栏，保留当前机位。时间轴旁可选倍速和画质，回放画质单独记忆。体验内置演示无需安装 Python。
- **设置**　在「图形」中选择固定档位或高级选项，三个模式分别保存画质和帧率上限。展厅默认极致 30 FPS，实验室高 60 FPS，协议回放均衡 30 FPS。未单独设置的协议使用设置中心的回放画质。「常规」提供关闭、简洁和详细三种帧率显示。默认显示 FPS 和平均帧间隔，单位为毫秒。静止或样本不足时显示横线。修改后点「保存设置」可在下次访问时恢复偏好。

在主菜单悬停或用键盘聚焦可预览对应模式。选择场景时会尝试全屏。可在「设置 → 常规」关闭自动全屏，或在暂停菜单手动切换。浏览器未允许全屏时仍可在窗口内使用。

**自动导演**　能定位移动部件和目标时，自动导演会预判运动方向，尽量让两者同框。播放中只有其他角度持续更清楚时才换机位。精细动作和短暂停顿之间会保持近景。能定位的异常会让主镜头靠近，窄屏也能看到。点击顶部机位打开「播放控制台」，可切换机位、空间信息和高亮，或设置 A–B 循环。顶部另有全屏按钮，桌面版也可按 **F11** 切换全屏。相关步骤可共用动作标题，时间轴保留每个原始步骤，仍可用原指令名搜索。开启空间信息和场景差异提示后，遇到能定位的警告或错误，画面有足够空间时会出现俯视近景。关闭空间信息或手动选机位即可收起。遮挡判断基于包围盒，可能漏掉局部遮挡。

**回放准备**　原始材质保留表面细节，白模便于看结构，灰模棚灯以柔和明暗突出动作，简约色块减少光照计算。每条内置协议的背景取自该协议的回放画面。导入的记录共用一张示例图，四种材质缩略图使用同一场景，方便比较。关闭透明效果时，已装枪头以颜色表示液体。可为单个协议保存材质、透明效果和画质。播放中可以调画质与倍速，更换材质或透明效果需返回协议库。

**内置回放**取自 [Opentrons Protocol Library](https://library.opentrons.com/)。想看夹爪搬运和模块联动，可以选 **Universal Lab Demo**。另外两条是 **KAPA 文库定量**和 **Pierce BCA 蛋白定量**。还可以看部分取枪头和读板模块两个短演示。在「协议回放 → 官方目录」可打开 64 条预先准备好的回放。63 条可以播到结束。**IDT xGen EZ 48x** 的原始分析在第 1365 步首次记录失败，仅可回放此前的有效片段。「快捷访问」展示 5 条常用演示、本机导入和最近看过的记录。手机端点选协议后进入准备页，「返回列表」保留搜索条件和浏览位置。点右上角「＋ 导入」可选择文件或查看 Windows 桌面版下载入口。浏览、筛选、切换材质都不会加载分析文件，点击「开始回放」时才加载对应记录。画面使用通用液体标签，部分耗材采用近似模型。见[来源与改动](THIRD_PARTY_NOTICES.md#protocol-library)。

主菜单为每个模式加载一张封面。等待时可淡入当前模式的另外两个画面，准备好即可进入。选择模式后，加载页按阶段显示进度，百分比只代表当前下载任务。点左上角箭头可返回菜单，在系统中开启「减少动态效果」可跳过换景和入场运镜。

### 获取协议分析结果

已有完整的 Flex 分析 JSON 可以直接从第 3 步开始。要从电脑上的 Python 文件生成分析结果，按以下步骤操作。

1. 安装 [Python 3.12](https://www.python.org/downloads/)，新建文件夹并在其中打开终端。把[上面的 Python 示例](#get-a-protocol-analysis-json)复制到纯文本文件，保存为 `flex_demo.py`，注意扩展名不要变成 `.py.txt`。示例只包含一条注释和两秒等待，用来测试导入。
2. 根据系统复制上面的 [Windows 命令](#windows-powershell)或 [macOS / Linux 命令](#macos-and-linux)。前两行创建独立环境并安装 Opentrons 10.1.0。最后一行调用官方 `analyze` 工具，在当前目录生成 `analysis.json`。以后在同一目录分析其他文件，只需重新执行最后一行，把 `flex_demo.py` 换成自己的文件名。文件名含空格时加双引号。分析会在本机执行 Python，只使用可信来源的脚本。
3. 命令成功后，打开[网页版](https://sghyy.github.io/flex-simulator/)，点「协议回放 → 导入分析文件」，选择 `analysis.json`。看到 **Flex replay check** 后点「开始回放」，再按空格播放。同一站点的实验室也可以看到已存入本地库的记录。

桌面端可在已保存的 Python 记录下选择「导出分析 JSON」，导出该次分析的原始结果。分享前请检查元数据与运行参数。两端均可导入该文件。网页版也可进入「导入 Python 协议 → 使用 Windows CMD 生成 JSON」，分别复制首次设置和日常分析命令。复制版命令使用 `protocol.py` 作为脚本名。

**导入失败时**，先检查终端有无报错。上例成功后文件里应有 `"result": "ok"`，且 `commands` 非空并包含命令结果。网页无法直接播放 `.py` 源码、`opentrons_simulate` 的文字日志、未经分析的设计文件或从回放界面导出的报告。

导入记录通常存放在当前浏览器的 IndexedDB 中，清除网站数据会删除本地副本，请保留原文件。项目为独立的可视化工具，不连接真实设备，不能据此判断实机耗时、碰撞风险或操作安全。

## Local development / 本地开发

Use Node.js 22.16+ in the 22.x series and npm. 在仓库根目录运行以下命令，打开终端显示的网址。

```sh
npm ci
npm run dev
```

Run `npm test` for unit tests and `npm run test:replay-library` for the browser preparation screen. Run `npm run test:replay-cache` after a production web build to check on-demand requests and persistent reuse. Build one site at a time. Each build replaces `dist/` and does not publish it.

运行 `npm test` 检查单元测试。按发布目标选择一种构建，每次会替换 `dist/`，不会自动上线。

| Target / 站点 | Base / 路径 | Default / 默认语言 | Build / 构建 |
| --- | --- | --- | --- |
| GitHub Pages | `/flex-simulator/` | English | `npm run build:pages` |
| Tencent CloudBase | `/` | 简体中文 | `npm run build:cloudbase` |

[Build and deployment / 构建和部署](docs/guide.zh-CN.md#构建) · [Replay coverage / 回放支持范围](docs/replay-coverage.md) · [Architecture / 架构](docs/architecture.md) · [Third-party notices / 第三方许可](THIRD_PARTY_NOTICES.md)

## License / 许可

Original code is available under the [MIT License](LICENSE). The [model license](public/licenses/Flex-Models.txt) covers our original 3D work under the same terms. Preserve the copyright and permission notices when redistributing. See [third-party notices](THIRD_PARTY_NOTICES.md) for dependencies, data and brand assets. This independent project is unaffiliated with Opentrons.

原创代码采用 [MIT 许可证](LICENSE)，原创三维模型的适用范围见[模型许可](public/licenses/Flex-Models.txt)。再分发时请保留版权与许可声明。依赖、数据和品牌标识详见[第三方说明](THIRD_PARTY_NOTICES.md)。本项目独立开发，与 Opentrons 无隶属关系。

## Support / 反馈

[Report a problem](https://github.com/sghyy/flex-simulator/issues) with the version from About, platform, and steps to reproduce. For a security issue, ask [the maintainer](https://github.com/sghyy) for a private contact channel first. Do not post confidential protocols, personal data, credentials or exploit details in public issues.

[提交问题](https://github.com/sghyy/flex-simulator/issues)时请附上「关于」中的版本、使用平台和复现步骤。安全问题请先向[维护者](https://github.com/sghyy)询问私密联系方式，勿公开敏感脚本、个人资料、凭据或漏洞细节。
