# Flex Simulator Desktop

> **1.0 compatibility baseline** · Back up original files before switching from 0.x. Settings may start at defaults. Migration of older profiles is not guaranteed.
>
> **兼容性从 1.0 开始**　从 0.x 切换前请备份原始文件。设置可能恢复为默认值，旧版资料不保证自动迁移。

On **Windows x64**, double-click **Flex-X.Y.Z-win64.exe** for a portable session. It unpacks about 1 GB to a temporary folder on every launch and removes this copy on normal exit. Preferences and recordings stay in the user profile. The MSI avoids repeated extraction.

The **-zh-CN.msi** wizard is in Simplified Chinese. **-x64.msi** uses English. For the **Windows x64 MSI**, close any running copy and open the installer. On **Custom Setup**, select **Flex Simulator → Browse** to choose a dedicated, writable folder or keep `%LOCALAPPDATA%\Flex Simulator`. Use a short path for deep Python data files. It installs for your account and adds a Start menu shortcut. To also add a desktop icon, select the icon next to **Desktop shortcut** and choose **Will be installed on local hard drive**. This option is off by default. To remove it, use **Settings → Apps → Installed apps → Flex Simulator → Uninstall**. Saved data in your user profile remains. The installer and portable packages are unsigned.

For a **Windows ZIP**, extract the entire archive to a short writable folder such as `C:\Flex`. If Windows reports long filenames, set the extraction destination explicitly instead of keeping the suggested directory under Downloads. On Windows x64, open **Flex Simulator.exe**. On Linux x64, extract the tar.gz archive and start **flex-simulator**. A separate Python installation and a network connection are not required.

[Code signing policy](https://github.com/sghyy/flex-simulator/blob/main/docs/code-signing.md) · [Privacy policy](https://github.com/sghyy/flex-simulator/blob/main/docs/privacy.md)

**Only select Python files you trust.** Analysis runs Python locally with your account's permissions. It can read files and access the network. The app does not connect to instruments. Keep your original files. Saved analyses and parameter values stay in this app's local storage.

### Updates and local attachments (1.0.0)

**About → Check for updates** requests stable release information from GitHub. An optional daily startup check is off by default. When enabled, a menu badge opens the release summary. Choose **Remind me later** or **Skip this version** to dismiss it. Manual checks always work independently. It compares stable desktop tags and offers to open the release in your browser. Choose the appropriate package yourself. No connection is required to start, and the app never installs a download automatically. Preview builds can update to the final release of the same version.

Under **Run parameters → Custom labware**, attach local JSON files for this import. If analysis stops on a missing definition, check the reported name, namespace and version. Add files and analyze again. The list includes only missing definitions reported so far. Keep the original attachments if you plan to edit parameters later.

## 桌面版

**Windows x64 单文件版**可直接双击 **Flex-X.Y.Z-win64.exe**。每次启动都会在临时目录展开约 1 GB 文件，正常退出后清理程序副本，设置和记录仍保存在用户资料目录。经常使用可选 MSI，避免重复解压。

**Windows x64 安装版**请先退出应用，再打开 MSI。安装向导有简体中文（-zh-CN.msi）和英文（-x64.msi）两个版本。在自定义安装（**Custom Setup**）中选中 **Flex Simulator**，点击浏览（**Browse**） 选择可写的独立安装目录，也可保留默认路径 `%LOCALAPPDATA%\Flex Simulator`。请尽量使用短路径，为 Python 数据文件留足空间。安装后从开始菜单启动。如需桌面图标，点击桌面快捷方式（**Desktop shortcut**） 左侧图标，选择 **Will be installed on local hard drive**，默认关闭。在「设置 → 应用 → 已安装的应用」中选择 Flex Simulator 即可卸载。卸载保留用户配置和分析记录。所有包均未签名。

**压缩包版**请完整解压到短路径。若 Windows 提示文件名太长，请将解压目标直接设为 `C:\Flex` 等可写目录，避免使用下载文件夹下自动生成的多层目录。Windows x64 双击 **Flex Simulator.exe**，Linux x64 请解压 tar.gz 后启动 **flex-simulator**。无需安装 Python 或联网。

**仅选择你信任的脚本。** 官方分析器会以当前用户的权限执行 Python，脚本可以读取文件和访问网络。模拟器不连接仪器。分析结果及参数值保存在本机，请自行保留原始文件。

### 检查更新和本地附件（1.0.0）

「关于 → 检查更新」可随时向 GitHub 查询桌面正式版。可在「关于」另行开启启动检查（默认关闭，每 24 小时最多一次）。点击主菜单更新提示可查看摘要、选择以后提醒或跳过此版本。手动检查仍可查看已跳过的版本。有新版时可打开对应发布页，自行选择安装包或免安装版。启动无需联网，不会自动下载安装。预览版可识别同版本号的正式版。

在「运行参数 → 自定义耗材」可为本次导入添加多个 JSON 文件。分析器提示缺少定义时，核对命名空间、名称和版本，补选后重新分析。分析器可能停在首个错误，清单只包含已报告的缺项。请保留原文件，便于之后调整参数时重新选择。

## Build from source

From the repository root, install Node 22, Python 3.12 with pip, then run
`npm ci` and `npm run build:desktop` for Windows x64 or
`npm run build:desktop -- --target linux` for Linux x64. Use `--unpacked`
to omit the archive. Generated files are in `app-shell/dist/`.

To also build the Windows installer, use Windows x64 with the .NET 8 SDK.
After building the portable package, run these commands from the repository root in PowerShell.

```powershell
dotnet tool install wix --version 4.0.6 --tool-path app-shell/.cache/wix
& "$PWD/app-shell/.cache/wix/wix.exe" extension add -g WixToolset.UI.wixext/4.0.6
python app-shell/msi.py --wix "$PWD/app-shell/.cache/wix/wix.exe"
```

Build from a clean staging directory. The MSI contains the complete application and the bundled Python runtime. Keep the portable copy outside the installer directory. Windows Installer compares the three numeric version fields. A package with the same version can replace another preview or final build of that version. Install only the intended build.

For unattended installation use `msiexec /i "path-to-package.msi" /qn INSTALLFOLDER="D:\Apps\Flex Simulator"`. Append `ADDLOCAL=Complete,DesktopShortcut` to include a desktop shortcut.

## Windows builds and GitHub Releases

The desktop workflow checks the version in package.json, package-lock.json and
index.html, builds the Windows x64 ZIP, verifies its SHA-256, extracts it to a
fresh directory and tests that copy. It builds a single-file EXE with NSIS, launches it, compares the extracted files and checks cleanup after exit. It builds a self-contained MSI, installs it in the default and a custom location,
checks every file against the staged tree, runs the desktop tests again and
uninstalls it. Only a push of a matching desktop tag publishes both localized installers, EXE and ZIP
and their checksums after both jobs pass. A manual workflow
run or a develop push only tests the build. To repackage a legacy Windows ZIP for the current version, supply its SHA-256 as the manual workflow input. This verifies the released archive and produces the short ZIP and EXE as test artifacts without publishing them.

| Git tag pattern | Result |
| --- | --- |
| `desktop-vX.Y.Z-preview.N` | GitHub pre-release, N starts at 1 |
| `desktop-vX.Y.Z` | GitHub release |

Use a new tag for each release. X.Y.Z must match the version in the source
commit. Push the tag on a commit containing the desktop workflow. Desktop
tags do not update Pages or CloudBase. The [release list](https://github.com/sghyy/flex-simulator/releases)
keeps downloads separate from the source repository.

## 发布桌面版

同步更新 package.json、package-lock.json 与 index.html 的版本号。满足下方同一提交与渠道检查条件后，推送 `desktop-vX.Y.Z-preview.N` 标签会自动发布预览版，推送 `desktop-vX.Y.Z` 会发布正式版。普通 develop 提交和手动运行会验证 ZIP、EXE 与 MSI，不创建 Release。手动传入旧版长文件名 ZIP 的 SHA-256 时，仅重新封装并测试当前版本的短路径 ZIP 与单文件 EXE，生成临时构建产物。发布前应复核签名状态、依赖许可和内置数据的分发范围。已发布的标签不重复使用。

下载后可用 PowerShell 的 `Get-FileHash .\文件名.msi -Algorithm SHA256` 与同名 .sha256 文件比对。

### Release sequence / 发布顺序

A branch build identifies itself as a preview. Before a release, update the numeric version in the package, lockfile, launcher, user guides, signing policy and changelog. Run `python -B app-shell/check_release.py` and push the candidate to develop. The Windows job tests clean installations, switching installer languages within 1.0, profile storage and removal. The other job verifies both web targets and the desktop update UI.

After both jobs pass, fast-forward main to that exact commit for Pages. Stage CloudBase from the same commit and verify its production build before deploying. Create a new stable desktop tag only after both websites have the expected version and worker fingerprints. A preview tag also requires a successful develop build, but does not require a production deployment. Never move a published tag. The wizard bitmaps and icon can be rebuilt with Bash, ImageMagick 6 and DejaVu Sans using `bash app-shell/brand/build.sh`.

分支构建标为预览版。版本、锁文件、启动器、用户文档、签名说明及更新日志经检查后，在 develop 运行双站与 Windows 验收。正式发布时将 main 快进到通过验收的同一提交，并用该提交构建和部署腾讯云站点。确认两站版本与缓存指纹后再创建正式桌面标签。预览标签也会公开发布，但无需提前更新正式站点。发布过的标签不可移动。
