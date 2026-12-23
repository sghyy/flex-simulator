import {t} from '../../i18n.ts'
import type {ReplayReport} from './report.ts'

// The only DOM boundary for file input, downloads and native IME. Visible
// buttons and lists stay in the simulator HUD. One binding per application.
export function fileControls(canvas:HTMLCanvasElement,handlers:{
  open(file:File):Promise<void>
  notify(message:string):void
  hidden():void
  filter(text:string):void
  confirm():boolean
  blur():void
}){
  const input = document.createElement('input')
  input.type = 'file'
  const desktop = import.meta.env?.MODE === 'desktop'
  const fromLibrary = () => handlers.notify(t('请从主菜单的协议回放导入 Python 协议','Import Python protocols from Protocol Replay on the main menu.'))
  input.accept = '.json,application/json'
  input.hidden = true
  input.id = 'analysis-file'
  document.body.append(input)

  // Only the input method needs a native field (IME, paste, phone keyboard).
  // All visible controls, text and list rows stay in the simulator HUD.
  const search = document.createElement('input')
  search.type = 'search'
  search.id = 'replay-find'
  search.className = 'accessible'
  search.style.fontSize = '16px'
  search.autocomplete = 'off'
  search.spellcheck = false
  search.maxLength = 128
  search.tabIndex = -1
  search.addEventListener('input',()=>handlers.filter(search.value))
  search.addEventListener('keydown',e=>{
    e.stopPropagation()
    if(e.isComposing || !['Escape','Enter'].includes(e.key))return
    e.preventDefault()
    if(e.key!=='Enter'||!handlers.confirm())search.blur()
  })
  search.addEventListener('blur',handlers.blur)
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    input.value = ''
    if (file) void handlers.open(file)
  })
  canvas.addEventListener('dragover', e => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
  })
  canvas.addEventListener('drop', e => {
    e.preventDefault()
    const files = e.dataTransfer?.files
    if (files?.length === 1 && /\.py$/i.test(files[0].name)) {
      if (desktop) return fromLibrary()
      return handlers.notify(t('请在主菜单的协议回放中查看 Python 导入选项','Open Protocol Replay on the main menu for Python import options.'))
    }
    if (files?.length === 1) void handlers.open(files[0])
    else handlers.notify(t('请一次选择一份分析文件','Select one analysis file'))
  })
  document.addEventListener('visibilitychange', () => {
    if(document.hidden)handlers.hidden()
  })
  return {
    pick:()=>input.click(),
    set query(text:string){search.value=text},
    blur(){search.remove()},
    find(){
      search.ariaLabel=t('搜索回放','Search replay')
      if (!search.isConnected) document.body.append(search)
      search.focus({preventScroll:true})
      search.select()
    },
    ready(title:string){document.getElementById('hint')!.textContent=t('回放就绪 · ','Ready to replay · ')+title},
    get searching(){return document.activeElement===search}
  }
}

export { readJSON } from './replayFile.ts'

export function saveReport(report:ReplayReport,error:string){
    const content=JSON.stringify({...report,projectionError:error||undefined},null,2)
    const href=URL.createObjectURL(new Blob([content],{type:'application/json'}))
    const a=document.createElement('a')
    a.href=href
    a.download='Flex-Replay-Report.json'
    a.click()
    window.setTimeout(()=>URL.revokeObjectURL(href),1000)
  }
