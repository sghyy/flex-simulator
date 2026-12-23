import type { FilePlayback } from '../flex/playback/player.ts'
import type { Preferences } from '../settings.ts'
import { isTier, type Preset } from '../graphics/settings.ts'
import { presetLabel } from '../graphics/labels.ts'
import { t } from '../i18n.ts'
import { button, item, modal, select } from './controls.ts'

export { replaySet } from '../world/replaySet.ts'
export { deckPreviewCamera } from '../flex/visual/deckPreview.ts'

export function playbackSettings(prefs: Preferences, player: FilePlayback, canvas: HTMLCanvasElement,
  notify: (message: string) => void) {
  const { graphics } = prefs
  const label = () => presetLabel(graphics.getSettings().preset)
  function open() {
    const session = player.current
    if (!session || player.loading || player.searching || document.querySelector('dialog[open]')) return
    let choice = graphics.getSettings().preset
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
    item(panel,'small',t('与设置中心的回放画质同步。倍速仅本次生效。',
      'Quality syncs with Settings → Graphics → Protocol Replay. Speed applies to this session.'))
    const error = item(panel,'div')
    error.role = 'alert'
    const foot = item(panel,'div','','foot')
    button(foot,t('取消','Cancel'),() => panel.close())
    button(foot,t('应用','Apply'),() => {
      if (player.current !== session || player.loading) return panel.close()
      if (isTier(choice) && choice !== graphics.getSettings().preset) {
        try { graphics.setPreset(choice) }
        catch {
          error.textContent = t('无法应用所选画质，请尝试较低档位。','Could not apply quality. Try a lower preset.')
          return
        }
        if (!prefs.saveReplay()) notify(t('浏览器禁止存储，画质仅本次生效。','Storage unavailable. Quality applies to this session only.'))
      }
      if (rate !== session.clock.speed) player.speed(rate)
      else player.repaint()
      panel.close()
    },'primary')
  }
  return {label,open}
}
