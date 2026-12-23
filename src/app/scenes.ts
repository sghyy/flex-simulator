import { canPrefetch } from '../world/modelPrefetch'
import { locale, t } from '../i18n'
import { assetURL } from '../world/assetURL'
import { item } from './controls'
import { modeTitle, type Mode, type Session } from './session'

export function cover(mode:Mode) {
  const name = {show:'gallery-cover',lab:'studio-lab',replay:'studio-replay'}[mode]
  return assetURL('models/local/' + name + '.webp')
}

function tips(mode:Mode) {
  return {
    show:[
      t('打开配置，选择配件后即可查看整机效果。','Open Configure to see how each accessory looks on the instrument.'),
      t('拖动旋转视角，滚动滚轮查看细节。','Drag to rotate the view. Scroll to inspect details.'),
      t('配置时拖动查看细节，松手后镜头会复位。','While configuring, drag to inspect details. Release to return to the setup view.'),
    ],
    lab:[
      t('跟随场景指引，熟悉工作台和设备。','Follow the on-screen guide to explore the workbench and instrument.'),
      t('按 Esc 释放鼠标，再按一次打开暂停菜单。','Press Esc to release the pointer, then again to pause.'),
      t('打开实验室引导，核对当前装配还缺哪些部件。','Open Lab guide to check which parts are missing from the layout.'),
    ],
    replay:[
      t('拖动时间轴定位步骤，按空格播放或暂停。','Drag the timeline to inspect a step. Press Space to play or pause.'),
      t('切换到机内摄像头，从设备内部观看回放。','Select Onboard for a fixed view inside the instrument.'),
      t('回放工具栏的画质设置只影响回放模式。','The quality setting on the timeline only affects playback.'),
    ],
  }[mode]
}

function description({title,steps,durationMs}:NonNullable<Session['summary']>) {
  const parts = [title]
  if (steps !== undefined) parts.push(t(steps+' 步',steps+(steps===1?' step':' steps')))
  if (durationMs !== undefined && durationMs > 0) {
    const seconds = Math.round(durationMs/1000)
    parts.push(Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'))
  }
  return parts.join('  ·  ')
}

// One session per document. Only the first view is part of the menu budget.
let cancel: (() => void) | undefined
export function stopSceneLoading() {
  cancel?.()
  cancel = undefined
}

function rotate(art: HTMLElement, mode: Mode, hint: HTMLElement, messages: string[]) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  if (reduced.matches) return
  const base = 'models/local/studio-' + mode
  const last = mode === 'show' ? '-3-' + locale() : '-3'
  const urls = [cover(mode), assetURL(base+'-2.webp'), assetURL(base+last+'.webp')]
  const failed = new Set<string>()
  let current = art.querySelector('img')!
  let pending: HTMLImageElement | undefined
  let index = 0
  async function tick() {
    if (document.hidden || reduced.matches) return
    hint.textContent = messages[++index % messages.length]
    const {connection} = navigator as Navigator & {connection?: Parameters<typeof canPrefetch>[0]}
    if (pending || !canPrefetch(connection)) return
    const url = urls[index % urls.length]
    if (failed.has(url) || current.getAttribute('src') === url) return
    const next = new Image()
    next.alt = ''
    if (mode === 'show' && url === urls[2]) next.className = 'setup-view'
    next.fetchPriority = 'low'
    next.src = url
    pending = next
    try {
      await next.decode()
      if (pending !== next || document.hidden || reduced.matches) return
      // Keep the previous frame underneath until the new image is fully opaque.
      const previous = current
      art.append(next)
      current = next
      const fade = next.animate({opacity:[0,1]}, {duration:850,easing:'ease-in-out'})
      fade.onfinish = () => previous.remove()
    } catch {
      failed.add(url)
    } finally {
      pending = undefined
    }
  }
  const timer = window.setInterval(tick, 5000)
  cancel = () => {
    clearInterval(timer)
    pending?.removeAttribute('src')
    pending = undefined
  }
}

export function prepareScene(root:HTMLElement, scene:Session) {
  const {mode,summary} = scene
  const art = item(root,'div','','scene-art')
  art.ariaHidden = 'true'
  const first = item(art,'img')
  first.alt = ''
  first.src = cover(mode)
  root.dataset.scene=mode
  root.classList.add('cinematic')
  const identity = root.querySelector<HTMLElement>('.identity')!
  identity.querySelector('h1')!.textContent = modeTitle(mode)
  if (summary) item(identity,'p',description(summary),'recording')
  const messages = tips(mode)
  const hint = item(root.querySelector<HTMLElement>('.preparation')!,'p',messages[0],'scene-tip')
  root.querySelector('#phase')!.textContent = '01/06'
  root.querySelector('#status')!.textContent = t('启动渲染器','Starting renderer')
  root.querySelector('#retry')!.textContent = t('重新加载','Reload')
  rotate(art,mode,hint,messages)
  performance.mark('flex:cover')
  scene.present()
}
