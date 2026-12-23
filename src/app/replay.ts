import type { FilePlayback } from '../flex/playback/player.ts'
import type { Preferences } from '../settings.ts'
import { isTier, type Preset } from '../graphics/settings.ts'
import { presetLabel } from '../graphics/labels.ts'
import { defaultLook, ownLook, saveLook } from './replayLook.ts'
import { session as route } from './session.ts'
import { replayStyle } from '../flex/visual/replayStyle.ts'
import { t } from '../i18n.ts'
import { button, item, modal, select } from './controls.ts'

export { replaySet } from '../world/replaySet.ts'
export { deckPreviewCamera } from '../flex/visual/deckPreview.ts'

export function appearance() {
  const id=route?.recording??''
  const personal=route?.look?.personal??!!ownLook(id)
  const value=route?.look?.value??ownLook(id)??defaultLook()
  return {id,personal,value,...replayStyle()}
}
export function playbackSettings(prefs: Preferences, player: FilePlayback, canvas: HTMLCanvasElement,
  notify: (message: string) => void, look:ReturnType<typeof appearance>, redraw:()=>void) {
  const { graphics } = prefs
  const label = () => presetLabel(look.value.tier??graphics.getSettings().preset)
  function open() {
    const session = player.current
    if (!session || player.loading || player.searching || document.querySelector('dialog[open]')) return
    const draft={...look.value}
    const current = draft.tier??graphics.getSettings().preset
    let choice = current
    let rate = session.clock.speed
    const panel = modal(t('播放设置','Playback settings'), () => canvas.focus({preventScroll:true}))
    panel.addEventListener('keydown', event => event.stopPropagation())
    const options: Preset[] = ['low','balanced','high','ultra']
    if (choice==='custom') options.unshift('custom')
    select(panel,t('回放画质','Playback quality'),options,choice,presetLabel,id => { choice = id; preview() })
    const resolution = item(panel,'small')
    function preview() {
      const e = isTier(choice) ? graphics.previewPreset(choice) : graphics.getEffectiveSettings()
      resolution.textContent = [presetLabel(e.preset), e.width + ' × ' + e.height,
        e.fps ? e.fps + ' FPS' : t('不限帧','Uncapped')].join('   ·   ')
    }
    preview()
    select(panel,t('播放倍速','Playback speed'),player.rates,rate,n => n + '×',n => rate = n)
    item(panel,'small',look.personal?t('渲染选项仅保存到当前协议。','Rendering changes are saved for this protocol only.'):t('与设置中心的回放画质同步。倍速仅本次生效。',
      'Quality syncs with Settings → Graphics → Protocol Replay. Speed applies to this session.'))
    item(panel,'small',t('返回协议库可更改材质与透明效果。','Return to the library to change materials and transparency.'))
    const error = item(panel,'div')
    error.role = 'alert'
    const foot = item(panel,'div','','foot')
    button(foot,t('取消','Cancel'),() => panel.close())
    button(foot,t('应用','Apply'),() => {
      if (player.current !== session || player.loading) return panel.close()
      if (isTier(choice) && choice !== current) {
        try {
          if(look.personal){graphics.setReplayTier(choice);draft.tier=choice}
          else graphics.setPreset(choice)
        }
        catch {
          error.textContent = t('无法应用所选画质，请尝试较低档位。','Could not apply quality. Try a lower preset.')
          return
        }
        if (!look.personal && !prefs.saveReplay()) notify(t('浏览器禁止存储，画质仅本次生效。','Storage unavailable. Quality applies to this session only.'))
      }
      if(look.personal && current!==choice){
        look.value.tier=draft.tier
        if(!saveLook(look.id,draft))notify(t('画质仅本次生效','Quality applies to this session only'))
      }
      redraw()
      if (rate !== session.clock.speed) player.speed(rate)
      else player.repaint()
      panel.close()
    },'primary')
  }
  return {label,open}
}
