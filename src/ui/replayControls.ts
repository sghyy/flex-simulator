import { night, type PlaybackTools } from './consoleTheme.ts'
import type { FilePlayback } from '../flex/playback/player.ts'
import { cameras, shotTitle } from './viewerBar.ts'
import { t } from '../i18n.ts'
import type { Menu } from './hudTypes.ts'

const {ink, muted, accent}=night
function stamp(ms?:number) {
  if (ms===undefined) return '—'
  const seconds=Math.floor(ms/1000)
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+'.'+Math.floor(ms%1000/100)
}

/** A non-pausing drawer. Keep both columns reachable on short landscape screens. */
export function replayControls(player:FilePlayback,s:Menu,w:number,h:number,p:PlaybackTools){
  const {box,surfaceBox,text,add}=p
  const {clock}=player.current!
  const director=s.director
  const viewer=!!s.playbackSettings
  const split=w>=630 && h<530
  const width=Math.min(w-24,split?830:452)
  const header=48, padding=12
  const rows=split?5:viewer?10:9
  const unit=Math.min(48,(h-header-padding-16)/rows)
  const height=unit*rows+header+padding
  const x=w-width-12,y=Math.min(68,(h-height)/2)
  const span=split?(width-3*padding)/2:width-2*padding
  const left=x+padding, right=split?left+span+padding:left
  const top=y+header
  const second=split?top:top+(viewer?5:4)*unit
  const label=(title:string,value:string,bx:number,by:number)=>{
    text(title,bx+4,by+unit/2,13,ink,650,'left',span*.4)
    text(value,bx+span-4,by+unit/2,12,muted,550,'right',span*.58)
  }
  function row(bx:number,by:number,cols:number){
    const cell=(span+6)/cols
    return (i:number,name:string,caption:string,action:()=>void,on=false,enabled=true)=>{
      const l=bx+i*cell,b=by+2,bw=cell-6,bh=unit-4
      const hot=enabled&&add(name,l,b,bw,bh,action)
      box(l,b,bw,bh,8,on?'#164443':hot?night.hot:enabled?night.tile:'#172a39',on?accent:undefined)
      text(caption,l+bw/2,b+bh/2,bw<80?11.5:12.5,on?accent:enabled?ink:'#859aaa',600,'center',bw-7)
    }
  }
  surfaceBox(x,y,width,height,18,true)
  p.glyph?.('adjust',left+12,y+24,19,accent)
  text(t('播放控制台','Playback controls'),left+30,y+24,16,ink,650,'left',width-116)
  const close=t('关闭控制台','Close controls')
  const hot=add(close,x+width-54,y+4,46,38,()=>player.showTools(false))
  if (p.glyph) p.glyph('close',x+width-31,y+23,19,hot?accent:ink)
  else text('×',x+width-31,y+23,23,hot?accent:ink)
  box(left,top-1,width-2*padding,1,0,night.outline)
  label(t('观察机位','Camera'),director ? shotTitle(director) : '',left,top)
  const modes=cameras(viewer)
  modes.forEach(([mode,title],i)=>{
    const position=row(left,top+(1+Math.floor(i/4))*unit,4)
    position(i%4,t('播放机位 · ','Camera · ')+title,title,()=>{
      player.showTools(false)
      if(mode==='onboard' && s.deckCamera) s.deckCamera.enter()
      else director?.choose(mode)
    },director?.mode===mode,director?.available(mode)??false)
  })
  const display=row(left,top+(viewer?4:3)*unit,2)
  const labels=t('空间信息','3D labels'), highlight=t('高亮目标','Highlight target')
  display(0,labels,labels,()=>director?.setInfo(!director.info),director?.info)
  display(1,highlight,highlight,()=>director?.setHighlight(!director.highlight),director?.highlight)

  const a=player.pointA
  label(t('时间轴','Timeline')+' · '+player.magnification+'×','A '+stamp(a)+'    B '+stamp(clock.loop?.end),right,second)
  const nav=row(right,second+unit,3)
  nav(0,t('倒放','Reverse'),t('倒放','Reverse'),player.reverse,clock.reversed)
  nav(1,t('缩小时间轴','Zoom out'),t('− 缩小','− Zoom out'),()=>player.zoom(-1),false,player.magnification>1)
  nav(2,t('放大时间轴','Zoom in'),t('＋ 放大','+ Zoom in'),()=>player.zoom(1),false,player.magnification<32)
  const loop=row(right,second+2*unit,3)
  loop(0,t('设起点 A','Set A'),t('起点 A','Set A'),()=>{player.mark('A');player.showTools(false)},a!==undefined,clock.time<clock.duration)
  loop(1,t('设终点 B','Set B'),t('终点 B','Set B'),()=>{player.mark('B');player.showTools(false)},!!clock.loop,a!==undefined&&clock.time>a)
  loop(2,t('清除循环','Clear loop'),t('清除循环','Clear loop'),()=>player.mark('clear'),false,a!==undefined)
  const playback=row(right,second+3*unit,viewer?3:2)
  playback(0,t('切换倍速','Playback speed'),t('倍速 ','Speed ')+clock.speed+'×',player.speed)
  if(s.playbackSettings) {
    const quality=s.playbackSettings
    playback(1,t('回放画质','Playback quality'),quality.label(),quality.open)
  }
  playback(viewer?2:1,t('回放索引','Timeline'),t('索引','Index'),()=>player.browse('commands'))
  const layout=row(right,second+4*unit,2)
  const fold=player.compact?t('展开时间轴','Expand timeline'):t('精简模式','Compact')
  layout(0,fold,fold,player.collapse,player.compact)
  layout(1,t('隐藏播放控制','Hide controls'),t('收起  H','Hide controls  H'),()=>player.showControls(false))
}
