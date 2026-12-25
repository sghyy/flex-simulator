# Flex Simulator · Release notes / 版本记录

## 1.1.0

- Web Protocol Replay keeps your camera view during timed waits and background tasks. Use **Skip this wait** above the timeline. Only protocol pauses and actions that require confirmation bring the touchscreen into view.
- 网页协议回放在定时等待和后台任务等待期间保留当前机位，可在时间轴上方跳过本次等待。只有协议暂停和需要人工确认的操作才会自动切到机载屏。

- Web replay retracts the inactive mount before switching sides and shows a separate return home after normal completion. Background waits account for overlap. Pauses and display-only intervals stay separate from estimated device time. Timing is approximate where the recording lacks duration data.
- 网页回放切换移液器前会收回仍处于低位的另一侧，正常结束时单独展示归位。后台等待计入重叠时间，人工暂停和展示占位与设备估时分开。缺少时长依据的片段保留估算提示。

- The waste chute now matches the Flex housing, with a black cover and a silver deck frame in all three layouts. Removable adapters have a lighter satin aluminium finish in the showroom and original-style playback.
- 外置废料槽沿用 Flex 主机黑漆和银漆，罩盖改为黑色，三款底板与甲板银漆统一。展厅和原色回放中的适配器改为稍亮的细哑光铝色。

- In the web showroom, choose a Stacker or staging area in column 4. Compatible column 3 accessories share the correct Caddy. Review other items that would be removed, see which slots changed and undo the entire edit. Inspect the updated Stacker, stock its hopper and preview a shuttle transfer.
- 网页展厅支持在第 4 列安装堆栈或扩展板，第 3 列选配兼容附件时自动匹配底板。额外移除的内容会先列出供确认，变动位置短暂高亮，可整组撤销。堆栈外观已更新，可开门查看库存并演示托板取放。

- Choose Flex or AAW in Showroom. The selection travels with your layout. The AAW visualization uses a satin white finish with separate instrument housings. Silver deck frames and module Caddies now match more closely, with the brushed inserts preserved.
- 展厅可切换 Flex 和 AAW 外观，涂装选择随配置保存。AAW 采用细砂半哑光白漆，工具外壳单独处理。普通甲板与模块 Caddy 的银色框架亮度更接近，中央拉丝面保持原样。

## 1.0.2

- Showroom photos open in a zoomable preview. Choose a clean picture or include the parts list. Share the PNG on supported devices.
- 展厅拍照可先预览再保存，支持放大、切换清单和系统分享。整机配置图统一取景，按部件、安装位置和数量排版。

- Web and Windows releases can ship independently. Desktop release notes now cover changes since the last stable installer.
- 网页与 Windows 安装包可分别发布。桌面版更新日志会汇总上一个正式安装包以来的改动。

## 1.0.1

- The showroom now opens the next compatible layer after a selection. Review each slot’s stack and edit individual layers.
- 展厅选配支持按层查看和编辑。装好模块或适配器后会自动列出下一层可选部件。
- Protocol Replay now starts at Balanced (30 FPS cap) and keeps saved settings.
- 协议回放默认使用「均衡」画质，帧率上限为 30 FPS。保留已有设置。

- New installations and upgrades create a desktop shortcut by default. To skip it, select the red X beside **Desktop shortcut** in Custom Setup.
- 新装和升级默认创建桌面快捷方式。如需取消，请在「自定义安装」中点击「桌面快捷方式」左侧图标，选择红色叉号。
- Windows upgrades check access to key files before removing the previous installation. The wizard requests cancellation on MSI permission error 1926 and groups repeated notices. Wait for Windows to finish cleanup. Both installers remain unsigned.
- Windows 升级会在卸载旧版前检查关键文件权限。向导遇到 MSI 权限错误 1926 时请求取消并合并重复提示。请等待 Windows 完成清理。两个安装包均未签名。

## 1.0.0

> **1.0 compatibility baseline** · Back up original files before switching from 0.x. Settings may start at defaults. Migration of older profiles is not guaranteed.
>
> **兼容性从 1.0 开始**　从 0.x 切换前请备份原始文件。设置可能恢复为默认值，旧版资料不保证自动迁移。

This section describes the source version. See [GitHub Releases](https://github.com/sghyy/flex-simulator/releases/latest) for the currently published stable downloads.

- Explore the showroom, practice assembly in the lab, or open the replay library. Auto camera framing favors close views for detailed actions and steadier views during travel.
- On phones the replay library opens as a full list. Select a recording to see its preview and settings.
- Choose an English or Simplified Chinese MSI installer on Windows x64. Use F11 to toggle fullscreen.
- Check stable releases from About. Local scripts run with the user's permissions. The Windows downloads are unsigned.
- Close the app before an MSI upgrade. Keep a separate backup of your original files. A preview and final MSI of the same version share a numeric version. Do not reinstall an older preview over a final build.

以上为源码版本的变更。当前正式版下载见 [GitHub Releases](https://github.com/sghyy/flex-simulator/releases/latest)。

- 展厅、实验室、协议回放分场景进入。自动导演在精细动作时拉近，长距离移动时保持稳定。
- 手机端的协议库先显示完整列表，点选协议后查看回放预览与设置。
- Windows x64 仅发布英文和简体中文两种 MSI 安装包。按 F11 切换全屏。
- 可在「关于」检查正式版更新。脚本以当前账户权限执行。Windows 发行包尚未签名。
- 升级前请关闭应用并备份原始文件。同一版本的预览版和正式版使用相同的 MSI 数字版本号，请勿在正式版上重新安装同号预览版。
