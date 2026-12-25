import { actionTitle } from '../flex/playback/actionTitle.ts'
import { night, segment, type SymbolName } from './consoleTheme.ts'
import { viewerBar } from './viewerBar.ts'
import { replayControls } from './replayControls.ts'
import { locale, t } from '../i18n.ts'
import type { FilePlayback } from '../flex/playback/player.ts'
import type { Category, Entry, Lane, Marker } from '../flex/timeline/navigation.ts'
import type { Preferences } from '../settings.ts'
import { replayOptions } from './replaySettings.ts'
import type { Menu, Command } from './hudTypes.ts'

import type { PlaybackTools as Tools } from './hudTypes.ts'
type Region = { x:number; y:number; width:number; height:number }
export type SeekRegion = Region & { list?:Region; from?:number; to?:number }
const { ink: white, muted: dim, accent: aqua, warning: amber } = night
const time = (ms:number, fine:boolean) => {
  const sec = Math.floor(ms/1000)
  return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')+(fine?'.'+Math.floor(ms%1000/100):'')
}
const precise = (ms:number) => time(ms,false)+'.'+String(Math.floor(ms%1000)).padStart(3,'0')
const tint = (priority:Marker['priority']) => priority==='error'?'#ff9487':priority==='difference'?amber:priority==='pause'?'#ffce80':aqua
const blue='#a5d9ff', red='#ff9487'
// A dense marker can contain thousands of details. Resolve its strongest
// annotation once, and release the result when the projection changes.
const markerColors=new WeakMap<readonly Entry[],string>()
function annotationTint(rows:readonly Entry[]) {
  const cached=markerColors.get(rows)
  if(cached)return cached
  let color=blue
  for(const row of rows) for(const d of row.differences??[]){
    if(d.severity==='error')color=red
    else if(d.severity!=='info' && color!==red)color=amber
  }
  markerColors.set(rows,color)
  return color
}

// Canvas fillText squeezes long names to the requested width. Clip the
// display label instead and keep the original in the accessible button.
function cut(value:string,width:number,size:number) {
  let units=0, prefix=''
  for (const ch of value) {
    units+=ch.charCodeAt(0)>255?1:.57
    if (units*size>width) return prefix.slice(0,-1)+'…'
    prefix+=ch
  }
  return prefix
}

function navigator(player:FilePlayback, w:number, bottom:number, p:Tools):Region {
  const {clock,browser}=player.current!
  const {surfaceBox,text,add,box}=p
  const narrow=w<660, compact=bottom<335
  const width=Math.min(392,w-24), x=narrow?(w-width)/2:14
  const parent=browser.group?.action
  const heading=compact?86:121, rowHeight=parent?(compact?58:68):(compact?36:46)
  const available=bottom-66
  const count=Math.min(10, Math.max(1,Math.floor((available-heading-9)/rowHeight)))
  const height=heading+count*rowHeight+9
  const y=Math.max(4,bottom-height)
  const rows=browser.visible(count)
  const total=browser.rows.length, top=browser.first
  const english=locale()==='en-US'
  surfaceBox(x,y,width,height,16,true)
  box(x+1,y+1,width-2,height-2,16,'#0e1d2edf')
  const action=(name:string,caption:string,left:number,top:number,wide:number,run:()=>void,selected=false,flag=false)=>{
    const hot=add(name,left,top,wide,33,run)
    box(left,top,wide,33,9,selected?(flag?'#593d28':'#205654'):hot?'#375067':'#21364b')
    text(caption,left+wide/2,top+16.5,caption.length===1?17:12,flag?amber:selected?aqua:white,600,'center',wide-7)
  }
  const tabs:[Lane,string][]=[['commands',t('命令','Commands')],['segments',t('动作片段','Segments')],['events',t('关键事件','Events')]]
  const flags=browser.markers?browser.index.differences.length:0
  if (flags) tabs.push(['differences',t('差异','Differences')])
  const totalLabel=total?(top+1)+'–'+(top+rows.length)+' / '+total:'0'
  if (!compact) {
    const headingText=parent?'#'+(parent.source+1)+' · '+(english?parent.en:parent.label):
      browser.group?t('事件组','Event group'):t('回放索引','Timeline')
    text(cut(headingText,107,15),x+17,y+23,15,parent?amber:white,650,'left',107)
    text(totalLabel,x+width-134,y+23,12,dim,500,'right',width-245)
  }
  const pageY=y+(compact?6:7)
  const pageWidth=compact?30:34
  const pager=x+width-3*(pageWidth+4)-7
  action(t('上一页','Previous page'),'‹',pager,pageY,pageWidth,()=>player.scroll(-count))
  action(t('下一页','Next page'),'›',pager+pageWidth+4,pageY,pageWidth,()=>player.scroll(count))
  action(t('关闭索引','Close timeline'),'×',pager+2*(pageWidth+4),pageY,pageWidth,()=>player.browse())
  const ty=y+(compact?6:46)
  const tw=((compact?pager-x:width-8)-14)/tabs.length
  tabs.forEach(([lane,label],i)=>{
    const flag=lane==='differences'
    const caption=flag?t('差异 ','Diffs ')+flags:label
    action(label,caption,x+10+i*tw,ty,tw-3,()=>player.browse(lane),browser.lane===lane,flag)
  })
  const fy=ty+38
  const clear=browser.query || browser.group
  const categoryFilter=browser.lane==='differences' && !parent && browser.multipleCategories
  const searchWidth=width-21-(clear?37:0)-(categoryFilter?94:0)
  if(categoryFilter){
    const categories:Record<Category,string>={
      all:t('全部类型','All types'), tips:t('枪头','Tips'), gripper:t('夹爪','Gripper'),
      liquid:t('液体','Liquids'), other:t('其他','Other'),
    }
    const name=categories[browser.category]
    action(t('切换差异类型','Cycle category')+' · '+name,name+' ↻',x+15+searchWidth,fy,89,
      ()=>{browser.cycleCategory();player.scroll(0)},browser.category!=='all')
  }
  const hot=add(t('搜索回放','Search replay'),x+10,fy,searchWidth,32,player.find)
  box(x+10,fy,searchWidth,32,8,'#0a1524',player.searching?aqua:hot?'#69869a':'#32485c')
  const placeholder=parent?t('搜索差异详情','Search details'):
    browser.lane==='differences'?t('按对象、原因或 #步号查找','Find by object, reason or #step'):
    browser.group?t('搜索组内事件','Search this group'):t('按名称、ID 或 #步号查找','Find by name, ID or #step')
  const query=browser.query+(player.searching?'│':'')
  text(cut(query||placeholder,searchWidth-20,13),x+20,fy+16,13,query?white:dim,500,'left',searchWidth-20)
  if (clear) {
    if (browser.query) action(t('清除搜索','Clear search'),'×',x+width-43,fy,32,player.clearFind)
    else if (parent) action(t('全部差异','All differences'),'‹',x+width-43,fy,32,()=>player.browse('differences'))
    else action(t('全部事件','All events'),'↗',x+width-43,fy,32,()=>player.browse('events'))
  }
  const listY=y+heading
  if (!rows.length) text(t('没有匹配条目','No matches'),x+width/2,listY+rowHeight/2,13,dim,500)
  const segment=browser.index.active(clock.time)
  rows.forEach((row,i)=>{
    const at=listY+i*rowHeight, mid=at+rowHeight/2
    const selected=row.lane==='commands'?clock.index===row.source:
      row.lane==='segments'?segment===row:clock.time===row.at
    const title=english?row.en:row.label
    const step='#'+(row.source+1)
    const detail=row.detail
    const evidence=detail?.evidence==='inferred'?t('推定','Inferred'):t('记录','Recorded')
    const severity=detail?.severity==='info'?t('说明','Info'):detail?.severity==='error'?t('异常','Error'):t('注意','Warning')
    const full=detail?[evidence,detail.subject,title,detail.code,severity].join(' · '):title
    const stamp=precise(row.at)+(detail && row.end>row.at?' – '+precise(row.end):'')
    const button=t('跳至 ','Jump to ')+step+' · '+full+' · '+stamp+' · '+(top+i+1)
    const offset=row.differences?.length?52:0
    const hot=add(button,x+8,at,width-18-offset,rowHeight,()=>player.jump(row.at,narrow||compact))
    if (selected||hot) box(x+8,at,width-18-offset,rowHeight-1,8,selected?'#1d484d':'#243d53')
    const color=tint(row.priority)
    if (detail) {
      // Keep the object's identifying suffix and site names visible even
      // when an analysis uses UUIDs. Search and the native button use the full ID.
      const id=detail.subject
      const subject=id.length>24 ? id.slice(0,6)+'…'+id.slice(-15) : id
      const summary=step+' · '+severity+' · '+evidence+' · '+subject
      const hue=detail.severity==='info'?blue:detail.severity==='error'?red:amber
      text(summary,x+16,mid-17,12,hue,650,'left',width-116)
      text(precise(row.at),x+width-21,mid-17,11,dim,500,'right',78)
      const line=cut(title,width-37,12)
      const more=title!==line
      const word=english?line.lastIndexOf(' '):-1
      const split=word>line.length*.65?word:line.length-1
      text(more?title.slice(0,split):line,x+16,mid+(more?1:8),12,white,500,'left',width-37)
      if (more) text(title.slice(split).trimStart(),x+16,mid+17,12,white,500,'left',width-37)
      return
    }
    box(x+15,mid-3,6,6,3,color)
    text(step,x+29,mid,11.5,selected?white:dim,600,'left',44)
    text(cut(title,width-176-offset,13),x+79,mid,13,selected?color:white,600,'left',width-176-offset)
    text(precise(row.at),x+width-21-offset,mid,12,selected?aqua:dim,500,'right',78)
    if (row.differences?.length) {
      const name=t('查看差异 ','Show differences ')+step+' · '+title+' · '+precise(row.at)+' · '+(top+i+1)
      action(name,row.differences.length+' ›',x+width-60,mid-16.5,45,
        ()=>player.browse('differences',browser.index.details(row)),false,true)
    }
  })
  if (total>count) {
    const track=count*rowHeight-6, knob=Math.max(12,track*count/total)
    box(x+width-9,listY+3,3,track,2,'#243c50')
    box(x+width-9,listY+3+(track-knob)*top/(total-count),3,knob,2,'#90b9c5')
  }
  return {x,y:listY,width,height:count*rowHeight}
}

function reportPanel(player: FilePlayback,w:number,bottom:number,short:boolean,p:Tools) {
  const report=player.report!
  const {box,text,add,surfaceBox}=p
  const x=14, width=Math.min(w-28,short?550:422)
  const y=short?6:66
  const space=bottom-y-10
  const compact=space<265
  const height=Math.min(space,compact?184:290)
  const button=(title:string,caption:string,left:number,top:number,bw:number,run:()=>void,color=aqua)=>{
    const hot=add(title,left,top,bw,33,run)
    box(left,top,bw,33,9,hot?'#405668':'#263d4e')
    text(caption,left+bw/2,top+16.5,12,color,600,'center',bw-8)
  }
  surfaceBox(x,y,width,height,16,true)
  box(x+1,y+1,width-2,height-2,16,'#0e1d2ef7')
  text(t('回放报告','Replay report'),x+15,y+24,15,white,650,'left',width-162)
  button(t('导出回放报告','Export replay report'),t('导出 JSON','Export JSON'),x+width-138,y+7,89,player.exportReport)
  button(t('关闭报告','Close report'),'×',x+width-43,y+7,35,()=>player.showReport(false),white)
  const status=t('可播放 ','Playable ')+report.playable+' / '+report.steps+'   ·   '+
    report.types.length+t(' 种命令',' types')+'   ·   '+report.segments+t(' 段',' clips')
  text(status,x+15,y+57,12.5,white,600,'left',width-30)
  const bw=(width-32)/3
  const actionsY=y+(compact?71:84)
  const count=(zh:string,en:string,n:number)=>t(zh,en)+' '+n
  button(t('查看仅终点记录','Show endpoints'),count('终点','Ends',report.timing.endpoint),
    x+10,actionsY,bw,()=>player.reportRows('timing:endpoint'),white)
  button(t('查看仅事件记录','Show markers'),count('仅事件','Markers',report.markers),
    x+16+bw,actionsY,bw,()=>player.reportRows('mode:marker'),white)
  if(report.differences.length && player.current!.browser.markers===false)
    text(count('差异','Diffs',report.differences.length),x+22+2.5*bw,actionsY+16,12,dim,500,'center',bw-6)
  else if(report.differences.length)button(t('查看全部差异','All replay differences'),count('差异','Diffs',report.differences.length),
    x+22+2*bw,actionsY,bw,()=>player.browse('differences'),amber)
  else text(t('无差异标记','No flags'),x+22+2.5*bw,actionsY+16,12,dim,500,'center',bw-6)
  if(!compact) {
    const rows=[
      [t('视觉时长 / 记录等待','Visual timing / timed waits'),report.timing.estimated+' / '+report.timing.recorded],
      [t('暂停 / 关键事件','Pauses / events'),report.pauses+' / '+report.events],
      [t('简模实例 / 几何提示','Generated objects / notes'),report.geometry.length+' / '+report.geometryNotes],
      [t('差异分组 / 明细','Flagged phases / details'),report.differences.length+' / '+report.differenceItems],
    ]
    rows.forEach(([label,n],i)=>{
      text(label,x+15,y+138+i*26,12,dim,500,'left',width-123)
      text(n,x+width-15,y+138+i*26,12.5,white,600,'right',85)
    })
  }
  const last=y+height-42
  if(player.error) text(cut(player.error,width-30,12),x+15,last+16,12,amber,600,'left',width-30)
  else if(report.stop){
    const stop=report.stop
    button(t('定位停止步骤','Go to stop'),cut(t('停止于 ','Stopped at ')+stop.issue,width-55,12)+'  ›',
      x+10,last,width-20,()=>player.jump(stop.atMs,true),amber)
  } else text(t('时间为回放估算，详情见导出文件','Playback time is estimated. Export for details.'),
    x+15,last+16,12,dim,500,'left',width-30)
}

export function playbackEntry(player: FilePlayback, width: number, dark: boolean, p: Tools, right: number, top: number, blocked: () => void) {
  const locked = !player.canOpen()
  const dual = width >= 540
  const library = t('协议库', 'Library')
  const first = dual ? 97 : 84, second = dual ? (width >= 820 ? 132 : 50) : 0
  const x = right - first - second
  p.surfaceBox(x, top, first + second, 44, 13, dark)
  const hot = p.add(library, x, top, first - 1, 44, locked ? blocked : () => player.showLibrary(true))
  segment(p, x + 4, top, first - 8, library, false, hot, dark, 'files')
  if (dual) {
    const title = t('导入分析 JSON', 'Open analysis JSON')
    const hover = p.add(title, x + first, top, second, 44, locked ? blocked : player.pick)
    p.box(x + first, top + 12, 1, 20, 0, dark ? night.outline : '#ccdce2')
    segment(p, x + first + 4, top, second - 8, second > 50 ? t('导入回放','Open replay') : '', false, hover, dark, 'upload')
  }
  if (locked) p.box(x, top, first + second, 44, 13, dark ? '#10223570' : '#ffffff80')
  return x
}

function quickOptions(p:Tools, prefs:Preferences, w:number, bottom:number) {
  const g=prefs.getSettings().general
  const compact=bottom<290
  const width=Math.min(w-28,compact?376:298)
  const x=14,y=63, cols=compact?2:1
  const step=compact?41:46, bw=(width-14)/cols
  const base=step*4/cols+8
  const legend=bottom>=y+base+24
  p.surfaceBox(x,y,width,base+(legend?24:0),14,true)
  if(legend)p.text(t('斜纹表示推算液量，≈ 表示时长估算', 'Stripes = inferred volume · ≈ estimated time'),
    x+width/2,y+base+8,11.5,dim,500,'center',width-24)
  replayOptions(g).forEach(({key,label,enabled,value},i)=>{
    const left=x+7+i%cols*bw, top=y+6+Math.floor(i/cols)*step
    const toggle=value?t('关闭','Disable'):t('开启','Enable')
    const hot=enabled && p.add(label+' · '+toggle,left,top,bw,step-4,()=>prefs.setGeneral({[key]:!value}))
    p.box(left+2,top,bw-4,step-4,10,hot?'#375067':'#203346')
    const center=top+step/2-2
    p.text(label,left+12,center,compact?12:13,enabled?white:'#879ba8',600,'left',bw-68)
    const track=left+bw-48
    p.box(track,center-10,36,20,10,enabled?(value?aqua:'#576e81'):'#394c5b')
    p.box(track+(value?19:3),center-7,14,14,7,enabled?(value?'#113538':white):'#8295a1')
  })
}

const transport = new Map<string, SymbolName>([
  ['|◀','previous'], ['▶|','next'], ['Ⅱ','pause'], ['◀','reverse'], ['▶','play'], ['↻','restart'], ['···','more'],
])
export function playbackOverlay(player:FilePlayback, s:Menu, actions:Command, w:number,h:number, p:Tools, prefs?:Preferences):SeekRegion|undefined {
  const {box,text,surfaceBox,add}=p
  const small=w<620
  const btn = (title:string, caption:string, x:number, y:number, dw:number, act:()=>void, active=false, pressKey?:object) => {
    const hot=add(title,x,y,dw,36,act,pressKey)
    box(x,y,dw,36,9,active?aqua:hot?night.hot:night.tile)
    const symbol = transport.get(caption)
    const ink = active ? night.contrast : white
    if (symbol && p.glyph) p.glyph(symbol,x+dw/2,y+18,20,ink)
    else text(caption,x+dw/2,y+18,caption.length<3?13:12.5,ink,650,'center',dw-7)
  }
  const active=player.current
  if (player.loading || !active) {
    surfaceBox(w/2-170,h/2-36,340,72,16,true)
    text(player.error||t('正在准备回放…','Preparing replay…'),w/2,h/2,14,white,600,'center',314)
    if(!player.loading)btn(t('退出回放','Exit replay'),t('退出','Exit'),w/2-38,h/2+44,76,()=>void player.close())
    return
  }
  const {clock,query,browser}=active
  const quality = s.playbackSettings
  if (quality && !player.controlsVisible) {
    btn(t('显示播放控制','Show controls'),t('显示控制','Controls'),w-112,h-52,96,()=>player.showControls(true))
    return
  }
  if(player.toolsOpen){ replayControls(player,s,w,h,p);return }
  const controls=prefs?.graphics.platform.panel
  const general=prefs?.getSettings().general
  if(general)browser.setMarkers(general.replayDiagnostics && general.replayMarkers)
  const currentAction=query.getCurrentAction()
  const {issue,pause,handoff,startMs,conditional,timing,stroke}=currentAction
  const warning=player.error||issue
  const english=locale()==='en-US'
  function waitingButton(top:number){
    if(player.prompt || !clock.canSkipWait || warning || browser.open || player.report || browser.optionsOpen)return
    const step=clock.index
    const label=t('跳过本次等待','Skip this wait')
    surfaceBox(w/2-69,top-50,138,42,14,true)
    btn(label,label,w/2-66,top-47,132,()=>player.skipWait(step),false,clock.cue)
  }
  const ext=query.approximated
  const badge=ext?t('简模 × ','Approx. × ')+ext:''
  const badgeWidth=badge?(english?82:68):0
  if(player.compact && !browser.open && !player.report && !browser.optionsOpen){
    const len=Math.min(w-24,462),cx=(w-len)/2,cy=h-69
    waitingButton(cy)
    surfaceBox(cx,cy,len,54,16,true)
    btn(clock.playing?t('暂停回放','Pause replay'):t('播放','Play'),clock.playing?'Ⅱ':clock.reversed?'◀':'▶',cx+8,cy+9,46,player.toggle,true)
    const span=len-200
    text(time(clock.time,false)+' / '+time(clock.duration,false),cx+68,cy+19,12,white,600,'left',span)
    box(cx+68,cy+35,span,3,1,'#42596b')
    box(cx+68,cy+35,span*clock.time/clock.duration,3,1,aqua)
    btn(t('展开时间轴','Expand timeline'),t('展开','Expand'),cx+len-120,cy+9,57,player.collapse)
    btn(t('播放控制台','Playback controls'),'···',cx+len-57,cy+9,48,()=>player.showTools(true))
    if(warning)text(warning,w/2,cy-18,12,amber,650,'center',len)
    return {x:cx+68,y:cy+23,width:span,height:24}
  }
  const railWidth=Math.min(w-24,quality?1120:808)
  const x=(w-railWidth)/2, y=h-(h<450?110:127)
  // On a short touchscreen the open list occupies the upper toolbar area.
  // Remove its underlying hit targets as well as its paint while browsing.
  const shortReport=!!player.report && h<450
  const fullList=shortReport || (browser.open&&h<(warning?430:380))
  if (!fullList && quality) viewerBar(s,w,p,query.title,badge,actions.immersive)
  else if (!fullList) {
    const tiny=w<416
    const size=tiny?44:65
    const at=controls?135:77
    const tx=at+size+8
    const titleW=w<490 ? at+size-11 : Math.min(w-212,Math.max(tx+95,Math.min(520,query.title.length*10+tx+35+badgeWidth)))
    surfaceBox(14,14,titleW,42,14,true)
    btn(t('回放报告','Replay report'),t('报告','Report'),17,17,56,()=>player.showReport(!player.report),!!player.report)
    if(controls)btn(t('回放与观察','Replay options'),t('观察','View'),77,17,54,()=>{
      const wasOpen=browser.optionsOpen
      player.browse()
      if(!wasOpen) {
        browser.showOptions()
        player.refreshDisplay()
      }
    },browser.optionsOpen)
    btn(t('播放控制台','Playback controls'),tiny?'···':t('控制台','Controls'),at,17,size,()=>player.showTools(true),!!s.director?.active)
    const showBadge=badge && titleW>badgeWidth+tx+35
    const titleWidth=titleW-tx+1-(showBadge?badgeWidth:0)
    if(titleWidth>18)text(cut(query.title,titleWidth,13),tx,35,13,white,600,'left',titleWidth)
    if (showBadge) {
      box(titleW+5-badgeWidth,23,badgeWidth,24,8,'#294359')
      text(badge,titleW+5-badgeWidth/2,35,11,dim,600,'center',badgeWidth-10)
    }
    const exitW=tiny?54:89, hideW=tiny?48:72
    surfaceBox(w-exitW-hideW-26,14,exitW+hideW+12,42,14,true)
    btn(t('隐藏播放控制','Hide controls'),t('收起','Hide'),w-exitW-hideW-23,17,hideW,()=>player.showControls(false))
    btn(t('退出回放','Exit replay'),tiny?t('退出','Exit'):t('退出回放','Exit replay'),w-exitW-17,17,exitW,()=>void player.close())
  }
  const {from,to}=player.windowMs?.()??{from:0,to:clock.duration}
  const overview=browser.index.project(railWidth-34,browser.markers,from,to)
  const offset=overview.markers.length?32:0
  const top=y-offset
  waitingButton(top)
  if (quality) box(x,top,railWidth,102+offset,15,'#091825f5','#294457')
  else surfaceBox(x,top,railWidth,102+offset,17,true)
  const end=clock.atLimit??clock.ended
  const waiting=pause&&!clock.reversed&&!clock.playing&&!end&&clock.time===startMs
  const status=warning?t('已停止','Stopped'):end?clock.reversed?t('起点','Start'):t('已结束','End'):waiting?t('等待继续','Waiting'):clock.playing?clock.reversed?t('倒放中','Reverse'):t('播放中','Playing'):t('已暂停','Paused')
  const row=actionTitle(query,currentAction)
  const range=player.magnification>1?'['+time(from,true)+' – '+time(to,true)+']  ':''
  const label=range+(clock.loop?'A ↔ B  ':player.pointA!==undefined?'A ···  ':'')+(english?(handoff??row).en:(handoff??row).label)
  const count=(clock.index+1)+' / '+query.totalSteps
  const tWidth=small?91:124
  box(x+10,top+9,62,24,7,warning?'#4a3435':'#193f46')
  text(status,x+41,top+21,12,warning?amber:aqua,650,'center',55)
  text(cut(count+'   '+label,railWidth-96-tWidth,13),x+79,top+21,13,white,600,'left',railWidth-96-tWidth)
  const fine=query.durationMs<10000
  text(time(clock.time,fine)+' / '+time(query.durationMs,fine),x+railWidth-16,top+21,12,dim,550,'right',tWidth)
  const sx=x+17, sw=railWidth-34, sy=y+46
  box(sx,sy-2,sw,4,2,'#42596b')
  const local=(ms:number)=>sw*(ms-from)/(to-from)
  const fill=local(clock.time)
  if(clock.loop){
    const l=Math.max(0,local(clock.loop.start)),r=Math.min(sw,local(clock.loop.end))
    box(sx+l,sy-7,r-l,14,5,'#efb97055')
  }
  for(const at of [player.pointA,clock.loop?.end]){
    if(at!==undefined && at>=from && at<=to)box(sx+local(at)-1,sy-9,2,18,1,amber)
  }
  if(fill>0)box(sx,sy-2,fill,4,2,aqua)
  for (const tick of overview.ticks) box(sx+tick-.75,sy-3,1.5,6,1,'#132238b8')
  let hover:Marker|undefined
  for(const group of overview.markers) {
    const px=sx+group.fraction*sw
    const first=group.entries[0], n=group.entries.length
    const multi=n>1
    const flagged=group.priority==='difference'
    const title=multi?t('展开事件组','Expand events')+' × '+n+(flagged?t(' · 有差异',' · Differences'):''):
      flagged?t('查看差异','Show differences')+' · '+(english?first.en:first.label):
      t('定位事件','Go to event')+' · '+(english?first.en:first.label)
    const hot=add(title+' · #'+(first.source+1)+' · '+precise(first.at),px-16,sy-43,32,30,
      ()=>multi?player.browse('events',group):flagged?
        player.browse('differences',browser.index.details(first)):player.jump(first.at))
    if(hot)hover=group
    const color=flagged?annotationTint(group.entries):tint(group.priority)
    const selected=hot || browser.group===group || browser.group?.action===first
    const caption=multi?(n>999?'999+':String(n)):group.priority==='pause'?'Ⅱ':flagged&&color===blue?'i':
      group.priority==='error'||flagged?'!':''
    const mw=caption?Math.max(20,caption.length*5+9):10
    box(px-.65,sy-23,1.3,16,1,color+'ad')
    box(px-mw/2,sy-(caption?38:33),mw,caption?20:10,6,selected?color:caption?'#213c4f':color,caption?color+'95':undefined)
    if(caption) text(caption,px,sy-28,11.5,selected?'#0d3339':color,650)
  }
  box(sx+fill-7,sy-7,14,14,7,white,night.surface)
  box(sx+fill-3,sy-3,6,6,3,night.hot)
  const at=y+58, bw=small?40:46
  const position=x+10
  btn(t('上一步','Previous step'),'|◀' ,position,at,bw,()=>player.step(-1))
  const playTitle=clock.playing?t('暂停回放','Pause replay'):end?clock.reversed?t('从末尾倒放','Reverse from end'):t('重新播放','Replay'):waiting&&handoff?t('继续人工移交','Continue handoff'):t('播放','Play')
  btn(playTitle,clock.playing?'Ⅱ':end?'↻':clock.reversed?'◀':'▶',position+bw+5,at,bw+6,player.toggle,true)
  btn(t('下一步','Next step'),'▶|',position+2*bw+16,at,bw,()=>player.step(1))
  const part=query.getCurrentPhase()
  const info=timing==='endpoint' ? t('按终点示意','Endpoint only') :
    conditional ? t('条件归位 · 保留姿态','Conditional · pose held') :
    query.moduleSummary(english) || (part?(english?part.en:part.label):
      timing==='recorded'?t('记录时长','Recorded'):
      timing==='state'?t('状态变化','State only'):t('视觉时长','Visual timing'))
  const qualityWidth=quality?(small?56:114):0
  const actionWidth=small?(quality?52:62):86
  const infoWidth=railWidth-3*bw-actionWidth-120-qualityWidth
  const infoX=x+3*bw+38
  if(infoWidth>32 && stroke && clock.time>=stroke.start && clock.time<=stroke.end && stroke.end>stroke.start) {
    const fraction=(clock.time-stroke.start)/(stroke.end-stroke.start)
    const percent=(stroke.estimated?'≈':'')+Math.floor(fraction*100)+'%'
    const caption=infoWidth<120?percent:percent+'  ·  '+cut(info,infoWidth-62,12)
    text(caption,infoX,at+12,12,aqua,600,'left',infoWidth)
    box(infoX,at+25,infoWidth,3,1.5,'#42596b')
    if(fraction>0)box(infoX,at+25,infoWidth*fraction,3,1.5,aqua)
  } else if(infoWidth>32) text(cut(info,infoWidth,12),infoX,at+18,12,dim,500,'left',infoWidth)
  btn(t('回放索引','Timeline'),t('索引','Timeline'),x+railWidth-78-actionWidth-qualityWidth,at,actionWidth,
    ()=>player.browse(browser.open?undefined:'commands'),browser.open)
  if(quality) btn(t('回放画质','Playback quality'),(small?'':t('画质 · ','Quality · '))+quality.label(),
    x+railWidth-72-qualityWidth,at,qualityWidth-6,quality.open)
  btn(t('切换倍速','Playback speed'),(clock.reversed?'−':'')+clock.speed+'×',x+railWidth-72,at,62,player.speed)
  const showWarning=warning&&!fullList&&!player.report&&!browser.optionsOpen
  if(handoff && !player.prompt && !warning && !browser.open && !player.report && !browser.optionsOpen){
    const path=(english?handoff.en:handoff.label).split(' · ').pop()
    const hint=waiting?t('人工移交  '+path+'   ·   点 ▶ 继续','Manual  '+path+'   ·   Press ▶ to continue'):label
    surfaceBox(x,top-47,railWidth,38,12,true)
    text(hint,x+railWidth/2,top-28,13,aqua,650,'center',railWidth-24)
  }
  if(showWarning){
    surfaceBox(x,top-47,railWidth,38,12,true)
    text(warning,x+railWidth/2,top-28,13,'#ffcb9b',600,'center',railWidth-24)
  }
  const list=browser.open ? navigator(player,w,top-(showWarning?54:10),p) : undefined
  const mark=browser.open?undefined:hover?.entries[0]
  if(player.report)reportPanel(player,w,top,shortReport,p)
  if(browser.optionsOpen && prefs)quickOptions(p,prefs,w,top)
  const tooltip=player.report||browser.optionsOpen?undefined:(player.tooltip??mark?.at)
  if (tooltip!==undefined && !warning) {
    const ms=tooltip, i=mark?.source??clock.indexAt(ms)
    const here=browser.index.commands[i], phase=browser.index.active(ms)
    const width=Math.min(292,railWidth-8)
    const left=Math.max(x+4,Math.min(x+railWidth-width-4,sx+local(ms)-width/2))
    const up=top-68
    box(left,up,width,58,12,'#0c1c2cf7','#6e98aa')
    text('#'+(i+1)+'   '+cut(english?here.en:here.label,width-156,12),left+13,up+17,12.5,white,650,'left',width-108)
    text(precise(ms),left+width-13,up+17,12,aqua,600,'right',82)
    const caption=mark&&hover?(hover.priority==='difference'?
      t('差异动作 · ','Flagged actions · ')+hover.entries.filter(e=>e.differences).length:
      hover.entries.length>1?
      t('展开 ','View ')+hover.entries.length+t(' 个事件',' events')+' · #'+(mark.source+1)+'–#'+(hover.entries.at(-1)!.source+1):
      (english?mark.en:mark.label)):phase?(english?phase.en:phase.label):precise(here.at)+' – '+precise(here.end)
    text(cut(caption,width-26,12),left+13,up+39,12,dim,500,'left',width-26)
  }
  return {x:sx,y:sy-12,width:sw,height:24,list,from:from/clock.duration,to:to/clock.duration}
}
