import { desktopFullscreenKey } from './ui/fullscreen'
import { desktopUpdates, updateBadge } from './app/desktopUpdates'
import { createPreferences } from './settings'
import { setLocale, t } from './i18n'
import { button, item, modal, settings } from './app/controls'
import { launch, modeTitle, profile, session, type Session, type Mode } from './app/session'
import { cover, prepareScene, stopSceneLoading } from './app/scenes'
import { icon } from './app/menuIcons'
import css from './app/menu.css?inline'

if (import.meta.env.MODE==='desktop') window.addEventListener('keydown',desktopFullscreenKey,true)
const loading = document.getElementById('load')!
document.getElementById('retry')!.onclick = () => location.reload()
const direct = import.meta.env.MODE === 'review' || import.meta.env.MODE === 'offline' ||
  profile === 'managed' || (import.meta.env.DEV && new URLSearchParams(location.search).has('direct-scene'))
item(document.head, 'style', css)
if (session || direct) {
  if (session) {
    setLocale(session.language)
    document.documentElement.lang = session.language
    prepareScene(loading, session)
    const cancel = button(document.body, t('返回','Back'), () => session?.exit())
    cancel.id = 'pause-trigger'
    cancel.textContent = '←'
    cancel.ariaLabel = t('返回主菜单','Main menu')
  }
  import('./runtime').catch(() => {
    stopSceneLoading()
    loading.querySelector('progress')!.hidden = true
    document.getElementById('status')!.textContent = t('加载失败，请重试','Unable to load. Please retry.')
    document.getElementById('retry')!.hidden = false
  })
} else {
  home()
}

function home() {
  const launchpad = item(loading, 'main', '', 'flex-ui')
  launchpad.id = 'launch'
  loading.classList.add('home')
  document.getElementById('scene')!.inert = true
  // Only the requested preferences matter before a device has been created.
  const prefs = createPreferences(profile, {
    hdr:true, samples:[2,4,8], nativeSamples:0, maxSize:16384, maxAnisotropy:16, limited:false,
  }, {width:1,height:1,dpr:1}, () => {}, () => {}, navigator.language, undefined, 'show')

  const updates = import.meta.env.MODE === 'desktop' && window.flexDesktop ? updateBadge() : undefined
  function show(focus?: Mode) {
    prefs.load()
    const language = prefs.getEffectiveSettings().general.language
    document.documentElement.lang = language
    setLocale(language)
    document.title = t('Flex Simulator · 三维模拟器', 'Flex Simulator · 3D simulator')
    launchpad.replaceChildren()
    launchpad.inert = false
    const desktop = import.meta.env.MODE === 'desktop' && window.flexDesktop
    const version = desktop ? 'v'+desktop.version : document.querySelector('.signature')!.textContent!.trim()
    const backdrop = item(launchpad,'div','','backdrop')
    backdrop.ariaHidden='true'
    const header = item(launchpad, 'header')
    const brand = item(header, 'h2')
    brand.append(document.querySelector('.signature svg')!.cloneNode(true))
    item(brand,'strong','Flex')
    brand.append(' Simulator')
    item(brand,'small',version)
    const panel = item(launchpad,'div','','mode-picker')
    item(panel,'div',t('选择模式','Select mode'),'eyebrow')
    const grid = item(panel, 'div', '', 'modes')
    function highlight(mode: Mode) {
      launchpad.dataset.preview=mode
      for (const b of grid.querySelectorAll('button')) b.classList.toggle('preview', b.dataset.mode===mode)
    }
    function route(mode: Mode, description: string) {
      const btn = button(grid, '', () => {
        highlight(mode)
        if (mode === 'replay') void library()
        else enter(mode)
      }, 'mode-card')
      btn.dataset.mode = mode
      const art = item(backdrop, 'img')
      art.alt = ''
      art.className=mode
      art.src = cover(mode)
      btn.append(icon(mode))
      item(btn,'span',modeTitle(mode),'name')
      item(btn, 'small', description)
      btn.append(icon('arrow'))
      btn.onpointerenter=event=>{ if(event.pointerType!=='touch') highlight(mode) }
      btn.onfocus=()=>highlight(mode)
      if (mode === focus) btn.focus({preventScroll:true})
    }
    route('show', t('搭配硬件，查看整机效果','Configure and inspect your Flex'))
    route('lab', t('走进实验室，动手装配设备','Explore the lab and install hardware'))
    route('replay', t('打开协议库，观看三维回放','Watch a recording in 3D'))
    highlight(focus ?? 'show')
    const foot = item(header, 'div', '', 'foot')
    button(foot, t('设置','Settings'), () => settings(prefs, () => show())).prepend(icon('settings'))
    const about = () => {
      const dialog = modal(t('关于','About'), () => {})
      item(dialog,'p','Flex Simulator  ·  ' + version)
      if (desktop) {
        item(dialog,'p',t('独立三维模拟器，仅供可视化。配置和回放保存在本机。','An independent 3D simulator for visualization. Layouts and recordings stay on this computer.'))
        desktopUpdates(dialog,updates!)
        return
      }
      item(dialog,'p',t('独立的三维模拟器。仅供可视化展示，无法控制真实设备。布局和回放文件保存在当前浏览器。',
        'An independent 3D simulator for visualization. It cannot control hardware. Layouts and recordings stay in this browser.'))
      button(dialog,t('返回','Back'),()=>dialog.close(),'primary')
    }
    updates?.attach(foot,about)
    button(foot, t('关于','About'), about).prepend(icon('about'))
    button(foot, t('English','简体中文'), () => {
      prefs.setGeneral({language: t('en-US','zh-CN') as 'en-US'|'zh-CN'})
      if (!prefs.save()) {
        item(launchpad, 'p', t('无法保存语言','Unable to save language'))
        return
      }
      show()
    }).prepend(icon('locale'))
  }

  function enter(mode: Mode, id?: string, file?: File, summary?:Session['summary'], look?:Session['look']) {
    launchpad.inert = true
    launch(mode, destination => {
      show(mode)
      if (destination === 'library') void library()
    }, id, file, summary, prefs.getSettings().general.autoFullscreen,look)
  }

  let lastReplay = ''
  async function library() {
    const { replayLibrary } = await import('./app/replayLibrary')
    if (document.querySelector('dialog[open]') || launchpad.inert) return
    await replayLibrary(lastReplay, () => show('replay'), (id,file,summary,look) => {
      lastReplay = id
      enter('replay',id,file,summary,look)
    })
  }
  show()
  performance.mark('flex:menu')
}
