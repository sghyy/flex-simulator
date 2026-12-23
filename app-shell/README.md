# Flex Simulator Desktop

> **1.0 compatibility baseline** · Back up original files before switching from 0.x. Settings may start at defaults. Migration of older profiles is not guaranteed.
>
> **兼容性从 1.0 开始**　从 0.x 切换前请备份原始文件。设置可能恢复为默认值，旧版资料不保证自动迁移。

The **-zh-CN.msi** wizard is in Simplified Chinese. **-x64.msi** uses English. For the **Windows x64 MSI**, close any running copy and open the installer. On **Custom Setup**, select **Flex Simulator → Browse** to choose a dedicated, writable folder or keep `%LOCALAPPDATA%\Flex Simulator`. Use a short path for deep Python data files. It installs for your account and adds a Start menu shortcut. New installs and upgrades select **Desktop shortcut** by default. To skip it, click the icon beside that feature on **Custom Setup** and select the red X. To remove it, use **Settings → Apps → Installed apps → Flex Simulator → Uninstall**. Saved data in your user profile remains. Both installers are unsigned and include Python.

[Code signing policy](https://github.com/sghyy/flex-simulator/blob/main/docs/code-signing.md) · [Privacy policy](https://github.com/sghyy/flex-simulator/blob/main/docs/privacy.md)

**Only select Python files you trust.** Analysis runs Python locally with your account's permissions. It can read files and access the network. The app does not connect to instruments. Keep your original files. Saved analyses and parameter values stay in this app's local storage.

**Upgrading from an older MSI** · Use the original Windows account and close all copies of the app. Setup checks access to key files in the old installation even if you choose a new destination. If Windows reports error 1926, the wizard requests cancellation. Wait for cleanup to finish before trying again. Keep the time of the failure and the relevant MsiInstaller events in Event Viewer. Do not remove the system’s Config.Msi folder or change its permissions.

### Updates and local attachments

**About → Check for updates** requests stable release information from GitHub. An optional daily startup check is off by default. When enabled, a menu badge opens the release summary. Choose **Remind me later** or **Skip this version** to dismiss it. Manual checks always work independently. It compares stable desktop tags and offers to open the release in your browser. Choose the installer language you prefer. No connection is required to start, and the app never installs a download automatically. Preview builds can update to the final release of the same version.

Under **Run parameters → Custom labware**, attach local JSON files for this import. If analysis stops on a missing definition, check the reported name, namespace and version. Add files and analyze again. The list includes only missing definitions reported so far. Keep the original attachments if you plan to edit parameters later.

## 桌面版

**Windows x64 安装版**请先退出应用，再打开 MSI。安装向导有简体中文（-zh-CN.msi）和英文（-x64.msi）两个版本。在自定义安装（**Custom Setup**）中选中 **Flex Simulator**，点击浏览（**Browse**） 选择可写的独立安装目录，也可保留默认路径 `%LOCALAPPDATA%\Flex Simulator`。请尽量使用短路径，为 Python 数据文件留足空间。安装后从开始菜单启动。新装和升级默认创建桌面快捷方式。如需取消，在「自定义安装」中点击「桌面快捷方式」左侧图标，选择带红色叉号的选项。在「设置 → 应用 → 已安装的应用」中选择 Flex Simulator 即可卸载。卸载保留用户配置和分析记录。所有包均未签名。

**仅选择你信任的脚本。** 官方分析器会以当前用户的权限执行 Python，脚本可以读取文件和访问网络。模拟器不连接仪器。分析结果及参数值保存在本机，请自行保留原始文件。

**从旧版 MSI 升级**　请使用原安装账户，先退出应用。即使更换目标路径，安装程序也会先检查旧目录的关键文件。若出现 1926 权限错误，向导会请求取消。请等 Windows 清理完成，记录报错时间，并在事件查看器的「Windows 日志 → 应用程序」中查找关联的 MsiInstaller 事件。请勿删除系统的 Config.Msi 目录或修改其权限。

### 检查更新和本地附件

「关于 → 检查更新」可随时向 GitHub 查询桌面正式版。可在「关于」另行开启启动检查（默认关闭，每 24 小时最多一次）。点击主菜单更新提示可查看摘要、选择以后提醒或跳过此版本。手动检查仍可查看已跳过的版本。有新版时可打开对应发布页，选择所需语言的 MSI 安装包。启动无需联网，不会自动下载安装。预览版可识别同版本号的正式版。

在「运行参数 → 自定义耗材」可为本次导入添加多个 JSON 文件。分析器提示缺少定义时，核对命名空间、名称和版本，补选后重新分析。分析器可能停在首个错误，清单只包含已报告的缺项。请保留原文件，便于之后调整参数时重新选择。

## Build from source

From the repository root, install Node 22, Python 3.12 with pip, then run
`npm ci` and `npm run build:desktop` for Windows x64 or
`npm run build:desktop -- --target linux` for Linux x64. Windows stages the application directory. On Linux use `--unpacked` to omit the development archive. Generated files are in `app-shell/dist/`.

To also build the Windows installer, use Windows x64 with the .NET 8 SDK.
After staging the application, run these commands from the repository root in PowerShell.

```powershell
dotnet tool install wix --version 4.0.6 --tool-path app-shell/.cache/wix
& "$PWD/app-shell/.cache/wix/wix.exe" extension add -g WixToolset.UI.wixext/4.0.6
python app-shell/msi.py --wix "$PWD/app-shell/.cache/wix/wix.exe"
```

Install the Visual Studio C++ x64 build tools and Windows SDK for the native MSI guard. Build from a clean staging directory. The MSI contains the complete application and the bundled Python runtime. Windows Installer compares the three numeric version fields. A package with the same version can replace another preview or final build of that version. Install only the intended build.

For unattended installation use `msiexec /i "path-to-package.msi" /qn INSTALLFOLDER="D:\Apps\Flex Simulator"`. Append `ADDLOCAL=Complete REMOVE=DesktopShortcut` to skip the desktop shortcut.

## Windows builds and GitHub Releases

The workflow verifies staged files and licenses, starts the Windows app and tests both MSI wizards. It checks default and custom paths, shortcuts, a language switch, file contents and removal. Only a matching tag can publish both MSI files and their SHA-256 checksums. A manual run or develop push never publishes a release.

| Git tag pattern | Result |
| --- | --- |
| `desktop-vX.Y.Z-preview.N` | GitHub pre-release, N starts at 1 |
| `desktop-vX.Y.Z` | GitHub release |

Use a new tag for each release. X.Y.Z must match the version in the source
commit. Push the tag on a commit containing the desktop workflow. Desktop
tags do not update Pages or CloudBase. The [release list](https://github.com/sghyy/flex-simulator/releases)
keeps downloads separate from the source repository.

## 发布桌面版

网页可先行发布。日常推送 develop 会验证两种站点、桌面更新界面和打包配置。准备发布 Windows 版时，手动在 develop 上运行 Desktop build and release，验证安装向导、旧版升级、回滚和资料保留。手动运行只产生测试包。正式发布和公开预览均须在通过检查的同一提交上推送新标签。请先核对签名状态、依赖许可和数据分发范围。

下载后可用 PowerShell 的 `Get-FileHash .\文件名.msi -Algorithm SHA256` 与同名 .sha256 文件比对。

### Release sequence / 发布顺序

Keep the package, lockfile, launcher, source guides and changelog on one numeric version. Run `python -B app-shell/check_release.py`. Push develop for web and desktop compatibility checks. Fast-forward main to a verified web commit for Pages. Check the same commit before staging CloudBase.

For Windows, pin the latest stable English installer digest in `app-shell/upgrade-baselines.json`. Keep the historical regression fixtures. Run `gh workflow run desktop.yml --ref develop` and verify both jobs before tagging that exact commit. The tag rebuilds and retests both installers. The version must exceed the last stable desktop version. Release notes include intervening changelog sections. Websites can run different versions. Never move a published tag.

源码版本统一维护。网页端通过双站检查后，快进 main 发布 Pages，腾讯云另行部署并复核。桌面候选使用最近正式英文安装包的 SHA-256 验证直接升级，保留历史回归样例。新版本号须高于最近正式桌面版。标签会触发重新构建和复测，不要求网页同时更新。桌面日志包含中间版本的变更，已发布标签不得移动。

Rebuild the wizard bitmaps and icon with Bash, ImageMagick 6 and DejaVu Sans using `bash app-shell/brand/build.sh`.
