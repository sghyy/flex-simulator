import { canFullscreen, inFullscreen, toggleFullscreen } from '../ui/fullscreen.ts'
import { button, item, modal, settings } from './controls'
import { modeTitle, type Session } from './session'
import type { Preferences } from '../settings'
import { t } from '../i18n'

type PauseHost = {
  canPause: () => boolean
  canEscape: () => boolean
  suspend: (paused: boolean) => void
  openTool: (page: 'compare' | 'workbench') => void
  save: () => void
  labLayout?: { available():boolean; load():void }
  dispose: () => void
}

export function bindPause(session: Session, prefs: Preferences, host: PauseHost) {
  const trigger = document.getElementById('pause-trigger') as HTMLButtonElement
  trigger.textContent = '☰'
  trigger.ariaLabel = t('暂停菜单','Pause menu')
  trigger.onclick = pause
  let paused = false
  function pause() {
    if (paused || !host.canPause()) return
    paused = true
    host.suspend(true)
    const dialog = modal(modeTitle(session.mode), () => {
      paused = false
      host.suspend(false)
    })
    const route = (label: string, action: () => void) => button(dialog,label,action,'route')
    route(t('继续','Resume'),()=>dialog.close()).focus()
    if (canFullscreen()) {
      const caption=()=>inFullscreen() ? t('退出全屏','Exit fullscreen') : t('进入全屏','Enter fullscreen')
      const full=route(caption(),async()=>{
        try { await toggleFullscreen() }
        catch { full.textContent=t('浏览器未允许全屏','Fullscreen unavailable') }
      })
      const sync=()=>{full.textContent=caption()}
      document.addEventListener('fullscreenchange',sync)
      dialog.addEventListener('close',()=>document.removeEventListener('fullscreenchange',sync),{once:true})
    }
    if (session.mode === 'show') route(t('保存当前装配','Save layout'),()=>{ host.save(); dialog.close() })
    if (session.mode === 'show') route(t('配置比较','Compare layouts'),()=>{ dialog.close(); host.openTool('compare') })
    const layout = host.labLayout
    if (session.mode === 'lab' && layout?.available()) {
      const confirmLayout = (load:boolean) => {
        const confirm = modal(load?t('载入保存的装配？','Load saved layout?'):t('保存当前装配？','Save current layout?'),()=>{})
        item(confirm,'p',load
          ? t('将替换本次实验室的装配和工作台清单。','Replace the current lab layout and workbench inventory with the browser save.')
          : t('展厅和实验室共用一个存档。保存将覆盖此前的装配和工作台清单。','The showroom and lab share one browser save. This replaces its layout and workbench inventory.'))
        const foot = item(confirm,'div','','foot')
        button(foot,t('取消','Cancel'),()=>confirm.close()).focus()
        button(foot,load?t('载入','Load'):t('保存','Save'),()=>{
          confirm.close()
          dialog.close()
          if (layout.available()) (load ? layout.load : host.save)()
        },'primary')
      }
      route(t('载入保存的装配','Load saved layout'),()=>confirmLayout(true))
      route(t('保存当前装配','Save layout'),()=>confirmLayout(false))
    }
    if (session.mode === 'lab') route(t('工作台','Workbench'),()=>{ dialog.close(); host.openTool('workbench') })
    route(t('设置','Settings'),()=>settings(prefs,()=>{ dialog.close() }))
    route(t('操作帮助','Controls'),()=>{
      const help = modal(t('操作帮助','Controls'),()=>{})
      item(help,'p', {
        show:t('按 C 配置，完成后拖动或缩放观察。数字 1–4 选择机位，5 切换机内摄像头，H 隐藏或显示界面。','Press C to configure. Select Done to orbit or zoom. Keys 1–4 select a view. Press 5 for the onboard camera. H toggles the interface.'),
        lab:t('点「实验室引导」选择练习，依照提示完成装配并在机载屏核对。WASD 走动，V 切换鼠标接管，4 靠近屏幕，Esc 释放鼠标。','Use Lab guide to choose a recording and review its hardware on the display. Walk with WASD, press V for mouse look, 4 for the screen and Esc to release the pointer.'),
        replay:t('空格播放或暂停，方向键逐步查看，H 隐藏或显示播放控制。','Space plays or pauses, arrow keys step, H hides or shows the controls.'),
      }[session.mode])
      button(help,t('返回','Back'),()=>help.close(),'primary')
    })
    route(t('返回主菜单','Main menu'),()=>{
      const confirm = modal(t('结束本次体验？','End session?'),()=>{})
      item(confirm,'p',t('未保存的更改和当前进度将丢失。','Unsaved changes and current progress will be lost.'))
      const foot = item(confirm,'div','','foot')
      button(foot,t('取消','Cancel'),()=>confirm.close()).focus()
      button(foot,t('退出','Exit'),()=>{ host.dispose(); session.exit() },'primary')
    })
  }
  window.addEventListener('keydown', e => {
    if (paused) { e.stopImmediatePropagation(); return }
    if (e.key === 'Escape' && !e.repeat && host.canEscape() && host.canPause()) {
      e.preventDefault()
      e.stopImmediatePropagation()
      pause()
    }
  },true)
}
