import type { FilePlayback } from '../flex/playback/player.ts'
import type { Graphics } from '../graphics/controller.ts'
import { isTier, type Tier } from '../graphics/settings.ts'
import { presetLabel } from '../graphics/labels.ts'
import { t } from '../i18n.ts'
import { button, item, modal, select } from './controls.ts'

export { replaySet } from '../world/replaySet.ts'
export { deckPreviewCamera } from '../flex/visual/deckPreview.ts'

type Choice = Tier | 'inherit'

export function playbackSettings(graphics: Graphics, player: FilePlayback, canvas: HTMLCanvasElement,
  notify: (message: string) => void) {
  const key = 'flex-simulator.replay-quality.v1.' + graphics.platform.profile
  let initial: Choice = 'inherit'
  try {
    const raw = localStorage.getItem(key)
    if (graphics.platform.panel && isTier(raw)) initial = raw
  } catch { /* Private browsing can restrict storage. */ }
  try { graphics.setReplayQuality(initial) }
  catch { graphics.setReplayQuality('inherit') }

  function label() {
    const current = graphics.getReplayQuality()
    return !current || current === 'inherit' ? t('跟随','Default') : presetLabel(current)
  }
  function open() {
    const session = player.current
    if (!session || player.loading || player.searching || document.querySelector('dialog[open]')) return
    let choice = graphics.getReplayQuality() ?? 'inherit'
    let rate = session.clock.speed
    const panel = modal(t('播放设置','Playback settings'), () => canvas.focus({preventScroll:true}))
    panel.addEventListener('keydown', event => event.stopPropagation())
    const options: Choice[] = graphics.platform.panel ? ['inherit','low','balanced','high','ultra'] : ['inherit']
    select(panel,t('回放画质','Playback quality'),options,choice,
      id => id === 'inherit' ? t('跟随全局','Use global preset') : presetLabel(id),
      id => { choice = id; preview() })
    const resolution = item(panel,'small')
    function preview() {
      const e = graphics.previewReplayQuality(choice)
      resolution.textContent = [presetLabel(e.preset), e.width + ' × ' + e.height,
        e.fps ? e.fps + ' FPS' : t('不限帧','Uncapped')].join('   ·   ')
    }
    preview()
    select(panel,t('播放倍速','Playback speed'),player.rates,rate,n => n + '×',n => rate = n)
    item(panel,'small',t('单独保存回放画质，帧率上限跟随全局。倍速仅本次生效。',
      'Quality is saved for replay only. The frame limit follows global settings. Speed applies to this session.'))
    const error = item(panel,'div')
    error.role = 'alert'
    const foot = item(panel,'div','','foot')
    button(foot,t('取消','Cancel'),() => panel.close())
    button(foot,t('应用','Apply'),() => {
      if (player.current !== session || player.loading) return panel.close()
      if (choice !== graphics.getReplayQuality()) {
        try { graphics.setReplayQuality(choice) }
        catch {
          error.textContent = t('无法应用所选画质，请尝试较低档位。','Could not apply quality. Try a lower preset.')
          return
        }
        try { localStorage.setItem(key,choice) }
        catch { notify(t('浏览器禁止存储，画质仅本次生效。','Storage unavailable. Quality applies to this session only.')) }
      }
      if (rate !== session.clock.speed) player.speed(rate)
      else player.repaint()
      panel.close()
    },'primary')
  }
  return {label,open}
}
