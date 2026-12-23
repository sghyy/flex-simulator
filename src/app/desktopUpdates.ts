import compatibility from '../../app-shell/compatibility.json'
import { t } from '../i18n'
import { item, button } from './controls'
import { dailyCheck, enabled, setEnabled, skip, remindLater } from './updateSchedule'

type Result = Awaited<ReturnType<Window['flexDesktop']['checkUpdates']>>

// One launcher per desktop window. The badge survives a language or scene change.
export function updateBadge() {
  let offer:Result|undefined
  let badge:HTMLButtonElement|undefined
  function draw() {
    if(!badge)return
    badge.hidden=!offer
    if(offer)badge.textContent=t('有更新','Update')+' · v'+offer.latest
  }
  void dailyCheck(()=>window.flexDesktop.checkUpdates()).then(result=>{
    if(result){ offer=result; draw() }
  })
  return {
    attach(root:HTMLElement,show:()=>void) {
      badge=button(root,'',show,'update-badge')
      draw()
    },
    get:()=>offer,
    dismiss(){ offer=undefined; draw() },
  }
}

// Only the trusted main process can open the GitHub release. No installer downloads.
export function desktopUpdates(dialog:HTMLDialogElement,badge:ReturnType<typeof updateBadge>) {
  const api=window.flexDesktop
  item(dialog,'small','Opentrons '+compatibility.opentrons+t(' · 本地分析最高支持 API Level ',' · Local analysis up to API Level ')+compatibility.maxApiLevel)
  item(dialog,'small',t('三维回放按命令支持。真空模块仅显示状态。','3D replay coverage varies by command. Vacuum Module playback is status only.'))
  const label=item(dialog,'label',t('启动时检查 GitHub 更新（每天最多一次）','Check GitHub on startup (once a day)'))
  const auto=item(label,'input')
  auto.type='checkbox'
  auto.checked=enabled()
  const status=item(dialog,'p',t('可随时手动检查正式版，不会自动下载。','Check stable releases anytime. No automatic downloads.'))
  status.ariaLive='polite'
  const notes=item(dialog,'small')
  const options=item(dialog,'div','','foot')
  const foot=item(dialog,'div','','foot')
  const saveError=()=>{status.textContent=t('无法保存更新偏好。','Could not save update preferences.')}
  auto.onchange=()=>{
    if(!setEnabled(auto.checked)){auto.checked=enabled();saveError()}
    if(!auto.checked)badge.dismiss()
  }
  function display({state,latest,summary,format}:Result){
    const v='v'+latest
    const hint=format==='msi'? t('建议下载 MSI 安装包。','Choose the MSI installer.')
      :format==='exe'? t('建议下载免安装 EXE。','Choose the portable EXE.')
      :t('请在发布页选择对应的安装包。','Choose your package on GitHub.')
    status.textContent=state==='available'
      ? t('有新版本 '+v+'。','Version '+v+' is available. ')+hint
      : state==='current'
        ? t('已是最新正式版 '+v+'。','You have the latest stable release, '+v+'.')
        : t('当前版本高于最新正式版 '+v+'，无需更新。','This build is ahead of the latest stable release, '+v+'.')
    open.hidden=state!=='available'
    if(open.hidden){badge.dismiss();return}
    notes.textContent=summary??''
    button(options,t('以后提醒','Remind me later'),()=>{
      if(!remindLater())return saveError()
      badge.dismiss()
      dialog.close()
    })
    button(options,t('跳过此版本','Skip this version'),()=>{
      if(!skip(latest))return saveError()
      badge.dismiss()
      dialog.close()
    })
  }
  const check=button(foot,t('检查更新','Check for updates'),async()=>{
    check.disabled=true
    open.hidden=true
    options.replaceChildren()
    notes.textContent=''
    status.textContent=t('正在检查更新…','Checking for updates…')
    try { display(await api.checkUpdates()) }
    catch {
      status.textContent=t('无法检查更新。请检查网络后重试，或直接查看发布页。','Could not check for updates. Retry or view releases on GitHub.')
      open.hidden=false
    } finally { check.disabled=false }
  })
  const open=button(foot,t('查看 GitHub 发布页 ↗','View GitHub release ↗'),async()=>{
    try { await api.openReleases() }
    catch { status.textContent=t('请在浏览器中打开 ','Open in your browser ')+'https://github.com/sghyy/flex-simulator/releases' }
  })
  open.hidden=true
  const offer=badge.get()
  if(offer)display(offer)
  button(foot,t('返回','Back'),()=>dialog.close(),'primary')
}
