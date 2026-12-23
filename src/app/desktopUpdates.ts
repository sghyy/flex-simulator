import compatibility from '../../app-shell/compatibility.json'
import { t } from '../i18n'
import { item, button } from './controls'

// Only loaded by the desktop launcher. Checking never downloads an installer.
export function desktopUpdates(dialog:HTMLDialogElement) {
  const api=window.flexDesktop
  item(dialog,'small','Opentrons '+compatibility.opentrons+t(' · 本地分析最高支持 API Level ',' · Local analysis up to API Level ')+compatibility.maxApiLevel)
  item(dialog,'small',t('三维回放按命令支持。真空模块仅显示状态。','3D replay coverage varies by command. Vacuum Module playback is status only.'))
  const status=item(dialog,'p',t('手动检查 GitHub 上的桌面正式版。','Check GitHub for stable desktop releases.'))
  status.ariaLive='polite'
  const foot=item(dialog,'div','','foot')
  const check=button(foot,t('检查更新','Check for updates'),async()=>{
    check.disabled=true
    open.hidden=true
    status.textContent=t('正在检查更新…','Checking for updates…')
    try {
      const {state,latest}=await api.checkUpdates()
      const v='v'+latest
      status.textContent=state==='available'
        ? t('有新版本 '+v+'。请在发布页选择安装包或免安装版。','Version '+v+' is available. Choose an installer or portable download on GitHub.')
        : state==='current'
          ? t('已是最新正式版 '+v+'。','You have the latest stable release, '+v+'.')
          : t('当前版本高于最新正式版 '+v+'，无需更新。','This build is ahead of the latest stable release, '+v+'.')
      open.hidden=state!=='available'
    } catch {
      status.textContent=t('无法检查更新。请检查网络后重试，或直接查看发布页。','Could not check for updates. Retry or view releases on GitHub.')
      open.hidden=false
    } finally { check.disabled=false }
  })
  const open=button(foot,t('查看 GitHub 发布页 ↗','View GitHub release ↗'),async()=>{
    try { await api.openReleases() }
    catch { status.textContent=t('请在浏览器中打开 ','Open in your browser ')+'https://github.com/sghyy/flex-simulator/releases' }
  })
  open.hidden=true
  button(foot,t('返回','Back'),()=>dialog.close(),'primary')
}
