# 第三方资源与许可说明

本文件记录 Flex Simulator 使用的资源、来源与已核实的许可。各项许可仅适用于对应内容。原创代码适用 [MIT 许可证](LICENSE)，原创模型及相关资源适用[模型许可](public/licenses/Flex-Models.txt)。这些许可不涵盖第三方标识、数据、字体、图形或依赖。

## 随应用提供的许可

| 内容 | 来源与署名 | 许可全文 |
| --- | --- | --- |
| 三维渲染及附加组件 | [Three.js 0.187.0](https://github.com/mrdoob/three.js/tree/r187)，© 2010–2026 three.js authors | [MIT](public/licenses/Three-MIT.txt) |
| 双手基础网格 | [WebXR Input Profiles · generic-hand](https://github.com/immersive-web/webxr-input-profiles/tree/main/packages/assets/profiles/generic-hand)，© 2019 Amazon。原始网格及校验值见[手部资源说明](src/world/hands/README.md)，模拟器在运行时添加手套材质和袖口 | [MIT](public/licenses/WebXR-generic-hand-MIT.txt) |
| 机载屏幕字体 | [Public Sans](https://github.com/uswds/public-sans)，© 2015 The Public Sans Project Authors。使用[拉丁字符集 WOFF2](src/flex/display/fonts/) 的 400、600、700 字重 | [SIL Open Font License 1.1](public/licenses/Public-Sans-OFL.txt) |

开发与测试使用 Vite 和 `@types/three`（MIT）、TypeScript 和 `playwright-core`（Apache-2.0）。直接依赖见 [package.json](package.json)，锁定版本和依赖关系见 [package-lock.json](package-lock.json)。各软件包的具体条款以相应版本所附文件为准。

## 设备、耗材与界面

[运行资源目录](public/models/local/) 中的 181 个 GLB 按来源分为以下几组。以下为项目作者自行建模的资源。表中列出制作来源。模型中的第三方标识不随原创网格一并授权。

| 数量 | 资源 | 来源及处理 |
| ---: | --- | --- |
| 31 | 主机、运动机构、移液器、夹爪、枪头与配件 | `lab-twin-studio` 修订 `8b5ae874f5c7` |
| 4 | `col1.glb`、`col2.glb`、`col3.glb`、`cover.glb` | 从 Flex Host R6.21 的装配预览提取 |
| 25 | `mod-*.glb` 模块、固定件与集线器 | `flex-twin-studio` 修订 `9c5284a3fb24`。堆栈底板及集线器补齐了几何边界数据 |
| 92 | `ware-*.glb` 耗材及配件 | 按 Opentrons 10.1.0 耗材定义和外形参考制作的第四版网格。商品图片只用于核对外观，未作为贴图打包 |
| 29 | `piece-*.glb` 底座和装入件 | 同一批耗材的独立部件。组合关系见[耗材模型目录](src/flex/data/labwareLibrary.json)。共用的枪头、空盒、盒盖及金属适配器已计入第一组 |

[硬件数据](src/flex/data/hardware.json) 由设备定义整理，甲板位置与耗材定义参照 [Opentrons v10.1.0 的共享数据](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5/shared-data)。机载页面参照该版本重新实现，版本记录见[软件基线](src/flex/baseline.json)。数据、界面中的第三方图形和品牌标识须按对应权利人的条款使用。产品名称用于标识所模拟的设备，项目未声明获得厂商认证或背书。

## Opentrons 数据和接口索引

离线回放的液体状态计算改编自 Opentrons v10.1.0，© 2015–2025 Opentrons Labworks, Inc.，按 [Apache-2.0](public/licenses/opentrons-data/LICENSE) 使用，见[原始声明](public/licenses/opentrons-data/NOTICE)。[液体拆分与合并](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/step-generation/src/utils/misc.ts#L249-L354)改用独立 TypeScript 数值表与显式缺量字段，按[流体段序](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/state/fluid_stack.py)区分各通道的液体和空气，按[孔位覆盖规则](https://github.com/Opentrons/opentrons/blob/cb3227a0901b52ef7c737ffb530ec492110332c5/api/src/opentrons/protocol_engine/state/_well_math.py)关联展示对象。模拟器额外标明推算来源并按时间采样。

`data/` 中的硬件、坐标、装配定义及分析记录格式依据来自 [Opentrons v10.1.0](https://github.com/Opentrons/opentrons/tree/cb3227a0901b52ef7c737ffb530ec492110332c5)。保留[上游许可证](public/licenses/opentrons-data/LICENSE)与[上游声明](public/licenses/opentrons-data/NOTICE)。来源文件及摘要见[版本锁](data/upstream.lock.json)。模拟器提取、筛选并转换了相关字段，加入本地型号、引用关系、模型配准和验证状态。相关记录仅反映模拟器支持范围。上游许可证不替代其他来源的模型、标识和字体各自的授权。

## Protocol Library

The following display data is derived from public, completed Flex analyses in the [Opentrons Protocol Library](https://library.opentrons.com/). These independent visualizations are not endorsed by the authors. No source protocols are included.

下表记录官网 2025-10-21 生成的第 0 号分析结果。内置文件提取了显示所需的命令结果、几何和设备状态。项目缩短了标题，以色号代替液体说明，移除了脚本、作者信息、自由文本和运行时输入。步数包括状态事件。几何近似数按耗材类型统计。画面和模拟时间仅供演示。

| Official record / 官网记录 | Steps / 步数 | Approximate models / 近似类型 |
| --- | ---: | ---: |
| [Universal Lab Demo Protocol for Flex robot](https://library.opentrons.com/p/flexuniversaldemo) | 826 | 2 |
| [KAPA Library Quantification 48x](https://library.opentrons.com/p/KAPA-Library-Quant-48x) | 672 | 1 |
| [Protein Quantification and Normalization – Part 1, Pierce BCA Protein Assay](https://library.opentrons.com/p/protein_quant) | 1,189 | 4 |
| [Demo 96-ch pipette Partial Tip Pickup Test](https://library.opentrons.com/p/96-partial-tip-test) | 41 | 0 |
| [Plate Reading On Deck (absorbance)](https://library.opentrons.com/p/plate_read_abs) | 21 | 1 |

The five starter recordings above also appear on the instrument. The [replay directory](src/flex/playback/directory.json) identifies 59 additional display clips by title, Protocol Library slug and analysis number. Each slug identifies a record at `https://library.opentrons.com/p/{slug}`. The simulator uses compressed visual events derived from public completed analyses, omitting source scripts, instructions, inputs, temperature profiles and measurement output. Liquid labels are anonymized. Playback timing and geometry are illustrative. The IDT xGen EZ 48x clip ends at the first failure in the published analysis. Material thumbnails are rendered from the Universal Lab Demo in the simulator.

新增 59 条回放的标题、来源标识和分析编号见[目录](src/flex/playback/directory.json)。展示数据经过筛选、匿名化和压缩，仅供可视化，不能直接用于设备运行。原记录与第三方标识的权利仍归各自权利人。

## 场景与烘焙资源

展厅和实验室的环境图、房间几何、光照及材质贴图由项目制作。加载画面 `gallery-cover.webp` 和 `studio-*.webp` 由项目的三维场景和界面渲染生成，`occlusion.bin` 和 `equipment.bin` 由设备及配件模型烘焙生成。这些衍生资源中的原创部分适用模型许可。再分发时须保留适用的版权和许可声明，并另行核对画面中的第三方内容。

## Showroom finishes / 展厅外观

The AAW™ finish is an independent visual approximation based on [product references](https://www.sigmaaldrich.com/US/en/product/mm/99900256). The two finish previews were rendered in this simulator. Millipore®, AAW™, Opentrons and their marks belong to their respective owners. Project licenses grant no trademark rights. This visualization does not imply endorsement or confirm the availability of a hardware combination.

AAW™ 涂装参照产品资料绘制，外观卡片由本项目场景渲染。相关名称和标识的权利归各自权利人，项目许可不授予商标使用权。模拟效果不代表官方认可或实际可售配置。

## Desktop runtime / 桌面运行时

The desktop packages include the project license in `Flex-LICENSE.txt` and the model notice in `Flex-Models.txt`. The top-level `LICENSE` inside a desktop package belongs to Electron. Chromium notices are in `LICENSES.chromium.html`. CPython and Python package licenses are distributed with their respective components under `resources/python/`. Web notices are under `resources/app/web/licenses/`. The MIT grant for original work does not change these licenses.

桌面包根目录的 `LICENSE` 属于 Electron，项目代码与模型许可分别见 `Flex-LICENSE.txt` 和 `Flex-Models.txt`。Python 依赖清单见 [Windows](app-shell/requirements-windows.txt) 和 [Linux](app-shell/requirements-linux.txt)。其中 [zipstream-ng 1.9.3](https://pypi.org/project/zipstream-ng/1.9.3/#files) 采用 LGPL-3.0-only。运行时和第三方库各自适用上游条款。
