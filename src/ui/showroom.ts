import { changedPositions, planShowroomEdit, showroomOptions, showroomSeats } from './showroomSeats.ts'
import { showroomStackers } from './showroomStacker.ts'
import { appearances, type AppearanceId } from '../appearance/catalog'
export { createAppearance } from '../flex/visual/appearance'
import { inFullscreen, canFullscreen } from './fullscreen.ts'
import { button, item, modal } from '../app/controls.ts'
import {
  base, category, deck, presets, reservedBy, tools, wares, type Preset,
} from '../flex/runtime/assembly.ts'
import { locale, t } from '../i18n.ts'
import { assetURL } from '../world/assetURL.ts'
import type { Command, Menu } from './hudTypes.ts'
import { groupTitle, layerTitle, partCaption, partName, presetTitle, sceneMessage, shortName, slotTitle } from './sceneText.ts'
import { configurationRows, showroomFrame, sideSpace, stackLayers } from './showroomLayout.ts'
import { inventoryRows, showroomPhoto } from './showroomPhoto.ts'
import css from './showroom.css?inline'

type Step = 'appearance' | 'tools' | 'deck' | 'summary'

type Inspection = {
  hopper: Parameters<typeof showroomStackers>[2]
  start: () => ((dx:number,dy:number)=>void) | undefined
  restore: () => void
}

export function mountShowroom(canvas: HTMLCanvasElement, s: Menu, actions: Command,
  redraw: () => void, inspection: Inspection) {
  item(document.head, 'style', css)
  const root = item(document.body, 'main')
  root.id = 'showroom'
  const notice = item(root, 'div', '', 'sr-note')
  const status = item(notice,'span')
  const undo = button(notice,t('撤销','Undo'),()=>actions.history('undo'))
  const content = item(root, 'div')
  const stackers = showroomStackers(s,actions,inspection.hopper,()=>{last='';update()},redraw)
  let choosing = false
  let summary = false
  let capture: 'sheet' | 'photo' | 'onboard' | undefined
  let saving = false
  let last = ''
  let assembly = s.state
  let affected: string[] = []
  let undoTarget: Menu['state'] | undefined
  notice.setAttribute('role','status')
  let lastStep = ''
  let camera = -1
  let restoreTimer = 0
  function reveal() {
    clearTimeout(restoreTimer)
    document.body.classList.remove('sr-rotating')
  }
  function inspecting() {
    if (s.deckCamera?.active() || s.selected || s.settingsPage || s.hidden || saving) return
    document.body.classList.add('sr-rotating')
    clearTimeout(restoreTimer)
    restoreTimer = window.setTimeout(reveal, 850)
  }
  // Gesture activity drives the fade, not RAF. An idle scene can stay asleep.
  canvas.addEventListener('pointermove',event=>{
    if (event.buttons || event.pointerType === 'touch') inspecting()
  },{passive:true})
  canvas.addEventListener('wheel', inspecting, {passive:true})
  canvas.addEventListener('pointercancel',reveal)
  window.addEventListener('blur',reveal)
  window.addEventListener('keydown',reveal,true)
  root.addEventListener('focusin',reveal)
  const finishName = () => appearances[s.appearance ?? 'flex']
  const step = (): Step => choosing ? 'appearance' : summary ? 'summary' : tools.includes(s.selected!) ? 'tools' : 'deck'

  function area() {
    const current = step()
    if(current==='deck' && s.selected?.endsWith('4') && s.state[s.selected[0]+'3']?.part.startsWith('stacker'))
      return ('hopper'+s.selected[0]) as 'hopperA'|'hopperB'|'hopperC'|'hopperD'
    if (current === 'appearance') return 'summary' as const
    return !summary && s.selected === 'roof' ? 'roof' as const : current
  }

  // Handle only primary drags on the model. The regular orbit controller is
  // locked during configuration and panel touches keep native scrolling.
  let drag: { id:number; x:number; y:number; moved:boolean; turn:(dx:number,dy:number)=>void } | undefined
  function stopDrag(event?: PointerEvent) {
    if (!drag || (event && drag.id !== event.pointerId)) return
    const {id,moved} = drag
    drag = undefined
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    if (moved) {
      reveal()
      inspection.restore()
    }
  }
  window.addEventListener('pointerdown',event=>{
    if (event.target!==canvas || !s.selected || drag || !event.isPrimary || event.button!==0 ||
        s.busy || saving || document.querySelector('dialog[open]')) return
    const turn = inspection.start()
    if (!turn) return
    canvas.setPointerCapture(event.pointerId)
    drag = {id:event.pointerId,x:event.clientX,y:event.clientY,moved:false,turn}
  },true)
  window.addEventListener('pointermove',event=>{
    if (!drag || event.pointerId!==drag.id) return
    const dx=event.clientX-drag.x, dy=event.clientY-drag.y
    if (!drag.moved && Math.hypot(dx,dy)<4) return
    drag.moved = true
    document.body.classList.add('sr-rotating')
    drag.turn(dx,dy)
  },true)
  window.addEventListener('pointerup',stopDrag,true)
  window.addEventListener('pointercancel',stopDrag,true)
  canvas.addEventListener('lostpointercapture',stopDrag)
  window.addEventListener('blur',()=>stopDrag())
  window.addEventListener('resize',()=>stopDrag())
  document.addEventListener('visibilitychange',()=>stopDrag())

  function measure() {
    const frame = showroomFrame(canvas.clientWidth, canvas.clientHeight)
    root.style.setProperty('--panel', frame.panel + 'px')
    root.classList.toggle('sr-bottom', frame.bottom)
    const space = sideSpace(canvas.clientWidth,canvas.clientHeight)
    root.classList.toggle('sr-wide',space>0)
    root.style.setProperty('--rail',space+'px')
  }
  window.addEventListener('resize', measure)
  measure()

  function select(slot: string) {
    choosing = summary = false
    actions.config(slot)
  }
  function navigate(next: Step) {
    choosing = next === 'appearance'
    summary = next === 'summary'
    actions.config(summary ? s.selected ?? 'left' : next === 'deck' ? 'A1' : 'left')
    content.querySelector<HTMLElement>('[data-step="'+next+'"]')?.focus()
  }
  function finish() {
    if (saving || s.busy) return
    choosing = summary = false
    actions.config(null)
    canvas.focus({preventScroll:true})
  }
  function choose(part: string | null) {
    const slot = s.selected!
    if (s.busy) return
    let plan
    try {
      plan = planShowroomEdit(s.state,slot,part)
    } catch (error) {
      actions.announce(error instanceof Error ? error.message : t('无法更新配置','Unable to update layout'))
      return
    }
    if (!plan) return
    const apply = () => {
      if (s.state!==plan.initial || s.selected!==slot) return
      undoTarget = plan.next
      actions.editShowroom(plan)
    }
    if (!plan.removed.length) return apply()
    const dialog = modal(t('确认更改','Confirm change'),()=>{})
    dialog.classList.add('sr-impact')
    dialog.querySelector('.eyebrow')!.textContent = layerTitle(slot)
    item(dialog,'strong',part ? t('安装','Install')+' · '+partName(part) : t('移除当前部件','Remove selected part'))
    item(dialog,'p',t('以下内容也会被移除','This will also remove'))
    const list = item(dialog,'ul')
    for (const {slot,part,count} of plan.removed) {
      const row = item(list,'li')
      item(row,'span',layerTitle(slot)+(count ? t(' · 仓内',' · Inventory') : ''))
      item(row,'span',partName(part)+(count ? ' × '+count : ''))
    }
    const foot = item(dialog,'div','','foot')
    button(foot,t('取消','Cancel'),()=>dialog.close()).focus()
    button(foot,t('确认更改','Confirm change'),()=>{dialog.close();apply()},'primary')
  }
  function requestPhoto(sheet: boolean) {
    if (saving || s.busy) return
    capture = sheet ? 'sheet' : s.deckCamera?.active() ? 'onboard':'photo'
    saving = true
    update()
    redraw()
  }
  function photoFailed() {
    capture = undefined
    saving = false
    actions.announce(t('图片生成失败，请重试','Image export failed. Try again.'))
  }
  function afterRender(moving: boolean) {
    if (!capture || moving) return
    const kind = capture
    capture = undefined
    try {
      showroomPhoto(canvas, s.state, kind, s.appearance)
      saving = false
      update()
    } catch { photoFailed() }
  }

  function sides() {
    const left = item(content,'aside','','sr-side sr-left')
    const right = item(content,'aside','','sr-side sr-right')
    const installed = configurationRows(s.state)
    item(left,'h2',t('选配','Configure'))
    const finish = button(left,'',()=>navigate('appearance'))
    finish.dataset.quick = 'appearance'
    item(item(finish,'span',t('外观','Finish')),'small',finishName())
    item(finish,'span','›')
    const count = Object.keys(showroomSeats(s.state)).filter(id=>!tools.includes(id)).length
    for (const key of [...tools,'deck']) {
      const slot = s.state[key]
      const b = button(left,'',()=>key==='deck' ? navigate('deck') : select(key))
      b.dataset.quick = key
      const name = item(b,'span',key==='deck' ? t('甲板','Deck') : slotTitle(key))
      const owner = reservedBy(s.state,key)
      item(name,'small',key==='deck' ? t('已装 '+count+' 件',count+' installed') :
        owner ? t('联占','Shared mount') : slot ? partName(slot.part) : t('未选配','Empty'))
      item(b,'span',slot || key==='deck' || owner ? '›' : '+')
    }
    item(right,'h2',t('当前配置','Configuration'))
    const list = item(right,'div','','sr-list')
    const base = item(list,'div','','sr-line')
    item(base,'span',finishName())
    item(base,'strong','× 1')
    for (const {part,positions} of installed) {
      const row = item(list,'div','','sr-line')
      const title = item(row,'div',partName(part))
      item(title,'small',positions.map(layerTitle).join(' · '))
      item(row,'strong','× '+positions.length)
    }
    for(const entry of inventoryRows(s.state)){
      const line=item(list,'div','','sr-line')
      item(item(line,'div',entry.name),'small',entry.location)
      item(line,'strong','× '+entry.count)
    }
    button(right,t('查看清单与出图','Review & export')+'  →',()=>navigate('summary'),'sr-review')
  }

  function observe() {
    const onboard=s.deckCamera?.active()
    if(!onboard)sides()
    const brand = item(content,'div','','sr-brand')
    item(brand,'strong',finishName())
    item(brand,'span',onboard?t('机内摄像头','Onboard camera'):t('产品展厅','Showroom'))
    if (canFullscreen()) button(content,inFullscreen()
      ? t('退出全屏','Exit full screen') : t('全屏','Full screen'),actions.immersive,'sr-full')
    const bar = item(content,'div','','sr-bar')
    if(onboard){
      button(bar,t('返回展厅','Exit camera'),s.deckCamera!.leave).dataset.exitCamera=''
      button(bar,t('摄像头设置','Camera settings'),s.deckCamera!.settings).dataset.cameraSettings=''
      button(bar,t('拍照','Photo'),()=>requestPhoto(false),'sr-primary').dataset.photo='onboard'
      return
    }
    stackers.controls(content,select)
    const views = item(bar,'div','','sr-views')
    const names = [t('整机','Overview'),t('舱内','Interior'),t('甲板','Deck'),t('屏幕','Display')]
    names.forEach((name,i)=>{
      const b = button(views,name,()=>actions.camera(i))
      b.dataset.view = String(i)
      b.setAttribute('aria-pressed', String(i === camera))
    })
    if(s.deckCamera)button(views,t('机内摄像头','Onboard'),s.deckCamera.enter).dataset.view='onboard'
    button(bar,t('拍照','Photo'),()=>requestPhoto(false),'sr-photo').dataset.photo = 'scene'
    button(bar,t('配置清单','Summary'),()=>navigate('summary')).dataset.summary = ''
    button(bar,t('开始配置','Configure')+'  →',()=>navigate('appearance'),'sr-primary').dataset.configure = ''
  }

  function overview(parent: HTMLElement) {
    const rows = configurationRows(s.state)
    const row = (name: string, location: string, count: number) => {
      const line = item(parent,'div','','sr-line')
      const title = item(line,'div',name)
      item(title,'small',location)
      item(line,'strong','× '+count)
    }
    row(finishName(), t('主机外观','Instrument finish'),1)
    for (const {part,positions} of rows)
      row(partName(part),positions.map(layerTitle).join(' · '),positions.length)
    for(const entry of inventoryRows(s.state))row(entry.name,entry.location,entry.count)
    const files = item(parent,'div','','sr-files')
    button(files,t('保存到浏览器','Save layout'),()=>actions.file('save'))
    button(files,t('导出配置文件','Export JSON'),()=>actions.file('export'))
    button(parent,t('预览整机图与清单','Preview image with list')+'  →',()=>requestPhoto(true),'sr-export').dataset.photo = 'sheet'
  }

  function positions(parent: HTMLElement, slot: string, tool: boolean) {
    const seats = showroomSeats(s.state)
    const grid = item(parent,'div','','sr-grid')
    for (const key of tool ? tools : deck) {
      const owner = reservedBy(s.state,key)
      const part = seats[owner ?? key]
      const b = button(grid,slotTitle(key),()=>select(key))
      b.dataset.slot = key
      b.setAttribute('aria-pressed', String(key === base(slot)))
      const detail = owner ? t('联占','Shared')+' · '+slotTitle(owner) : part ? shortName(part) : '＋'
      item(b,'small',detail)
      const stack = part && !tool ? stackLayers(s.state,key,seats).filter(id=>seats[id]) : []
      if (stack.length > 1) {
        item(b,'span',String(stack.length),'sr-depth').ariaLabel =
          t(stack.length+' 层',stack.length+' layers')
      }
      const fitted = stack.length ? stack.map(id=>partName(seats[id])) : part ? [partName(part)] : []
      b.title = [slotTitle(key),...fitted].join(' · ')
    }
    if (tool) return
    const layers = stackLayers(s.state, slot, seats)
    if (layers.length < 2) return
    const group = item(parent,'section','','sr-stack')
    const header = item(group,'div','','sr-stack-head')
    const title = slotTitle(slot) + ' · ' + t('装配层级','Stack')
    group.ariaLabel = title
    item(header,'strong',title)
    button(header,t('切换位置 ↑','Change slot ↑'),()=>{
      parent.scrollTop = 0
      grid.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true})
    })
    for (const [index,key] of layers.entries()) {
      const part = seats[key]
      const active = key===slot || key===reservedBy(s.state,slot)
      const b = button(group,'',()=>select(key))
      b.dataset.layer = key
      b.setAttribute('aria-pressed',String(active))
      item(b,'span',String(index+1),'sr-level')
      if (part) {
        item(b,'span',partCaption(part))
        b.title = partName(part)
      } else {
        const groups = [...new Set(showroomOptions(s.state,key,seats).map(category))]
        const label = groups.length === 1 ? groupTitle(groups[0]) : t('兼容部件','compatible parts')
        item(b,'span',t('＋ 添加'+label,'＋ Add '+label.toLowerCase()))
        b.classList.add('sr-open-layer')
      }
      item(b,'span',active?'●':'›').ariaHidden = 'true'
    }
  }

  function catalogue(parent: HTMLElement, slot: string) {
    const seats = showroomSeats(s.state)
    const part = seats[reservedBy(s.state,slot) ?? slot]
    const heading = item(parent,'div','','sr-heading')
    const choices = showroomOptions(s.state,slot,seats)
    const upper = slot.endsWith('+')
    const showAll = slot.endsWith('4') || (upper && choices.length <= 12)
    const groupFor = (key:string) => !upper && category(key)==='固定件' ? '模块' : category(key)
    const empty = upper ? t('选择兼容部件','Choose a compatible part') : t('未选配','Empty')
    item(heading,'strong',layerTitle(slot)+'  /  '+(part ? partName(part) : empty))
    if (part) button(heading,t('移除','Remove'),()=>choose(null)).dataset.remove = ''
    const groups = Array.from(new Set(choices.map(groupFor)))
    const current = s.group && groups.includes(s.group) ? s.group :
      part ? groupFor(part) : groups.includes('模块') ? '模块' : groups[0]
    if (!showAll && groups.length > 1) {
      const field = item(parent,'select')
      field.ariaLabel = t('类别','Category')
      for (const group of groups) {
        const o = item(field,'option',group==='模块' && choices.some(p=>category(p)==='固定件')
          ? t('模块和固定件','Modules & fixtures') : groupTitle(group))
        o.value = group
        o.selected = group === current
      }
      field.onchange = () => actions.browse(field.value,0)
    }
    const cards = item(parent,'div','','sr-cards')
    for (const key of choices.filter(k=>showAll || groupFor(k)===current)) {
      const b = button(cards,'',()=>choose(key))
      b.dataset.part = key
      b.setAttribute('aria-pressed', String(part===key))
      const img = item(b,'img')
      img.alt = ''
      img.loading = 'lazy'
      img.src = assetURL('cards/'+key+'.webp')
      if (showAll && groups.length > 1) item(b,'small',groupTitle(category(key)))
      item(b,'span',partName(key))
      if (wares.get(key)?.approximate) item(b,'small',t('近似外观','Approximate model'))
    }
  }

  function finishes(parent: HTMLElement) {
    const cards = item(parent,'div','','sr-finishes')
    for (const id of Object.keys(appearances) as AppearanceId[]) {
      const active = id === (s.appearance ?? 'flex')
      const card = button(cards,'',()=>actions.setAppearance(id))
      card.dataset.appearance = id
      card.setAttribute('aria-pressed',String(active))
      const img = item(card,'img')
      img.alt = ''
      img.src = new URL(`./finishes/${id}.webp`,import.meta.url).href
      item(card,'strong',appearances[id])
      item(card,'small',id === 'flex' ? t('石墨黑 · 银灰','Graphite · Silver') : t('瓷白 · 海蓝','Porcelain · Blue'))
    }
    item(parent,'p',t('涂装随配置保存。甲板和耗材保持原色。','The finish is saved with your layout. Deck and labware retain their original colors.'),'sr-finish-note')
    if (s.appearance === 'aaw' && Object.values(s.state).some(entry=>entry?.part.startsWith('head')))
      item(parent,'p',t('96 通道移液器保留 Flex 原色。','The 96-channel pipette retains its Flex finish.'),'sr-finish-note')
  }

  function configure() {
    const panel = item(content,'section','','sr-panel')
    panel.ariaLabel = t('产品配置','Product configuration')
    const tip = item(content,'div',t('拖动查看，松开复位','Drag to inspect · Release to reset'),'sr-drag-tip')
    tip.ariaHidden = 'true'
    const header = item(panel,'header')
    item(header,'strong',t('配置设备','Configure'))
    const files = item(header,'select')
    files.ariaLabel = t('载入方案','Load layout')
    const entries = [['',t('载入方案','Load layout')],['load',t('浏览器存档','Saved layout')],
      ['import',t('导入文件','Import JSON')],...Object.keys(presets).map(k=>[k,presetTitle(k as Preset)])]
    for (const [id,label] of entries) item(files,'option',label).value = id
    files.onchange = () => {
      const id = files.value
      files.value = ''
      if (!id) return
      if (id==='load'||id==='import') actions.file(id)
      else actions.preset(id as Preset)
    }
    const tabs = item(panel,'nav')
    const labels = {appearance:t('外观','Finish'),tools:t('工具','Tools'),deck:t('甲板','Deck'),summary:t('清单','Summary')}
    for (const key of Object.keys(labels) as Step[]) {
      const b = button(tabs,labels[key],()=>navigate(key))
      b.dataset.step = key
      b.setAttribute('aria-pressed', String(step()===key))
    }
    const body = item(panel,'div','','sr-body')
    if (choosing) finishes(body)
    else if (summary) overview(body)
    else {
      positions(body,s.selected!,step()==='tools')
      stackers.editor(body,s.selected!,select)
      catalogue(body,s.selected!)
    }
    const footer = item(panel,'footer')
    button(footer,t('撤销','Undo'),()=>actions.history('undo')).disabled = !s.canUndo
    button(footer,t('重做','Redo'),()=>actions.history('redo')).disabled = !s.canRedo
    if (!summary) button(footer,t('下一步','Next')+' →',()=>navigate(choosing?'tools':step()==='tools'?'deck':'summary'))
    button(footer,t('完成','Done'),finish,'sr-primary').dataset.done = ''
  }

  function update() {
    if (!s.selected || s.busy) stopDrag()
    if (!drag && (s.selected || s.settingsPage || s.hidden)) reveal()
    root.hidden = !!s.settingsPage || s.hidden
    const message = saving ? t('正在生成图片…','Creating image…') : s.busy
      ? (s.pending ? t('载入中','Loading')+' · '+partName(s.pending) : t('正在更新配置…','Updating layout…'))
      : sceneMessage(s.message)
    const changed = s.state!==assembly && s.selected && !choosing && !summary
    if (changed) affected = changedPositions(assembly,s.state)
    else if (!s.message || !s.selected || s.busy) affected = []
    const feedback = message && affected.length ? message+' · '+affected.map(slotTitle).join(' / ') : message
    if (status.textContent!==feedback) status.textContent = feedback
    if (!s.busy && (!message || s.state!==undoTarget)) undoTarget = undefined
    undo.hidden = !affected.length || s.state!==undoTarget || !s.canUndo || s.busy
    undo.textContent = t('撤销','Undo')
    notice.hidden = !message
    content.inert = saving || s.busy
    root.classList.toggle('sr-editing',!!s.selected)
    stackers.sync(step()==='deck')
    const current = [locale(),s.open,s.deckCamera?.active(),s.selected,choosing,s.appearance,summary,s.group,s.index,s.canUndo,s.canRedo,inFullscreen()].join('|')
    if (last===current && s.state===assembly) return
    const previous = content.querySelector('.sr-body')
    const top = lastStep === step() ? previous?.scrollTop ?? 0 : 0
    lastStep = step()
    last = current
    assembly = s.state
    camera = s.index
    const focus = document.activeElement
    const focusKey = focus instanceof HTMLElement && content.contains(focus)
      ? JSON.stringify([focus.tagName,focus.dataset,focus.ariaLabel,focus.innerText]) : ''
    content.replaceChildren()
    if (s.selected) configure()
    else observe()
    const body = content.querySelector<HTMLElement>('.sr-body')
    if (body) {
      if (changed) {
        const seats = showroomSeats(s.state)
        for (const cell of body.querySelectorAll<HTMLElement>('[data-slot]')) {
          const key = cell.dataset.slot!
          if (affected.includes(key)) cell.dataset.change = seats[key] || reservedBy(s.state,key) ? 'fitted' : 'cleared'
        }
      }
      body.scrollTop = top
      const stack = body.querySelector<HTMLElement>('.sr-stack')
      if (stack && (previous?.querySelector('[data-layer][aria-pressed=true]') as HTMLElement | null)?.dataset.layer !== s.selected) {
        // Keep the selected layer and its choices in view even after a pick
        // far down the catalogue. The grid remains reachable above the stack.
        const active = stack.querySelector<HTMLElement>('[aria-pressed=true]')!
        const first = body.querySelector<HTMLElement>('.sr-hopper, [data-part]')
        const start = stack.getBoundingClientRect().top - 4
        const end = first?.getBoundingClientRect().bottom ?? start
        const limit = active.getBoundingClientRect().top - 4
        const target = Math.min(limit, Math.max(start, end - body.clientHeight + 4))
        body.scrollTop += target - body.getBoundingClientRect().top
      }
    }
    if (focusKey) {
      const matching = Array.from(content.querySelectorAll<HTMLElement>('button,select')).find(el=>
        JSON.stringify([el.tagName,el.dataset,el.ariaLabel,el.innerText])===focusKey)
      const fallback = content.querySelector<HTMLElement>('[data-layer][aria-pressed=true]') ??
        content.querySelector<HTMLElement>('[data-slot][aria-pressed=true]')
      ;(matching ?? fallback)?.focus({preventScroll:true})
    }
  }

  canvas.addEventListener('click',()=>{ if (s.hidden) actions.hide() })
  window.addEventListener('keydown', e => {
    if (s.settingsPage || document.querySelector('dialog[open]') || e.repeat || e.altKey || saving) return
    if (drag) stopDrag()
    const key = e.key.toLowerCase()
    if (e.ctrlKey || e.metaKey) {
      if (key==='z' && s.selected && !s.busy) {
        e.preventDefault()
        actions.history(e.shiftKey ? 'redo' : 'undo')
      }
      return
    }
    if (s.busy || (e.target instanceof HTMLSelectElement && key !== 'escape')) return
    if(s.deckCamera?.active()){
      if(key==='escape'||key==='5') { e.preventDefault(); e.stopImmediatePropagation(); s.deckCamera.leave() }
      else if(key==='h') actions.hide()
      return
    }
    if (s.selected) {
      if (key==='escape' || key==='c') finish()
    } else if (key==='c') navigate('appearance')
    else if(key==='5')s.deckCamera?.enter()
    else if (/^[1-4]$/.test(key)) actions.camera(Number(key)-1)
    else if (key==='h') actions.hide()
  })
  update()
  return {update,afterRender,area,tick:stackers.tick,photoFailed,needsSheet:()=>capture==='sheet'}
}
export { showroomFrame, sideSpace }
