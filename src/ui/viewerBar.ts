import { canFullscreen, inFullscreen } from './fullscreen.ts'
import { t } from '../i18n.ts'
import { night, type PlaybackTools, type SymbolName } from './consoleTheme.ts'
import type { Menu } from './hudTypes.ts'
import type { DirectorMode } from '../world/replayDirector.ts'

export function cameras(viewer=true): [DirectorMode,string][] {
  const list:[DirectorMode,string][] = [
    ['auto',t('自动导演','Auto')], ['robot',t('整机','Wide')],
    ['deck',t('甲板','Deck')],
  ]
  if(viewer) list.push(
    ['onboard',t('机内摄像头','Onboard')],
    ['top',t('顶视图','Top')], ['front',t('正视图','Front')],
    ['left',t('左视图','Left side')], ['right',t('右视图','Right side')],
  )
  list.push(
    ['target',t('目标','Target')], ['pipette',t('移液器','Pipette')],
    ['gripper',t('夹爪','Gripper')], ['module',t('模块','Module')],
  )
  return list
}

export function shotTitle(d:NonNullable<Menu['director']>) {
  if (d.fallback) return t('甲板 · 备用','Deck · fallback')
  if (d.mode!=='auto') return cameras().find(([id])=>id===d.mode)![1]
  switch (d.shot) {
    case 'alert': return t('异常近景','Alert detail')
    case 'detail': return t('动作近景','Close-up')
    case 'wide': return t('移动全景','Wide')
    case 'medium': return t('中景','Medium')
    default: return t('自动导演','Auto')
  }
}

// A persistent source selector, with a direct cut to the device feed.
// Reserve room for navigation even at the HUD's minimum logical width.
export function viewerBar(s: Menu, w: number, p: PlaybackTools, title: string, badge: string, fullscreen:()=>void) {
  const player = s.playback!, director = s.director!, browser = player.current!.browser
  const {box,text,glyph,add} = p
  const {ink,muted,accent} = night
  const onboard = director.mode === 'onboard'
  const narrow = w < 650
  const end = w - 12
  const full=canFullscreen(), settings=onboard && !!s.deckCamera
  const buttons=4+Number(full)
  const available=Math.min(370,w-24)
  const iconSize=narrow ? Math.min(42,Math.floor((available-72)/(buttons+1+Number(settings)))) : 44
  const feed=narrow ? iconSize : settings ? 100 : 136
  const adjust=settings ? (narrow ? iconSize : 36) : 0
  const selector=narrow ? available-buttons*iconSize-feed-adjust : 156
  const start=end-selector-buttons*iconSize-feed-adjust
  box(10,10,w-20,48,14,'#091825f2','#294457')
  if (start > 96) {
    text('FLEX   /   '+t('协议回放','REPLAY')+(badge?'   ·   '+badge:''),26,24,10,accent,700,'left',start-36)
    text(title,26,42,14,ink,600,'left',start-36)
  }
  let x = start
  function tool(name:string,icon:SymbolName,action:()=>void,active=false,caption='',width=iconSize) {
    const hot = add(name,x,15,width-2,38,action)
    const color = active ? accent : hot ? ink : muted
    if (active || hot || caption) box(x,15,width-2,38,9,active?'#164443':hot?night.hot:'#172c3e')
    if (!caption || width>95) glyph?.(icon,x+(caption?19:width/2-1),34,19,color)
    if (caption) text(caption,x+(width>95?34:8),34,12.5,color,650,'left',width-(width>95?42:16))
    x += width
  }
  if (player.prompt) {
    const timer=player.prompt==='timer'
    x=end-iconSize*(1+Number(full))
    const label=timer?t('定时等待','Timed wait'):t('等待确认','Waiting for confirmation')
    const left=start>96?start:24
    text(label,left,34,14,accent,650,'left',x-left-6)
    if(full)tool(inFullscreen()?t('退出全屏','Exit full screen'):t('全屏','Full screen'),inFullscreen()?'leave':'enter',fullscreen,inFullscreen())
    tool(t('退出回放','Exit replay'),'close',()=>void player.close())
    return
  }
  const source = director.mode==='auto' && !narrow && director.shot ?
    t('自动 · ','Auto · ')+shotTitle(director) : cameras().find(([id])=>id===director.mode)![1]
  tool(t('播放控制台','Playback controls'),'camera',()=>player.showTools(true),false,
    (director.fallback ? t('甲板 · 备用','Deck · fallback') : source)+'  ▾',selector)
  tool(t('机内摄像头','Onboard camera'),'lens',()=>{
    if(!s.deckCamera)director.choose(onboard?'auto':'onboard')
    else if(onboard)s.deckCamera.leave()
    else s.deckCamera.enter()
  },onboard,narrow?'':t('机内摄像头','Onboard'),feed)
  if(onboard&&s.deckCamera)tool(t('摄像头设置','Camera settings'),'adjust',s.deckCamera.settings,false,'',adjust)
  tool(t('回放报告','Replay report'),'file',()=>player.showReport(!player.report),!!player.report)
  tool(t('回放与观察','Replay options'),'adjust',()=>{
    const open=browser.optionsOpen
    player.browse()
    if (!open) { browser.showOptions(); player.refreshDisplay() }
  },browser.optionsOpen)
  if(full) {
    const active=inFullscreen()
    tool(active?t('退出全屏','Exit full screen'):t('全屏','Full screen'),active?'leave':'enter',fullscreen,active)
  }
  tool(t('隐藏播放控制','Hide controls'),'hide',()=>player.showControls(false))
  tool(t('退出回放','Exit replay'),'close',()=>void player.close())
}
