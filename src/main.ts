import { createPreferences } from './settings'
import { setLocale, t } from './i18n'
import { button, item, modal, settings } from './app/controls'
import { launch, modeTitle, profile, session, type Session, type Mode } from './app/session'
import { cover, prepareScene, stopSceneLoading } from './app/scenes'
import { icon } from './app/menuIcons'
import css from './app/menu.css?inline'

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

  function show(focus?: Mode) {
    prefs.load()
    const language = prefs.getEffectiveSettings().general.language
    document.documentElement.lang = language
    setLocale(language)
    document.title = t('Flex Simulator · 三维模拟器', 'Flex Simulator · 3D simulator')
    launchpad.replaceChildren()
    launchpad.inert = false
    const version = document.querySelector('.signature')!.textContent!.trim()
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
    button(foot, t('关于','About'), () => {
      const dialog = modal(t('关于','About'), () => {})
      item(dialog,'p','Flex Simulator  ·  ' + version)
      item(dialog,'p',t('独立的三维模拟器。仅供可视化展示，无法控制真实设备。布局和回放文件保存在当前浏览器。',
        'An independent 3D simulator for visualization. It cannot control hardware. Layouts and recordings stay in this browser.'))
      button(dialog,t('返回','Back'),()=>dialog.close(),'primary')
    }).prepend(icon('about'))
    button(foot, t('English','简体中文'), () => {
      prefs.setGeneral({language: t('en-US','zh-CN') as 'en-US'|'zh-CN'})
      if (!prefs.save()) {
        item(launchpad, 'p', t('无法保存语言','Unable to save language'))
        return
      }
      show()
    }).prepend(icon('locale'))
  }

  function enter(mode: Mode, id?: string, file?: File, summary?:Session['summary']) {
    launchpad.inert = true
    launch(mode, destination => {
      show(mode)
      if (destination === 'library') void library()
    }, id, file, summary, prefs.getSettings().general.autoFullscreen)
  }

  async function library() {
    let selected = false
    const dialog = modal(modeTitle('replay'), () => { if (!selected) show('replay') })
    const status = item(dialog,'p',t('打开本地协议库…','Opening local library…'))
    status.role = 'status'
    const rows = item(dialog, 'div')
    const foot = item(dialog, 'div', '', 'foot')
    button(foot,t('返回','Back'),()=>dialog.close())
    try {
      const { catalogue } = await import('./app/catalogue')
      const list = await catalogue()
      if (!dialog.open) return
      function play(id: string, file?: File) {
        selected = true
        dialog.close()
        enter('replay',id,file,file ? {title:file.name} : list.entries.find(entry=>entry.id===id))
      }
      const desktop = import.meta.env.MODE === 'desktop' ? await import('./app/desktop') : null
      if (!dialog.open) return
      function prepare(entry?: (typeof list.entries)[number]) {
        void desktop?.prepareProtocol(entry, (saved, replay) => {
          selected = true
          dialog.close()
          if (replay) enter('replay',saved.id,undefined,saved)
          else void library()
        })
      }
      for (const entry of list.entries) {
        const b = button(rows,entry.title,()=>play(entry.id),'route')
        const note = entry.approximate ? t(' · 含近似模型',' · Includes approximate models') : ''
        item(b,'small',entry.builtin
          ? 'Opentrons Protocol Library · '+entry.steps+t(' 步',' steps')+note
          : entry.filename)
        if (!entry.builtin) {
          const local = desktop && entry.id.startsWith('desktop-')
          const download = local ? button(rows,t('导出分析 JSON','Export analysis JSON'),async()=>{
            try { await desktop.exportAnalysis(entry) }
            catch { status.textContent=t('无法导出分析结果，请检查本地记录。','Could not export the saved analysis.') }
          },'variant') : null
          const edit = local && entry.hasParameters
            ? button(rows,t('调整参数','Edit parameters'),()=>prepare(entry),'variant') : null
          const remove = button(rows,t('从本机移除','Remove from library'),()=>{
            const confirm = modal(t('移除这份记录？','Remove recording?'),()=>{})
            item(confirm,'p',entry.title)
            const bar=item(confirm,'div','','foot')
            button(bar,t('取消','Cancel'),()=>confirm.close()).focus()
            button(bar,t('移除','Remove'),async()=>{
              confirm.close()
              try { await list.remove(entry.id); b.remove(); download?.remove(); edit?.remove(); remove.remove() }
              catch { status.textContent=t('移除失败','Could not remove this recording') }
            },'primary')
          })
          remove.className='remove'
        }
      }
      status.textContent = list.available ? '' : t('无法访问本地存储，导入的文件可能无法保留。','Storage unavailable. Imports may not persist.')
      const python = async () => {
        if (desktop) return prepare()
        const { pythonGuide } = await import('./app/pythonGuide')
        if (dialog.open && !document.querySelector('dialog.python-guide[open]')) pythonGuide()
      }
      button(foot,t('导入 Python 协议','Import Python protocol'),python,desktop?'primary':'')
      const picker = item(dialog,'input')
      picker.type = 'file'
      picker.accept = '.json'
      picker.hidden = true
      picker.onchange = () => {
        const file = picker.files?.[0]
        if (file) play('',file)
      }
      button(foot,t('导入分析文件','Import analysis JSON'),()=>picker.click(),desktop?'':'primary')
      dialog.ondragover = event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault() }
      dialog.ondrop = event => {
        event.preventDefault()
        const files = event.dataTransfer?.files
        if (!files || files.length !== 1) return
        const file=files[0]
        if (/\.py$/i.test(file.name)) void python()
        else if (/\.json$/i.test(file.name)) play('',file)
        else status.textContent=t('请选择 .json 或 .py 文件','Choose a .json or .py file')
      }
    } catch {
      status.textContent = t('无法打开协议库，请稍后重试','Unable to open the library. Try again later.')
    }
  }
  show()
  performance.mark('flex:menu')
}
