import { defaultRecording } from '../flex/playback/builtins.ts'
import { t } from '../i18n.ts'
import { partName, slotTitle } from '../ui/sceneText.ts'
import { labChecklist } from '../ui/labChecklist.ts'
import { button, item, modal, select } from './controls.ts'
import type { FilePlayback } from '../flex/playback/player.ts'
import type { Screen } from '../flex/display/screen.ts'
import css from './lab.css?inline'

type Page = Parameters<Screen['guideTo']>[0]
type Host = {
  focus(): void
  visit(page:Page,id:string):boolean
  busy():boolean
  notify(text:string):void
}

export function labGuide(player: FilePlayback, host: Host) {
  item(document.head,'style',css)
  const port = player.onboard
  const selected = () => port.detail(player.labSelection) ?? port.detail(defaultRecording)!
  function status() {
    const {check} = selected()
    return check.ready ? t('装配匹配','Matched') : t('待处理 ','To fix · ')+check.problems.length
  }
  function open() {
    if (document.querySelector('dialog[open]')) return
    if (host.busy()) return host.notify(t('请先完成当前操作或放下手中物品。','Finish the current action or put down the item first.'))
    const panel = modal(t('实验室引导','Lab guide'),host.focus)
    panel.classList.add('lab-guide')
    panel.addEventListener('keydown',e=>e.stopPropagation())
    const entries = port.list()
    const ids = entries.map(entry=>entry.id)
    select(panel,t('练习协议','Protocol'),ids,selected().entry.id,id=>{
      const entry = entries[ids.indexOf(id)]
      return (entry.builtin?t('内置 · ','Demo · '):'')+entry.title
    },id=>{port.selected?.(id);draw()})
    const body = item(panel,'div','','lab-checklist')
    const alert = item(panel,'small')
    alert.role = 'status'
    const foot = item(panel,'div','','foot')
    const blocked = t('请先完成机载屏上的操作，再返回引导。','Finish the open task on the display, then return to the guide.')
    function go(page:Page) {
      const {entry,check} = selected()
      if (page==='Protocols' && !check.ready) {draw();return}
      if (host.busy() || !host.visit(page,entry.id)) {
        alert.textContent=blocked
        return
      }
      panel.close()
    }
    function draw() {
      const {entry,check} = selected()
      const {groups,next} = labChecklist(entry,check)
      body.replaceChildren()
      foot.replaceChildren()
      alert.textContent=''
      const progress = item(body,'div','','lab-progress')
      const steps = [t('工具','Instruments'),t('甲板','Deck'),t('运行准备','Preflight')]
      steps.forEach((title,i)=>{
        const step = item(progress,'span',((i<2 && !groups[i].missing)?'✓ ':String(i+1)+'  ')+title)
        if ((groups[i]?.page ?? 'Protocols')===next) step.ariaCurrent='step'
      })
      for (const [index,group] of groups.entries()) {
        const block = item(body,'section')
        const heading=item(block,'header')
        item(heading,'strong',steps[index])
        button(heading,group.page==='Deck'?t('打开甲板 →','Open deck →'):t('打开工具 →','Open instruments →'),()=>go(group.page))
        if (!group.items.length) item(block,'small',t('此记录无额外要求','No additional requirements'))
        for (const {slot,part,problem} of group.items) {
          const row = item(block,'div','','lab-row')
          const wanted = part ? partName(part) : t('空闲甲板位','Clear deck position')
          item(row,'span',slotTitle(slot))
          const description = item(row,'div',wanted)
          if (problem?.actual) item(description,'small',
            t('被占用 · ','Blocked by ')+(problem.actualSlot ? slotTitle(problem.actualSlot)+' · ':'')+partName(problem.actual))
          const state=problem ? problem.kind==='missing'?t('缺少','Missing'):t('冲突','Conflict') : t('符合','Ready')
          item(row,'b',state,problem?'attention':'')
        }
      }
      item(body,'p',next==='Instruments'
        ? t('在机载屏选择相应挂载位，跟随装配向导操作。完成后再打开引导核对。','Choose the mount on the display and follow its wizard. Reopen the guide to check the result.')
        : next==='Deck'
          ? t('在机载甲板页检查标出的占用位。完成调整后再打开引导核对。','Review the listed positions on the deck screen. Reopen the guide after editing.')
          : t('虚拟硬件匹配。请在机载屏核对初始摆放，再按播放开始模拟。','Hardware matches. Review the starting layout on the display, then press Play to simulate.'))
      if (entry.stop) item(body,'small',t('仅能部分回放，将在此步停止 · ','Partial replay stops at step ')+entry.stop.step,'attention')
      button(foot,t('返回场景','Back to lab'),()=>panel.close())
      if (next) button(foot,next==='Protocols'?t('查看运行准备','Review setup'):
        next==='Instruments'?t('前往工具装配','Set up instruments'):t('前往甲板装配','Set up deck'),()=>go(next),'primary')
      body.scrollTop=0
    }
    draw()
    panel.querySelector('select')?.focus()
  }
  return {open,status}
}
