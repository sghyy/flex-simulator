# Code signing policy

**Windows installers are unsigned.** Both MSI installers are unsigned. Windows may warn about an unknown publisher or SmartScreen reputation. Managed computers may block installation. No signing service is active.

## How to check a download

1. Use [GitHub Releases](https://github.com/sghyy/flex-simulator/releases) and download one MSI together with its matching `.sha256` file.
2. Run `Get-FileHash -Algorithm SHA256 .\Flex-Simulator-X.Y.Z-windows-x64.msi` in PowerShell. Replace X.Y.Z with the downloaded version. For the Chinese wizard, use the filename ending in -zh-CN.msi.
3. Compare the full digest with the first value in the matching checksum file. If they differ, discard the file. A checksum detects a mismatch. It cannot authenticate the publisher.

## Release responsibilities

The repository owner [@sghyy](https://github.com/sghyy) maintains the project and controls releases. The [desktop workflow](../.github/workflows/desktop.yml) builds tagged source on GitHub Actions. It checks the package version, runs tests, checks the localized wizard controls, and verifies installation, file contents and removal in two MSI configurations. The publish job checks the tag and file digests before creating the release.

The Windows application has project-specific file properties and is unsigned. Always import scripts only from trusted sources. They run with your account permissions.

See the [privacy policy](privacy.md) and [third-party notices](../THIRD_PARTY_NOTICES.md).

## 代码签名政策

**Windows 的两个 MSI 安装包均未签名。** Windows 可能显示未知发布者或 SmartScreen 提醒，部分受管理设备会阻止安装。项目未启用签名服务。请从 [GitHub Releases](https://github.com/sghyy/flex-simulator/releases) 下载程序包和配套的 `.sha256` 文件。按上文 PowerShell 示例检查完整摘要。摘要不一致时请勿使用。摘要只能用于核对文件一致性，无法证明发布者身份。

仓库所有者 [@sghyy](https://github.com/sghyy) 负责项目维护和版本发布。GitHub Actions 从版本标签构建，检查双语向导、安装目录、启动、升级和卸载，发布前复核标签和摘要。主程序已写入项目文件属性，未签名。导入的脚本以当前账户权限运行，请仅导入可信来源的脚本。

[隐私说明](privacy.md) · [第三方声明](../THIRD_PARTY_NOTICES.md)
