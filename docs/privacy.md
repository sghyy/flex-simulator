# Privacy policy

This policy covers the Flex Simulator desktop app and web viewer. No account is required. The project does not operate an analysis upload service or include a usage analytics service.

## Desktop

The desktop app loads its interface and models locally. It processes selected files locally. For analysis it makes temporary copies of the selected script and attachments and attempts to remove its temporary directory when the analysis ends. An interrupted process may leave temporary files behind.

**Open only scripts you trust.** The bundled Python interpreter runs scripts with your account permissions. A script or a library it calls can read files, modify data and use the network. Review its source and any applicable third-party policies before running it. The app does not upload your files to the project maintainers or to a signing service.

**About → Check for updates** sends a manual request for public release metadata to GitHub. If you enable daily checks in About, startup can make the same request at most once every 24 hours. This is off by default. The setting, last attempt and skipped version are stored locally. GitHub receives normal request information including your IP address. The check does not send protocols, parameters, local definitions or saved recordings. Opening the release page is a separate action.

Saved analyses may include file names, content digests, metadata and parameter values. They remain in the local application profile with your preferences and configurations. Use **Protocol Replay → Remove from library** to delete a saved recording. Uninstalling the MSI leaves the user profile in place. Keep your own copies of original files.

## Web and downloads

The web viewer processes imported analysis JSON in your browser. Local storage and IndexedDB may retain preferences, configurations and recordings. A service worker caches application resources. Clear site data for the corresponding origin to remove local copies. The web and desktop libraries are separate.

Showroom previews and PNG files are generated locally. Using Share passes the selected image to the system share sheet. Check the parts list before choosing a destination.

When you visit a hosted viewer or download a release, the hosting provider handles normal network request data, such as IP address and browser information. See the privacy statements of [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) for GitHub Pages and Releases and [Tencent Cloud](https://cloud.tencent.com/document/product/301/11470) for the Chinese website.

For questions, contact the [repository maintainer](https://github.com/sghyy). Keep confidential files and personal data out of public issues.

## 隐私说明

桌面版和网页版都无需注册。项目没有提供分析文件上传服务，也没有集成使用行为统计服务。

桌面版在本机处理用户选择的文件。分析期间会将脚本和附件暂存到临时目录，结束时尝试清理。异常中断可能留下临时文件。**请只打开可信脚本。** 脚本和它调用的库能以当前账户权限读写文件和访问网络，请先核对来源及相关隐私条款。模拟器不会主动将文件上传给项目维护者或签名服务。

点击「关于 → 检查更新」会向 GitHub 查询公开发布信息。如在「关于」开启启动检查，每 24 小时最多自动查询一次，默认关闭。选项、上次尝试时间与跳过的版本号保存在本机。GitHub 会收到 IP 地址等常规请求信息。检查更新不发送脚本、参数、自定义耗材或本地记录。打开发布页需另行点击。

保存的记录可能包含文件名、内容摘要、元数据和参数值。桌面版的偏好、配置和记录保存在应用的本地用户目录，可在「协议回放」中选择「从本机移除」。卸载 MSI 会保留用户目录。请自行保留原件。

网页版在浏览器内处理导入的分析 JSON。偏好、配置及回放记录可能保存在本地存储和 IndexedDB，Service Worker 会缓存应用资源。清除相应站点数据可以移除本地副本。各站点与桌面版的记录互相独立。

展厅预览和 PNG 图片均在本地生成。点「分享」会将当前图片交给系统分享菜单。选择目标前请检查图片中的配置清单。

访问网站或下载软件时，托管服务商会处理 IP 地址、浏览器信息等常规请求数据。GitHub Pages、GitHub Releases 与腾讯云的隐私条款见上方链接。有关问题可联系[项目维护者](https://github.com/sghyy)，请勿在公开讨论中提供敏感资料。
