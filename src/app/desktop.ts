// Imported only by the desktop launcher. Scene frames never receive a Python bridge.
import { definitionPicker, type Definitions, type Missing } from './desktopDefinitions'
import { t } from '../i18n'
import { button, item, modal } from './controls'
import { openLibraryStore } from '../flex/playback/libraryStore'
import type { ProtocolEntry } from '../flex/playback/libraryEntry'
import css from './desktop.css?inline'

type Value = string | number | boolean
type Parameter = {
  displayName: string
  variableName: string
  type: 'int' | 'float' | 'bool' | 'str' | 'csv_file'
  description?: string
  suffix?: string
  choices?: {displayName:string; value:Value}[]
  min?: number
  max?: number
  default?: Value
  value?: Value
}
type Source = {id:string; name:string; digest:string}
type Report = {
  result:{result:'ok'|'parameter-value-required'; runTimeParameters:Parameter[]; commands:unknown[]}
  key:string
}
type Entry = ProtocolEntry & {sourceDigest?:string}
declare global {
  interface Window {
    flexDesktop: {
      version:string
      checkUpdates():Promise<{state:'available'|'ahead'|'current';latest:string;summary?:string;format?:'msi'|'exe'}>
      openReleases():Promise<void>
      pick():Promise<Source|null>
      definitions(id:string,remove?:string):Promise<Definitions|null>
      analyze(id:string, values:Record<string,Value>, csv:string[]):Promise<Report|Missing>
      csv(id:string, name:string):Promise<string|null>
      release(id:string):Promise<void>
    }
  }
}
item(document.head,'style',css)

async function savedJSON(id:string) {
  const db = await openLibraryStore()
  try {
    const raw = await db.source(id)
    if (!raw) throw Error(t('找不到原记录','Original recording not found'))
    return raw
  } finally { db.close() }
}

async function savedParameters(id:string) {
  return JSON.parse(await savedJSON(id)).runTimeParameters as Parameter[]
}

// Export the selected variant as stored, without running Python or including our library metadata.
export async function exportAnalysis(entry:ProtocolEntry) {
  const raw = await savedJSON(entry.id)
  const url = URL.createObjectURL(new Blob([raw],{type:'application/json'}))
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = entry.filename.replace(/\.py$/i,'').slice(0,60) + '-' + entry.id.slice(8,16) + '-analysis.json'
    link.click()
  } finally { setTimeout(()=>URL.revokeObjectURL(url),30000) }
}

async function save(report:Report, source:Source, variant:string) {
  const [{makeRecording},{describe}] = await Promise.all([
    import('../flex/playback/timeline'), import('../flex/playback/libraryEntry'),
  ])
  const movie = makeRecording(report.result, source.name)
  const entry = describe(movie,report.result,source.name,'desktop-' + report.key,Date.now())
  const record = {...entry, sourceDigest:source.digest,
    title: variant ? entry.title + ' · ' + variant : entry.title}
  const db = await openLibraryStore()
  try { await db.save(record, JSON.stringify(report.result)) }
  finally { db.close() }
  return record
}

export async function prepareProtocol(previous:Entry|undefined, saved:(entry:Entry,replay:boolean)=>void) {
  const api = window.flexDesktop
  let source:Source|null = null
  let report:Report|undefined
  let busy = false
  let dirty = false
  let parameters:Parameter[] = []
  const files = new Set<string>()
  const values = new Map<string,Value>()
  const panel = modal(t('运行参数','Run parameters'),()=>{
    if (source) void api.release(source.id).catch(()=>{})
  })
  panel.classList.add('run-options')
  const name = item(panel,'strong',previous?.filename ?? t('本地 Python 协议','Local Python protocol'))
  const body = item(panel,'form')
  body.onsubmit = e=>e.preventDefault()
  const definitions=definitionPicker(panel,async remove=>{
    if(busy || !source)return
    busy=true
    update()
    try {
      const result=await api.definitions(source.id,remove)
      if(!result || !panel.open)return
      if(definitions.selected(result)){
        dirty=true
        info.classList.remove('error')
        info.textContent=t('耗材定义已更改，请重新分析。','Labware changed. Analyze again to verify the definitions.')
      }
    } catch(error){failure(error)}
    finally {busy=false;update()}
  })
  const info = item(panel,'p','','result')
  info.role = 'status'
  const actions = item(panel,'div','','foot')
  const cancel = button(actions,t('取消','Cancel'),()=>panel.close())
  const reset = button(actions,t('恢复默认','Reset defaults'),()=>draw(true))
  const store = button(actions,t('仅保存','Save only'),()=>commit(false))
  const primary = button(actions,'',()=> {
    if (!source) void pick()
    else if (!report || dirty || report.result.result !== 'ok') void analyze()
    else void commit(true)
  },'primary')
  const variant = document.createElement('input')
  variant.maxLength = 60
  variant.type = 'text'
  variant.placeholder = t('可选，例如方案 A','Optional, e.g. Version A')
  const intro = item(body,'p',t(
    '仅选择可信的 .py 文件。官方分析器将在本机以你的账户权限执行脚本。分析结果保存在本地，原脚本和 CSV 不会存入协议库。',
    'Choose only trusted .py files. The official analyzer runs Python locally with your permissions. The library saves the analysis, not your script or CSV files.'))
  if (previous) item(intro,'small',t('请重新选择原脚本，文件参数需重新指定。','Reselect the original script and any file inputs.'))

  function update() {
    const ready = report?.result.result === 'ok' && !dirty
    reset.hidden = busy || !parameters.length
    store.hidden = busy || !ready
    primary.disabled = busy
    primary.textContent = busy ? t('处理中…','Working…') : !source ? t('选择 .py 文件','Choose .py file')
      : !report ? t('分析协议','Analyze protocol') : ready ? t('保存并回放','Save and replay')
      : t('重新分析','Analyze again')
    panel.setAttribute('aria-busy',String(busy))
    body.inert = busy
    definitions.busy(busy)
  }
  function failure(error:unknown) {
    info.classList.add('error')
    info.textContent = String(error instanceof Error ? error.message : error)
      .replace(/^Error invoking remote method [^:]+:[^']+': (Error: )?/, '')
  }
  function changed() {
    dirty = true
    info.classList.remove('error')
    info.textContent = t('参数已更改，请重新分析。','Parameters changed. Analyze again to update the recording.')
    update()
  }
  async function pick() {
    busy=true
    update()
    try {
      const selected = await api.pick()
      if (!selected) return
      if (!panel.open) { await api.release(selected.id); return }
      if (previous?.sourceDigest && selected.digest !== previous.sourceDigest) {
        await api.release(selected.id)
        throw Error(t('脚本内容已变化，请作为新协议导入。','File changed. Import it as a new protocol.'))
      }
      source = selected
      definitions.show()
      name.textContent = selected.name
      body.replaceChildren()
      if (previous) {
        parameters = await savedParameters(previous.id)
        draw(false)
        info.textContent = t('已读取上次的参数，确认后重新分析。','Previous values loaded. Review and analyze again.')
      } else {
        item(body,'p',t('将使用官方默认参数进行首次分析。','The first analysis uses the official defaults.'))
        info.textContent = ''
      }
    } catch(error) { failure(error) }
    finally { busy=false; update() }
  }

  function draw(defaults:boolean) {
    body.replaceChildren()
    values.clear()
    if (defaults) files.clear()
    for (const p of parameters) {
      const key = p.variableName
      const row = item(body,'label')
      const title = item(row,'span',p.displayName)
      if (p.description) item(title,'small',p.description)
      const range = p.min !== undefined && p.max !== undefined ? p.min + ' – ' + p.max : ''
      if (range || p.suffix) item(title,'small',[range,p.suffix].filter(Boolean).join(' '))
      const value = defaults ? p.default : p.value ?? p.default
      function set(v:Value) { values.set(key,v); changed() }
      if (p.type === 'csv_file') {
        const choose = button(row,files.has(key) ? fileNames.get(key)! : t('选择 CSV','Choose CSV'),async()=>{
          if (!source) return
          try {
            const file = await api.csv(source.id,key)
            if (file) {
              choose.textContent = file
              fileNames.set(key,file)
              files.add(key)
              changed()
            }
          } catch(error) { failure(error) }
        },'csv')
        choose.setAttribute('aria-label',p.displayName)
        continue
      }
      if (value !== undefined) values.set(key,value)
      if (p.choices?.length) {
        const choices = p.choices
        const field = item(row,'select')
        choices.forEach((choice,i)=>{
          const option = item(field,'option',choice.displayName)
          option.value = String(i)
        })
        field.selectedIndex = choices.findIndex(c=>c.value === value)
        field.required = true
        field.onchange = ()=>set(choices[field.selectedIndex].value)
      } else {
        const field = item(row,'input')
        if (p.type === 'bool') {
          field.type='checkbox'
          field.checked = value === true
          field.onchange=()=>set(field.checked)
        } else {
          const numeric = p.type === 'int' || p.type === 'float'
          field.type = numeric ? 'number' : 'text'
          field.required = true
          if (numeric) {
            field.step=p.type === 'int' ? '1' : 'any'
            if (p.min !== undefined) field.min=String(p.min)
            if (p.max !== undefined) field.max=String(p.max)
          }
          field.value=String(value ?? '')
          field.oninput=()=>set(numeric ? field.valueAsNumber : field.value)
        }
      }
      row.querySelector('input,select')?.setAttribute('aria-label',p.displayName)
    }
    const caption = item(body,'label')
    item(caption,'span',t('方案名称','Version name'))
    caption.append(variant)
    if (defaults) changed()
  }
  const fileNames = new Map<string,string>()

  async function analyze() {
    if (busy || !source || !body.reportValidity()) return
    busy=true
    update()
    info.classList.remove('error')
    info.textContent=t('正在本机分析…','Analyzing locally…')
    definitions.clear()
    try {
      const next = await api.analyze(source.id,Object.fromEntries(values),[...files])
      if (!panel.open) return
      if ('missing' in next) {
        dirty=true
        definitions.failed(next)
        info.classList.add('error')
        info.textContent=t('请核对耗材定义，补充文件后重新分析。','Check the missing definitions, add files and analyze again.')
        return
      }
      report = next
      parameters = next.result.runTimeParameters ?? []
      dirty = false
      draw(false)
      if (next.result.result === 'parameter-value-required') {
        info.textContent = t('请补充所需参数或 CSV 文件后重新分析。','Provide the required values or CSV file and analyze again.')
      } else {
        info.textContent = t('分析完成 · ','Analysis complete · ') + next.result.commands.length + t(' 步',' steps')
      }
    } catch(error) { dirty=true;failure(error) }
    finally { busy=false; update() }
  }

  async function commit(replay:boolean) {
    if (!source || busy || dirty || report?.result.result !== 'ok') return
    busy=true
    update()
    cancel.disabled=true
    panel.oncancel=e=>e.preventDefault()
    try {
      const entry=await save(report,source,variant.value.trim())
      panel.close()
      saved(entry,replay)
    } catch(error) { failure(error) }
    finally { busy=false; cancel.disabled=false; panel.oncancel=null; update() }
  }
  update()
  primary.focus()
}
