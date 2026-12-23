# Flex Simulator Desktop · Preview

Extract the entire archive to a writable local folder. On Windows x64, open **Flex Simulator.exe**. On Linux x64, start **flex-simulator**. A separate Python installation and a network connection are not required. This preview is unsigned.

**Only select Python files you trust.** Analysis runs Python locally with your account's permissions. It can read files and access the network. The app does not connect to instruments. Keep your original files. Saved analyses and parameter values stay in this app's local storage.

## 桌面预览版

请将压缩包完整解压到本地目录。Windows x64 双击 **Flex Simulator.exe**，Linux x64 启动 **flex-simulator**。无需安装 Python 或联网。当前预览版未签名。

**仅选择你信任的脚本。** 官方分析器会以当前用户的权限执行 Python，脚本可以读取文件和访问网络。模拟器不连接仪器。分析结果及参数值保存在本机，请自行保留原始文件。

## Build from source

From the repository root, install Node 22, Python 3.12 with pip, then run
`npm ci` and `npm run build:desktop` for Windows x64 or
`npm run build:desktop -- --target linux` for Linux x64. Use `--unpacked`
to omit the archive. Generated files are in `app-shell/dist/`.

## Windows builds and GitHub Releases

The desktop workflow checks the version in package.json, package-lock.json and
index.html, builds the Windows x64 ZIP, verifies its SHA-256, extracts it to a
fresh directory and tests that copy. Only a push of a matching desktop tag
publishes the archive and checksum after both jobs pass. A manual workflow
run or a develop push only tests the build.

| Git tag pattern | Result |
| --- | --- |
| `desktop-vX.Y.Z-preview.N` | GitHub pre-release, N starts at 1 |
| `desktop-vX.Y.Z` | GitHub release |

Use a new tag for each release. X.Y.Z must match the version in the source
commit. Push the tag on a commit containing the desktop workflow. Desktop
tags do not update Pages or CloudBase. The [release list](https://github.com/sghyy/flex-simulator/releases)
keeps downloads separate from the source repository.

## 发布桌面版

同步更新 package.json、package-lock.json 与 index.html 的版本号。在包含桌面工作流的目标提交上推送 `desktop-vX.Y.Z-preview.N` 标签会自动发布预览版，推送 `desktop-vX.Y.Z` 会发布正式版。普通 develop 提交和手动运行只验证构建。发布前应复核签名状态、依赖许可和内置数据的分发范围。已发布的标签不重复使用。

下载后可用 PowerShell 的 `Get-FileHash .\文件名.zip -Algorithm SHA256` 与同名 .sha256 文件比对。
