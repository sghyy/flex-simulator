import { item, button } from '../app/controls.ts'
import { t } from '../i18n.ts'
import { partName } from './sceneText.ts'
import { hopperProfile, hopperProfiles, hopperLimits } from '../flex/runtime/hopper.ts'
import { shuttleMs } from '../flex/motion/modules.ts'
import type { buildMachine } from '../flex/visual/machine.ts'
import type { Menu, Command } from './hudTypes.ts'

type Projection = ReturnType<typeof buildMachine>['hopper']
export function showroomStackers(s: Menu, actions: Command, lookup: Projection, refresh:()=>void, draw:()=>void) {
  const doors = new Map<string,{open:boolean; progress:number}>()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  let last=0, active='', expanded=false
  let demo: { id:string; start:number; project:(p:number)=>void } | undefined
  const towers=()=>Object.entries(s.state).filter(([,v])=>v?.part.startsWith('stacker'))
  function stop(){
    demo?.project(0)
    demo=undefined
    draw()
  }
  function target(id:string,open:boolean){
    const door=doors.get(id) ?? {open:false,progress:0}
    door.open=open
    doors.set(id,door)
    draw()
  }
  function sync(editing:boolean) {
    const current=editing && s.selected?.endsWith('4') ? s.state[s.selected[0]+'3'] : undefined
    const id=current?.part.startsWith('stacker') ? current.id : ''
    if (id!==active){
      if (active) target(active,false)
      active=id
      if (id) target(id,true)
    }
    if (s.selected) expanded=false
    if (demo && (id!==demo.id || lookup(id)?.project!==demo.project || s.busy || s.settingsPage)) stop()
    for(const [key,d] of doors){
      const view=lookup(key)
      if (!view) doors.delete(key)
      else view.rig.door(d.progress)
    }
  }
  function tick(now:number){
    const step=reduced.matches ? 1 : Math.min(80,Math.max(0,now-last))/420
    last=now
    for(const [id,d] of doors){
      if (d.progress===Number(d.open)) continue
      d.progress=Math.min(1,Math.max(0,d.progress+(d.open?step:-step)))
      lookup(id)?.rig.door(d.progress*d.progress*(3-2*d.progress))
      draw()
    }
    if (!demo) return
    const u=Math.max(0,(now-demo.start)/shuttleMs)
    if (u>=2.35){stop();refresh();return}
    demo.project(Math.min(u,1,2.35-u))
    draw()
  }
  function toggle(root:HTMLElement,id:string,label:string){
    const open=!!doors.get(id)?.open
    const b=button(root,label+' · '+(open?t('关闭','Close'):t('打开','Open')),()=>{
      target(id,!open)
      refresh()
    })
    b.dataset.hopperDoor=id
    b.setAttribute('aria-pressed',String(open))
  }
  function controls(parent:HTMLElement,select:(slot:string)=>void){
    const root=item(parent,'section','','sr-doors')
    const b=button(root,t('舱门','Doors')+(expanded?'  −':'  +'),()=>{expanded=!expanded;refresh()})
    b.dataset.doors=''
    b.setAttribute('aria-expanded',String(expanded))
    if(!expanded)return
    const box=item(root,'div')
    button(box,t('主机前窗','Front window')+' · '+(s.open?t('关闭','Close'):t('打开','Open')),actions.door).dataset.frontDoor=''
    const all=towers()
    for(const [key,v] of all){
      const line=item(box,'div')
      toggle(line,v!.id,key[0]+'4')
      button(line,t('查看','Inspect')+' ↗',()=>select(key[0]+'4')).dataset.inspect=key[0]+'4'
    }
    if (all.length){
      const line=item(box,'div')
      for(const open of [true,false]) button(line, open?t('全部打开','Open all'):t('全部关闭','Close all'),()=>{
        for(const [,v] of all) target(v!.id,open)
        if(s.open!==open)actions.door()
        refresh()
      })
    }
  }
  function editor(parent:HTMLElement,slot:string,select:(slot:string)=>void){
    if(!slot.endsWith('4'))return
    const mount=slot[0]+'3'
    const module=s.state[mount]
    if(!module?.part.startsWith('stacker')) return
    const {inventory,id}=module
    const shuttle=slot
    const profile=inventory ? hopperProfile(inventory) : hopperProfiles[1]
    const count=inventory?.count ?? 0
    const section=item(parent,'section','','sr-hopper')
    const heading=item(section,'div')
    item(heading,'strong',shuttle+' · '+t('堆栈库存','Stacker inventory'))
    toggle(heading,id,t('仓门','Door'))
    const choice=item(section,'select')
    choice.ariaLabel=t('仓内耗材','Stored labware')
    choice.dataset.hopper=''
    item(choice,'option',t('空仓 · 选择耗材','Empty · Choose labware')).value=''
    for(const p of hopperProfiles) item(choice,'option',partName(p.part)+(p.covered?t(' · 带盖',' · Lid'):'')+' × '+p.max).value=p.part
    choice.value=inventory?.part ?? ''
    const set=(n:number,p=profile)=>actions.inventory(mount,n?{part:p.part,version:p.version,count:n}:undefined)
    choice.onchange=()=>{
      const next=hopperProfiles.find(p=>p.part===choice.value)
      choice.value=inventory?.part ?? ''
      if(!next)return set(0)
      set(1,next)
    }
    if(count){
      const line=item(section,'div')
      const minus=button(line,'−',()=>set(count-1))
      minus.ariaLabel=t('减少','Decrease')
      item(line,'strong',count+' / '+profile.max)
      const plus=button(line,'＋',()=>set(count+1))
      plus.ariaLabel=t('增加','Increase')
      plus.disabled=count>=profile.max
      button(line,t('装满','Fill'),()=>set(profile.max)).disabled=count>=profile.max
      button(line,t('清空','Empty'),()=>set(0))
      const mm=profile.height+(count-1)*profile.pitch
      const gauge=item(section,'progress')
      gauge.max=hopperLimits.fill
      gauge.value=mm
      gauge.ariaLabel=t('已用高度','Occupied height')
      item(section,'small',mm.toFixed(2)+' / '+hopperLimits.fill+' mm · '+t('同仓同型','One type per stack'))
    }
    const commands=item(section,'div')
    const occupied=s.state[shuttle]
    button(commands,t('托板','Shuttle')+' · '+(occupied?partName(occupied.part):t('空','Empty'))+' ↗',()=>select(shuttle+'+'))
    const play=button(commands,demo?t('复位','Reset'):t('演示取放','Preview transfer'),()=>{
      const project=lookup(id)?.project
      if(demo)stop()
      else if(project && !occupied) {
        demo={id,project,start:performance.now()}
        draw()
      }
      refresh()
    })
    play.dataset.transfer=''
    play.disabled=!count || !!occupied
    if(occupied)item(section,'small',t('托板已占用，请先清空再演示。','Clear the shuttle to preview a transfer.'))
  }
  return {sync,tick,controls,editor}
}
