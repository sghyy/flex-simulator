import { t } from '../i18n'
import { button, item, modal, select } from './controls'
import { directory as titles, clipInfo } from '../flex/playback/directory'
import { downloadLink } from './downloadLink'
import { catalogue } from './catalogue'
import { modeTitle, type Session } from './session'
import { defaultLook, ownLook, saveLook, lookControls } from './replayLook'
import { identity, parseReplayJSON, validatedRecordingData } from '../flex/playback/replayFile'
import type { ProtocolEntry } from '../flex/playback/libraryEntry'
import css from './replayLibrary.css?inline'

// Vite resolves fingerprinted URLs. Only the selected image is requested.
const highlight=(id:string)=>new URL(`./highlights/still-${id}.webp`,import.meta.url).href
const fallback=highlight('universal')

type Row = ProtocolEntry & {approximate?:number; wareCount?:number; stopStep?:number; file?:File}
type Start = (id:string,file:File|undefined,summary:Session['summary'],look:Session['look'])=>void
const source = (row:Row)=>row.builtin?(clipInfo(row.id)?'official':'demo'):row.id.startsWith('desktop-')?'python':'json'
const duration = (ms:number)=>{
  const seconds=Math.round(ms/1000)
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
}

export async function replayLibrary(last:string,back:()=>void,enter:Start) {
  let started=false
  const dialog=modal(modeTitle('replay'),()=>{if(!started)back()})
  dialog.classList.add('replay-library')
  dialog.replaceChildren()
  item(dialog,'style',css)
  const bar=item(dialog,'header')
  button(bar,t('← 主菜单','← Main menu'),()=>dialog.close(),'main-menu')
  const backToList=button(bar,t('← 返回列表','← Back to list'),()=>showList(),'back-list')
  item(bar,'h2',modeTitle('replay'))
  const importToggle=button(bar,t('＋ 导入','＋ Import'),()=>{
    importToggle.ariaExpanded=String(importToggle.ariaExpanded!=='true')
  },'toggle-import')
  importToggle.ariaExpanded='false'
  const imports=item(bar,'div','','imports')
  imports.id='replay-imports'
  importToggle.setAttribute('aria-controls',imports.id)
  const status=item(dialog,'small',t('打开本地协议库…','Opening local library…'),'library-status')
  status.role='status'
  const sidebar=item(dialog,'section','','catalog')
  const heading=item(sidebar,'div','','catalog-heading')
  item(heading,'h3',t('协议库','Library'))
  const count=item(heading,'span')
  const detail=item(dialog,'section','','recording')
  const backdrop=item(detail,'img')
  backdrop.alt=''
  backdrop.loading='lazy'
  backdrop.decoding='async'
  backdrop.onerror=()=>{
    if(backdrop.getAttribute('src')!==fallback)backdrop.src=fallback
    else backdrop.hidden=true
  }
  const info=item(detail,'div','','recording-info')
  function showList() {
    dialog.classList.remove('show-recording')
    sidebar.querySelector<HTMLElement>('.protocol-row[aria-pressed=true]')?.focus({preventScroll:true})
  }
  dialog.oncancel=e=>{
    if(backToList.offsetWidth){
      e.preventDefault()
      showList()
    } else if(importToggle.offsetWidth && importToggle.ariaExpanded==='true'){
      e.preventDefault()
      importToggle.ariaExpanded='false'
      importToggle.focus()
    }
  }
  try {
    const list=await catalogue()
    const desktop=import.meta.env.MODE==='desktop'?await import('./desktop'):null
    if(!dialog.open)return
    const entries:Row[]=list.entries
    const byId=new Map<string,Row>([...entries,...list.extras].map(row=>[row.id,row]))
    let active=last
    let pending=0
    status.textContent=list.available?'':t('无法持久保存记录','Storage unavailable. Recordings may not persist.')
    let browsing=!!clipInfo(last)
    let lastOfficial=''
    const tabs=item(sidebar,'nav')
    const playable=button(tabs,t('快捷访问','Quick access'),()=>switchList(false))
    const official=button(tabs,t('官方目录','Official library')+' · '+titles.length,()=>switchList(true))
    function switchList(index:boolean) {
      browsing=index
      search.value=''
      render()
      rows.scrollTop=0
    }
    const query=item(sidebar,'div','','catalog-query')
    const search=item(query,'input')
    search.type='search'
    const toggle=button(query,t('筛选','Filters'),()=>{
      toggle.ariaExpanded=String(toggle.ariaExpanded!=='true')
    },'toggle-filters')
    toggle.ariaExpanded='false'
    const tools=item(sidebar,'div','','filters')
    tools.id='replay-filters'
    toggle.setAttribute('aria-controls',tools.id)
    const sources={all:t('全部','All'),demo:t('内置演示','Built-in'),official:t('官方目录','Official library'),json:'JSON',python:'Python'}
    const sorts={recent:t('最近使用','Recent'),title:t('名称','Title'),steps:t('步骤数','Steps')}
    const filter=select(tools,t('来源','Source'),['all','demo','official','json','python'] as const,'all',id=>sources[id],()=>render())
    const sort=select(tools,t('排序','Sort'),['recent','title','steps'] as const,'recent',id=>sorts[id],()=>render())
    const rows=item(sidebar,'div','','catalog-rows')
    rows.ariaLabel=t('协议列表','Protocols')
    search.oninput=()=>render()
    function openDetails() {
      importToggle.ariaExpanded='false'
      dialog.classList.add('show-recording')
      detail.scrollTop=0
      if(backToList.offsetWidth)backToList.focus({preventScroll:true})
    }
    function play(row:Row,look:Session['look']) {
      started=true
      dialog.close()
      enter(row.id,row.file,{title:row.title,steps:row.steps,durationMs:row.durationMs||undefined},look)
    }
    function prepare(row?:Row) {
      void desktop?.prepareProtocol(row,(saved,replay)=>{
        if(!dialog.open)return
        if(replay)return play(saved,undefined)
        const index=entries.findIndex(r=>r.id===saved.id)
        if(index>=0)entries.splice(index,1)
        focusEntry(saved)
      })
    }
    function focusEntry(row:Row) {
      browsing=false
      entries.unshift(row)
      active=row.id
      search.value=''
      filter.value='all'
      sort.value='recent'
      render()
      rows.scrollTop=0
      openDetails()
    }
    function remove(row:Row) {
      const confirm=modal(t('移除这份记录？','Remove recording?'),()=>{})
      item(confirm,'p',row.title)
      const foot=item(confirm,'div','','foot')
      button(foot,t('取消','Cancel'),()=>confirm.close()).focus()
      button(foot,t('移除','Remove'),async()=>{
        confirm.close()
        try {
          if(!row.file) { await list.remove(row.id); saveLook(row.id) }
          entries.splice(entries.indexOf(row),1)
          render()
          showList()
        } catch { status.textContent=t('移除失败','Could not remove this recording') }
      },'primary')
    }
    function details(row:Row) {
      active=row.id
      if(browsing)lastOfficial=active
      backdrop.hidden=false
      const url=row.builtin?highlight(row.id):fallback
      if(backdrop.src!==url)backdrop.src=url
      for(const b of rows.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.id===active))
      info.replaceChildren()
      item(info,'div',sources[source(row)],'eyebrow')
      item(info,'h3',row.title)
      const summary=[t(row.steps+' 步',row.steps+' steps')]
      if(row.durationMs)summary.push(duration(row.durationMs))
      const count=row.wareCount??row.labware.length
      if(count)summary.push(t(count+' 件耗材',count+' labware'))
      if(row.hasParameters)summary.push(t('包含参数','Parameters'))
      item(info,'p',summary.join('  ·  '))
      if(row.author || row.description)item(info,'small',[row.author,row.description].filter(Boolean).join(' · ').slice(0,200))
      if(row.approximate)item(info,'small',t('部分耗材使用近似模型','Includes approximate labware models'))
      if(row.stopStep)item(info,'small',t('仅前段可回放。原分析在第 '+row.stopStep+' 步记录了失败。','Partial replay. The source records a failure at step '+row.stopStep+'.'),'notice')
      if(row.stop)item(info,'small',t('回放中断于第 '+row.stop.step+' 步','Replay stops at step '+row.stop.step),'notice')
      if(row.builtin && !desktop)item(info,'small',t('开始回放时按需加载本条数据。','Replay data loads on demand when you start.'))
      const actions=item(info,'div','','record-actions')
      if(desktop && source(row)==='python'){
        if(row.hasParameters)button(actions,t('调整参数','Edit parameters'),()=>prepare(row))
        button(actions,t('导出分析 JSON','Export analysis JSON'),async()=>{
          try { await desktop.exportAnalysis(row) }
          catch {status.textContent=t('无法导出分析结果','Could not export the saved analysis')}
        })
      }
      if(!row.builtin)button(actions,t('从本机移除','Remove from library'),()=>remove(row))
      const options=item(info,'div','','record-options')
      let personal=!!ownLook(active)
      let draft=ownLook(active)??defaultLook()
      function save() {
        if(!saveLook(personal?row.id:'',draft))status.textContent=t('偏好仅本次生效','Preferences apply to this session only')
      }
      function controls() {
        options.replaceChildren()
        select(options,t('渲染设置','Rendering'),[false,true],personal,
          own=>own?t('仅此协议','This protocol'):t('回放默认','Playback defaults'),own=>{
            personal=own
            if(own)save()
            else {
              if(!saveLook(row.id))status.textContent=t('无法清除偏好','Could not clear preferences')
              draft=defaultLook()
            }
            controls()
          })
        lookControls(options,draft,save,personal)
        item(options,'small',personal?t('独立保存。切回默认将移除本协议设置。','Saved separately. Switching back clears this override.'):
          t('修改将同步到所有使用默认设置的协议。','Changes apply to all protocols using defaults.'))
      }
      controls()
      button(item(info,'div','','start-bar'),row.stopStep?t('回放有效前段','Play available steps'):t('开始回放','Start replay'),()=>play(row,{personal,value:draft}),'primary start-replay')
      detail.scrollTop=0
    }
    function render() {
      dialog.classList.remove('show-recording')
      toggle.hidden=browsing
      toggle.classList.toggle('active',filter.value!=='all'||sort.value!=='recent')
      const term=search.value.trim().toLowerCase()
      playable.setAttribute('aria-pressed',String(!browsing))
      official.setAttribute('aria-pressed',String(browsing))
      tools.hidden=browsing
      search.placeholder=search.ariaLabel=browsing?t('搜索官方标题','Search official titles'):t('搜索协议、文件或作者','Search title, file or author')
      rows.replaceChildren()
      if(browsing){
        const results=titles.filter(ref=>ref.title.toLowerCase().includes(term))
        count.textContent=results.length+' / '+titles.length
        for(const ref of results) {
          const row=byId.get(ref.id)!
          const b=button(rows,'',()=>{details(row);openDetails()},'protocol-row')
          b.dataset.title=ref.title
          b.dataset.id=ref.id
          item(b,'strong',ref.title)
          item(b,'small',[t(row.steps+' 步',row.steps+' steps'),duration(row.durationMs),
            row.stopStep?t('仅前段','Partial replay'):t('可回放','Playable')].join(' · '))
        }
        const selected=results.find(r=>r.id===lastOfficial)??results.find(r=>r.id===active)??results[0]
        if(selected)return details(byId.get(selected.id)!)
        return empty()
      }
      const matches=entries.filter(r=>(filter.value==='all'||filter.value===source(r)) &&
        [r.title,r.filename,r.author].some(s=>s?.toLowerCase().includes(term)))
      if(sort.value==='title')matches.sort((a,b)=>a.title.localeCompare(b.title))
      if(sort.value==='steps')matches.sort((a,b)=>b.steps-a.steps)
      count.textContent=matches.length+' / '+entries.length
      for(const row of matches){
        const b=button(rows,'',()=>{details(row);openDetails()},'protocol-row')
        b.dataset.id=row.id
        item(b,'strong',row.title)
        item(b,'span',row.durationMs?duration(row.durationMs):'—')
        item(b,'small',[sources[source(row)],t(row.steps+' 步',row.steps+' steps'),row.builtin?'':row.filename].filter(Boolean).join(' · '))
      }
      const current=matches.find(r=>r.id===active)??matches[0]
      if(current)details(current)
      else empty()
    }
    function empty(){
      info.replaceChildren()
      backdrop.hidden=true
      const message=item(rows,'div','','empty-list')
      for(const parent of [info,message]){
        item(parent,'h3',t('没有匹配的协议','No matching protocols'))
        button(parent,t('清除筛选','Clear filters'),()=>{
          filter.value='all'
          search.value=''
          render()
          search.focus()
        })
      }
    }
    async function python(){
      if(desktop)return prepare()
      const {pythonGuide}=await import('./pythonGuide')
      if(dialog.open && !document.querySelector('dialog.python-guide[open]'))pythonGuide()
    }
    async function stage(file:File) {
      const request=++pending
      status.textContent=t('正在读取分析结果…','Reading analysis…')
      try {
        const text=await file.text()
        const data=validatedRecordingData(parseReplayJSON(text))
        const id=await identity(text)
        if(request!==pending || !dialog.open)return
        status.textContent=''
        const saved=entries.find(r=>r.id===id)
        if(saved) {
          entries.splice(entries.indexOf(saved),1)
          focusEntry(saved)
        } else focusEntry({id,file,title:typeof data.metadata?.protocolName==='string'?data.metadata.protocolName:file.name,
          filename:file.name,steps:data.commands.length,durationMs:0,hasParameters:!!data.runTimeParameters?.length,
          importedAt:Date.now(),hardware:[],deckSlots:[],labware:[],builtin:false})
      } catch (error) {
        if(request===pending)status.textContent=error instanceof Error?error.message:t('无法读取分析文件','Cannot read analysis')
      }
    }
    const picker=item(dialog,'input')
    picker.type='file'
    picker.accept='.json'
    picker.hidden=true
    picker.onchange=()=>{const file=picker.files?.[0];picker.value='';if(file)void stage(file)}
    button(imports,t('导入分析文件','Import analysis JSON'),()=>picker.click())
    button(imports,t('导入 Python 协议','Import Python protocol'),python)
    if(!desktop)downloadLink(imports,'desktop-download')
    imports.onclick=()=>{importToggle.ariaExpanded='false'}
    dialog.ondragover=e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()}
    dialog.ondrop=e=>{
      e.preventDefault()
      const files=e.dataTransfer?.files
      if(files?.length!==1)return
      const file=files[0]
      if(/\.py$/i.test(file.name)) void python()
      else if(/\.json$/i.test(file.name))void stage(file)
      else status.textContent=t('请选择 .json 或 .py 文件','Choose a .json or .py file')
    }
    render()
    rows.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  } catch {status.textContent=t('无法打开协议库，请稍后重试','Unable to open the library. Try again later.')}
}
