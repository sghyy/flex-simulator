import { night } from './consoleTheme.ts'
import type { FilePlayback } from '../flex/playback/player.ts'
import { cameras } from './viewerBar.ts'
import { t } from '../i18n.ts'
import type { Menu } from './hudTypes.ts'
import type { PlaybackTools as Tools } from './hudTypes.ts'

const { ink: white, muted, accent: green } = night
const stamp=(ms?:number)=>ms===undefined?'—':(ms/1000).toFixed(2)+'s'

/** The drawer is modal only for the HUD. It never pauses or advances the recording. */
export function replayControls(player:FilePlayback,s:Menu,w:number,h:number,p:Tools){
  const {box,surfaceBox,text,add}=p
  const {clock}=player.current!
  const d=s.director
  const width=Math.min(w-24,476),height=Math.min(h-16,426)
  const x=w-width-12,y=w<560?(h-height)/2:Math.min(66,(h-height)/2)
  const left=x+14,span=width-28,unit=(height-52)/8
  const at=(row:number)=>y+44+row*unit
  function label(title:string,row:number){
    text(title,left,at(row)+unit/2,12,muted,600,'left',span)
  }
  function button(name:string,caption:string,row:number,i:number,n:number,action:()=>void,on=false,enabled=true){
    const cell=(span+6)/n,bx=left+i*cell,by=at(row)+2,bw=cell-6,bh=unit-4
    const hot=enabled&&add(name,bx,by,bw,bh,action)
    box(bx,by,bw,bh,9,on?green:hot?night.hot:enabled?night.tile:'#1b2c39')
    text(caption,bx+bw/2,by+bh/2,12.5,on?night.contrast:enabled?white:'#8195a1',600,'center',bw-9)
  }
  surfaceBox(x,y,width,height,18,true)
  p.glyph?.('adjust',left+10,y+24,19,green)
  text(t('播放控制台','Playback controls'),left+28,y+24,17,white,650,'left')
  const close=t('关闭控制台','Close controls')
  const hot=add(close,x+width-54,y+4,46,38,()=>player.showTools(false))
  if (p.glyph) p.glyph('close',x+width-31,y+23,19,hot?green:white)
  else text('×',x+width-31,y+23,23,hot?green:white)
  label(t('观察机位','Camera')+(d?.fallback?t('   ·   当前无目标，暂用甲板视角','   ·   No target, using deck view'):''),0)
  const viewer = !!s.playbackSettings
  const modes = cameras(viewer)
  const timeline = viewer ? 4 : 3
  modes.forEach(([mode,title],i)=>button(t('播放机位 · ','Camera · ')+title,title,1+Math.floor(i/4),i%4,4,
    ()=>{ player.showTools(false);if(mode==='onboard'&&s.deckCamera)s.deckCamera.enter();else d?.choose(mode) },d?.mode===mode,d?.available(mode)??false))
  button(t('空间信息','3D labels'),t('空间信息','3D labels'),viewer?7:2,3,4,()=>d?.setInfo(!d.info),d?.info)
  const a=player.pointA
  label(t('时间轴','Timeline')+'  '+player.magnification+'×     A  '+stamp(a)+'    B  '+stamp(clock.loop?.end),timeline)
  const cols=viewer?5:4
  button(t('倒放','Reverse'),t('倒放','Reverse'),timeline+1,0,cols,player.reverse,clock.reversed)
  button(t('切换倍速','Playback speed'),clock.speed+'×',timeline+1,1,cols,player.speed)
  const quality=s.playbackSettings
  if (quality) button(t('回放画质','Playback quality'),quality.label(),timeline+1,2,cols,quality.open)
  button(t('缩小时间轴','Zoom out'),'−',timeline+1,cols-2,cols,()=>player.zoom(-1),false,player.magnification>1)
  button(t('放大时间轴','Zoom in'),'+',timeline+1,cols-1,cols,()=>player.zoom(1),false,player.magnification<32)
  button(t('设起点 A','Set A'),t('设起点 A','Set A'),timeline+2,0,3,()=>{player.mark('A');player.showTools(false)},a!==undefined,clock.time<clock.duration)
  button(t('设终点 B','Set B'),t('设终点 B','Set B'),timeline+2,1,3,()=>{player.mark('B');player.showTools(false)},!!clock.loop,a!==undefined&&clock.time>a)
  button(t('清除循环','Clear loop'),t('清除循环','Clear loop'),timeline+2,2,3,()=>player.mark('clear'),false,a!==undefined)
  if(!viewer)label(t('显示','Display'),6)
  button(t('高亮目标','Highlight target'),t('高亮目标','Highlight'),7,0,viewer?4:3,()=>d?.setHighlight(!d.highlight),d?.highlight)
  const fold=player.compact?t('展开时间轴','Expand timeline'):t('精简模式','Compact')
  button(fold,fold,7,1,viewer?4:3,player.collapse,player.compact)
  button(t('隐藏播放控制','Hide controls'),t('收起  H','Hide  H'),7,2,viewer?4:3,()=>player.showControls(false))
}
