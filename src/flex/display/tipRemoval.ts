import { painter, BLUE, INK, MUTED, PALE, PANEL, WHITE } from './protocolPaint.ts'
import type { Assembly } from '../runtime/assembly.ts'

// Navigation preview of the manual drop-tip dialog. No setup commands, jog
// coordinates or instrument state are issued from a display-only flow.
export function createTipRemoval() {
  let page:'before'|'choice'|'deck'|'preview'|null=null
  let blowout=false, exiting=false
  let slot=''
  let offset=0, limit=0
  function close(){page=null;offset=0;slot='';exiting=false;blowout=false}
  function paint(ctx:CanvasRenderingContext2D,zh:boolean,assembly?:Assembly) {
    const p=painter(ctx,zh,page==='choice' ? offset : 0)
    const {t}=p
    const back=()=>{
      if (page==='before') close()
      else if (page==='deck') page='choice'
      else if (page==='choice') page='before'
      else page=slot?'deck':'choice'
    }
    p.back(t('Drop tips','退吸头'),back)
    p.button(t('Exit','退出'),812,30,172,64,()=>{exiting=true},PALE,INK,26)
    if (page==='before') {
      p.multi(t('Before you begin, do you need to preserve aspirated liquid?','开始前，是否需要保留已吸取的液体？'),40,177,920,32,INK,600)
      const select=(yes:boolean)=>{blowout=yes;page='choice'}
      p.button(t('Yes, blow out liquid','是，吹出液体'),40,266,944,104,()=>select(true),PALE,INK,27,16)
      p.button(t('No, proceed to tip removal','否，继续退吸头'),40,386,944,104,()=>select(false),PALE,INK,27,16)
    } else if (page==='choice') {
      p.label(blowout?t('Choose blowout location','选择吹出位置'):t('Choose tip-drop location','选择退吸头位置'),40,167,32,INK,600,926)
      const targets=Object.entries(assembly??{}).filter(([,item])=>item && /trash|chute/i.test(item.part))
      const options=targets.map(([key,item])=> (/trash/i.test(item!.part)?t('Trash bin','废料箱'):t('Waste chute','废料槽'))+' · '+key)
      options.push(t('Choose deck location','选择甲板位置'))
      p.list(220,380,options.length*96+32,y=>options.forEach((name,i)=>{
        p.button(name,40,y+i*96,944,88,()=>{
          slot=''
          page=i===options.length-1?'deck':'preview'
        },PALE,INK,27,16)
      }))
    } else if (page==='deck') {
      p.label(t('Choose deck location','选择甲板位置'),40,144,30)
      for (let i=0;i<12;i++) {
        const name='ABCD'[Math.floor(i/3)]+String(i%3+1)
        const selected=slot===name
        p.button(name,40+(i%3)*172,193+Math.floor(i/3)*89,164,81,()=>{slot=name},
          selected?BLUE:PANEL,selected?WHITE:INK,26,10)
      }
      p.button(t('Move to slot','移动至板位'),602,457,382,78,slot?()=>{page='preview'}:undefined,BLUE,WHITE,26)
    } else {
      p.box(40,140,944,272,PANEL)
      p.label(t('Position the pipette','移液器定位'),512,214,32,INK,700,865,'center')
      p.multi(t('Manual positioning is unavailable in this preview. The instrument has not moved.',
        '当前仅供预览，尚未开放手动定位，仪器没有移动。'),512,317,850,26,MUTED,400,3,'center')
      p.button(t('Go back','返回'),40,484,456,76,back,PALE,INK,26)
      p.button(t('Exit','退出'),512,484,472,76,close,BLUE,WHITE,26)
    }
    if (exiting) p.dialog(t('Exit tip removal?','退出退吸头流程？'),t('No changes have been made.','尚未更改设备状态。'),
      ()=>{exiting=false},close,t('Exit','退出'))
    limit=p.limit
    return p.hits
  }
  function scroll(delta:number) {
    if (page!=='choice'||exiting) return false
    const next=Math.min(limit,Math.max(0,offset+delta))
    if (next===offset) return false
    offset=next
    return true
  }
  return {paint,scroll,start(){close();page='before'},close,get current(){return exiting?'exit':page}}
}
