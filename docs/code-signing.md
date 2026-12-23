# Code signing policy

**Windows 0.32.1 is unsigned.** This applies to both the MSI installer and the portable ZIP. Flex Simulator is preparing an application to the [SignPath Foundation](https://signpath.org/) for free code signing. The foundation has not approved the project or signed this release.

## How to check a download

1. Use [GitHub Releases](https://github.com/sghyy/flex-simulator/releases) and download the MSI or ZIP together with its matching `.sha256` file.
2. Run `Get-FileHash -Algorithm SHA256 .\Flex-Simulator-0.32.1-windows-x64.msi` in PowerShell. For the portable version, substitute the ZIP filename.
3. Compare the full digest with the first value in the matching checksum file. If they differ, discard the file. A checksum detects a mismatch. It cannot authenticate the publisher.

## Release responsibilities

The repository owner [@sghyy](https://github.com/sghyy) maintains the project and controls releases. The [desktop workflow](../.github/workflows/desktop.yml) builds tagged source on GitHub Actions. It checks the package version, runs tests, extracts and tests the ZIP, and verifies installation, file contents and removal in two MSI configurations. The publish job checks the tag and file digests before creating the release.

The proposed signing process covers the project's MSI. Third-party executables retain their original signing status. A signature on an installer covers that package only. It does not certify user-provided scripts. The planned roles are project maintainer for authorship and review of external changes, and repository owner for manual approval of each signing request. No signing service is active. If approved, the download page will identify the publisher and which artifacts are signed.

See the [privacy policy](privacy.md) and [third-party notices](../THIRD_PARTY_NOTICES.md).

## 代码签名政策

**Windows 0.32.1 的 MSI 和 ZIP 均未签名。** 项目正在准备 SignPath Foundation 免费签名申请，尚未获批。请从 [GitHub Releases](https://github.com/sghyy/flex-simulator/releases) 下载程序包和配套的 `.sha256` 文件。按上文 PowerShell 示例检查完整摘要。摘要不一致时请勿使用。摘要只能用于核对文件一致性，无法证明发布者身份。

仓库所有者 [@sghyy](https://github.com/sghyy) 负责项目维护和版本发布。GitHub Actions 从版本标签构建，检查 ZIP 和 MSI 的内容、安装与卸载，发布前复核标签和摘要。拟由维护者编写代码并评审外部变更，仓库所有者逐次批准签名请求。计划申请签署项目构建的 MSI，第三方程序保留原签名状态。安装包签名不涵盖用户导入的脚本。获批后会在下载页标明发布者和实际签名范围。

[隐私说明](privacy.md) · [第三方声明](../THIRD_PARTY_NOTICES.md)
