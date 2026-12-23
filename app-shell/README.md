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
