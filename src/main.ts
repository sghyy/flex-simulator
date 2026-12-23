import { createPreferences } from './settings'
import { setLocale, t } from './i18n'
import { button, item, modal, settings } from './app/controls'
import { launch, modeTitle, profile, session, type Mode } from './app/session'
import css from './app/menu.css?inline'

const loading = document.getElementById('load')!
const direct = import.meta.env.MODE === 'review' || import.meta.env.MODE === 'offline' ||
  profile === 'managed' || (import.meta.env.DEV && new URLSearchParams(location.search).has('direct-scene'))
item(document.head, 'style', css)
if (session || direct) {
  if (session) {
    const cancel = button(document.body, t('返回','Back'), () => session?.exit())
    cancel.id = 'pause-trigger'
    cancel.textContent = '←'
    cancel.ariaLabel = t('返回主菜单','Main menu')
  }
  import('./runtime').catch(() => {
    document.getElementById('status')!.textContent = '加载失败，请重新加载 / Unable to load'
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
  }, {width:1,height:1,dpr:1}, () => {}, () => {}, navigator.language)

  function show(focus?: Mode) {
    prefs.load()
    const language = prefs.getEffectiveSettings().general.language
    document.documentElement.lang = language
    setLocale(language)
    launchpad.replaceChildren()
    launchpad.inert = false
    const version = document.querySelector('.signature')!.textContent!.trim()
    item(launchpad, 'div', 'Opentrons Flex   /   ' + version, 'eyebrow')
    const title = item(launchpad, 'h2')
    item(title, 'strong', 'Flex')
    title.append(' Simulator')
    function route(mode: Mode, description: string) {
      const btn = button(launchpad, modeTitle(mode), () => {
        if (mode === 'replay') void library()
        else enter(mode)
      }, 'route')
      btn.dataset.mode = mode
      item(btn, 'small', description)
      if (mode === focus) btn.focus()
    }
    route('show', t('搭配硬件，查看整机效果','Configure hardware and inspect the instrument'))
    route('lab', t('走进实验室，体验设备交互','Explore the lab in first person'))
    route('replay', t('打开协议库，观看三维回放','Open the library and watch a 3D replay'))
    const foot = item(launchpad, 'div', '', 'foot')
    button(foot, t('设置','Settings'), () => settings(prefs, () => show()))
    button(foot, t('关于','About'), () => {
      const dialog = modal(t('关于','About'), () => {})
      item(dialog,'p','Flex Simulator  ·  ' + version)
      item(dialog,'p',t('独立的三维模拟器。仅供可视化展示，无法控制真实设备。布局和回放文件保存在当前浏览器。',
        'An independent 3D simulator for visualization. It cannot control hardware. Layouts and recordings stay in this browser.'))
      button(dialog,t('返回','Back'),()=>dialog.close(),'primary')
    })
    button(foot, t('English','简体中文'), () => {
      prefs.setGeneral({language: t('en-US','zh-CN') as 'en-US'|'zh-CN'})
      if (!prefs.save()) {
        item(launchpad, 'p', t('无法保存语言','Unable to save language'))
        return
      }
      show()
    })
  }

  function enter(mode: Mode, id?: string, file?: File) {
    launchpad.inert = true
    launch(mode, destination => {
      show(mode)
      if (destination === 'library') void library()
    }, id, file)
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
        enter('replay',id,file)
      }
      for (const entry of list.entries) {
        const b = button(rows,entry.title,()=>play(entry.id),'route')
        item(b,'small',entry.builtin ? t('内置演示','Built-in demo') : entry.filename)
        if (!entry.builtin) {
          const remove = button(rows,t('从本机移除','Remove from library'),()=>{
            const confirm = modal(t('移除这份记录？','Remove recording?'),()=>{})
            item(confirm,'p',entry.title)
            const bar=item(confirm,'div','','foot')
            button(bar,t('取消','Cancel'),()=>confirm.close()).focus()
            button(bar,t('移除','Remove'),async()=>{
              confirm.close()
              try { await list.remove(entry.id); b.remove(); remove.remove() }
              catch { status.textContent=t('移除失败','Could not remove this recording') }
            },'primary')
          })
          remove.className='remove'
        }
      }
      status.textContent = list.available ? '' : t('无法访问本地存储，导入的文件可能无法保留。','Storage unavailable. Imports may not persist.')
      const picker = item(dialog,'input')
      picker.type = 'file'
      picker.accept = '.json'
      picker.hidden = true
      picker.onchange = () => {
        const file = picker.files?.[0]
        if (file) play('',file)
      }
      button(foot,t('导入分析文件','Import analysis JSON'),()=>picker.click(),'primary')
    } catch {
      status.textContent = t('无法打开协议库，请稍后重试','Unable to open the library. Try again later.')
    }
  }
  show()
  performance.mark('flex:menu')
}
