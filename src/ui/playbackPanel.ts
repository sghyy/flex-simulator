import { locale, t } from '../i18n.ts'
import type { FilePlayback } from '../flex/playback/player.ts'
import type { Menu, Command } from './hud.ts'

type Tools = {
  box(x:number,y:number,w:number,h:number,r:number,fill:string,stroke?:string):void
  surfaceBox(x:number,y:number,w:number,h:number,r:number,dark?:boolean):void
  text(value:string,x:number,y:number,size?:number,color?:string,weight?:number,align?:CanvasTextAlign,width?:number):void
  add(label:string,x:number,y:number,w:number,h:number,action:()=>void):boolean
}
export type SeekRegion = { x:number; y:number; width:number; height:number }
const white = '#f3fbff', dim = '#b8cedb', aqua = '#90efdb'
const time = (ms:number, fine:boolean) => {
  const sec = Math.floor(ms/1000)
  return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')+(fine?'.'+Math.floor(ms%1000/100):'')
}
const endpointOnly = new Set(['touchTip','liquidProbe','tryLiquidProbe','aspirateWhileTracking','dispenseWhileTracking'])
const names: Record<string, string> = {
  home:'归位', comment:'说明', loadPipette:'登记移液器', loadModule:'登记模块', loadLabware:'定位耗材',
  loadLid:'定位盖体', moveLabware:'转移耗材', moveToWell:'移至孔位', moveToCoordinates:'移至坐标',
  moveRelative:'相对移动', 'robot/moveTo':'移动挂载', 'robot/moveAxesTo':'按轴定位',
  'robot/moveAxesRelative':'按轴移动', 'robot/openGripperJaw':'张开夹爪', 'robot/closeGripperJaw':'闭合夹爪',
  'thermocycler/openLid':'热循环仪开盖', 'thermocycler/closeLid':'热循环仪关盖',
  'heaterShaker/openLabwareLatch':'打开锁扣', 'heaterShaker/closeLabwareLatch':'关闭锁扣',
  'heaterShaker/setAndWaitForShakeSpeed':'振荡', 'heaterShaker/deactivateShaker':'停止振荡',
  'absorbanceReader/openLid':'读板仪开盖','absorbanceReader/closeLid':'读板仪关盖',
  retractAxis:'收回挂载', waitForDuration:'等待', waitForResume:'等待继续', pause:'暂停',
  setRailLights:'轨道灯', setStatusBar:'状态灯', pickUpTip:'取枪头',dropTip:'退枪头',
  aspirate:'吸液',dispense:'分液', createTimer:'计时开始', waitForTasks:'等待任务',
}

export function playbackEntry(player: FilePlayback, width: number, dark: boolean, p: Tools) {
  const compact = width < 462
  const w = compact ? 50 : 122, x = width - 118 - w
  const label = t('导入分析 JSON','Open analysis JSON')
  p.surfaceBox(x,18,w,40,14,dark)
  if (p.add(label,x,18,w,40,player.pick)) p.box(x+3,21,w-6,34,11,dark?'#2e4758':'#d7edeb')
  p.text(compact?'JSON':t('▷  导入回放','▷  Open replay'), x+w/2,38,compact?11:13,dark?aqua:'#105a60',650)
}

export function playbackOverlay(player:FilePlayback, s:Menu, actions:Command, w:number,h:number, p:Tools):SeekRegion|undefined {
  const {box,text,surfaceBox,add}=p
  const small=w<620
  const btn = (title:string, caption:string, x:number, y:number, dw:number, act:()=>void, active=false) => {
    const hot=add(title,x,y,dw,36,act)
    box(x,y,dw,36,11,active?aqua:hot?'#405668':'#263d4e')
    text(caption,x+dw/2,y+18,caption.length<3?16:12.5,active?'#0d3339':white,650,'center',dw-7)
  }
  const active=player.current
  if (player.loading || !active) {
    surfaceBox(w/2-170,h/2-36,340,72,16,true)
    text(player.error||t('正在准备回放…','Preparing replay…'),w/2,h/2,14,white,600,'center',314)
    if(!player.loading)btn(t('退出回放','Exit replay'),t('退出','Exit'),w/2-38,h/2+44,76,()=>void player.close())
    return
  }
  const {clock,movie}=active
  const { command,issue,pause }=clock.cue
  const warning=player.error||issue
  const english=locale()==='en-US'
  const railWidth=Math.min(w-24,746)
  const x=(w-railWidth)/2, y=h-(h<450?110:127)
  const titleW=Math.min(w-126,Math.max(178,Math.min(360,movie.title.length*10+118)),s.environment==='show'?w-(small?206:342):w)
  surfaceBox(14,14,titleW,42,14,true)
  text(t('回放','REPLAY'),29,35,11,aqua,700,'left')
  const tx=english?87:68
  text(movie.title,tx,35,13,white,600,'left',titleW-tx+1)
  if(s.environment==='show'&&small) {
    surfaceBox(w-188,14,70,42,14,true)
    btn(t('切换机位','Cycle view'),t('机位 ↻','View ↻'),w-185,17,64,()=>actions.camera((s.index+1)%3))
  } else if(s.environment==='show') {
    const labels=[t('整机','Robot'),t('前窗','Door'),t('甲板','Deck')]
    surfaceBox(w-310,14,191,42,14,true)
    labels.forEach((name,i)=>btn(name,name,w-307+i*62,17,60,()=>actions.camera(i),s.index===i))
  }
  surfaceBox(w-109,14,95,42,14,true)
  btn(t('退出回放','Exit replay'),t('退出回放','Exit replay'),w-106,17,89,()=>void player.close())
  surfaceBox(x,y,railWidth,102,17,true)
  const end=clock.ended
  const waiting=pause&&!clock.playing&&!end
  const status=warning?t('已停止','Stopped'):end?t('已结束','End'):waiting?t('等待继续','Waiting'):clock.playing?t('播放中','Playing'):t('已暂停','Paused')
  const type=command.commandType
  const label=english?type:(Object.hasOwn(names,type)?names[type]:type)
  const detail=String(command.params.message??'')
  const count=(clock.index+1)+' / '+movie.count
  const tWidth=small?91:124
  text(status,x+15,y+21,12,warning?'#ffb986':aqua,650,'left',57)
  text(count+'   '+label+(detail?' · '+detail:''),x+79,y+21,13,white,600,'left',railWidth-96-tWidth)
  const fine=movie.duration<10000
  text(time(clock.time,fine)+' / '+time(movie.duration,fine),x+railWidth-16,y+21,12,dim,550,'right',tWidth)
  const sx=x+17, sw=railWidth-34, sy=y+46
  box(sx,sy-2,sw,4,2,'#42596b')
  const fill=sw*clock.time/clock.duration
  if(fill>0)box(sx,sy-2,fill,4,2,aqua)
  if(movie.cues.length<65)for(const cue of movie.cues.slice(1)){
    box(sx+sw*cue.start/clock.duration-1,sy-3,2,6,1, cue.pause?'#ffcf7a':'#122735aa')
  }
  box(sx+fill-6,sy-6,12,12,6,white)
  const at=y+58, bw=small?40:46
  const position=x+10
  btn(t('上一步','Previous step'),'|◀' ,position,at,bw,()=>player.step(-1))
  const playTitle=clock.playing?t('暂停回放','Pause replay'):end?t('重新播放','Replay'):t('播放','Play')
  btn(playTitle,clock.playing?'Ⅱ':end?'↻':'▶',position+bw+5,at,bw+6,player.toggle,true)
  btn(t('下一步','Next step'),'▶|',position+2*bw+16,at,bw,()=>player.step(1))
  const ext=movie.layout.approximated.length
  const info=endpointOnly.has(type) ? t('按终点示意','Endpoint only') :
    command.params.skipIfMountPositionOk ? t('条件归位 · 保留姿态','Conditional · pose held') :
    movie.modules.summary(clock.time,english) || (ext?t('简化几何 × ','Approx. geometry × ')+ext:t('视觉时长','Visual timing'))
  text(info,x+3*bw+38,at+18,12,dim,500,'left',railWidth-3*bw-120)
  btn(t('切换倍速','Playback speed'),clock.speed+'×',x+railWidth-72,at,62,player.speed)
  if(warning){
    surfaceBox(x,y-47,railWidth,38,12,true)
    text(warning,x+railWidth/2,y-28,13,'#ffcb9b',600,'center',railWidth-24)
  }
  return {x:sx,y:sy-12,width:sw,height:24}
}
