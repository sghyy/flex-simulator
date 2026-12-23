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
    if (session.mode === 'show') route(t('保存当前装配','Save layout'),()=>{ host.save(); dialog.close() })
    if (session.mode === 'show') route(t('配置比较','Compare layouts'),()=>{ dialog.close(); host.openTool('compare') })
    if (session.mode !== 'replay') route(t('工作台','Workbench'),()=>{ dialog.close(); host.openTool('workbench') })
    route(t('设置','Settings'),()=>settings(prefs,()=>{ dialog.close() }))
    route(t('操作帮助','Controls'),()=>{
      const help = modal(t('操作帮助','Controls'),()=>{})
      item(help,'p', {
        show:t('拖动旋转，滚轮缩放，C 打开配置，数字 1–4 选择机位。','Drag to orbit, scroll to zoom. C opens Setup. Keys 1–4 select a camera.'),
        lab:t('WASD 走动，V 切换鼠标接管，4 靠近屏幕，Esc 释放鼠标。','Walk with WASD, press V for mouse look, 4 for the screen and Esc to release the pointer.'),
        replay:t('空格播放或暂停，方向键逐步查看，H 切换自由观察。','Space plays or pauses, arrow keys step, H toggles free observation.'),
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
