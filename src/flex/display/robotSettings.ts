import { createFirstSetup } from './firstSetup.ts'
import baseline from '../baseline.json' with { type:'json' }
import { languages, messages, type DisplayLanguage } from './messages.ts'
import { painter, BLUE, INK, MUTED, PALE, PANEL, RED, WHITE, type Painter } from './protocolPaint.ts'
import { createConnectedPages } from './connectedPages.ts'
import { createCameraPages } from './cameraPages.ts'
import { channels, minutes, type Switch, type PanelPrefs } from './panelPreferences.ts'
import { cards, levelTiles, radio, type Row } from './settingComponents.ts'
import type { Glyph } from './art.ts'

type Connected = 'NetworkSettings'|'RobotName'|'Devices'|'FileManager'
type Child = Connected|'RobotSystemVersion'|'LanguageSetting'|'TouchscreenSleep'|'TouchscreenBrightness'|
  'CameraPreferences'|'Privacy'|'RobotEncryptionKey'|'DeviceReset'|'UpdateChannel'

const flags = {
  forceHttpPolling:['Poll all network requests instead of using MQTT','使用轮询代替 MQTT'],
  protocolStats:['Protocol Stats','协议统计'],
  enableRunNotes:['Display Notes During a Protocol Run','运行时显示备注'],
  protocolTimeline:['Protocol Timeline','协议时间线'],
  enableLabwareCreator:['Enable App Labware Creator','启用耗材编辑器'],
  reactQueryDevtools:['Enable React Query Devtools','启用 React Query 开发工具'],
  reactScan:['Enable React Scan','启用 React Scan'],
  quickTransferProtocolContentsLog:['Enable QT Protocol Contents Logging','记录快速移液协议内容'],
  robotSearchBar:['Adds a robot search bar on select pages','在部分页面显示机器人搜索栏'],
  showGitDetails:['Show git commit details in Robot System Version','在机器人系统版本中显示 Git 提交详情'],
} satisfies Partial<Record<Switch,string[]>>

function connected(child:Child|null):child is Connected {
  return child==='NetworkSettings'||child==='RobotName'||child==='Devices'||child==='FileManager'
}

export function createRobotSettings(ctx: CanvasRenderingContext2D, prefs: PanelPrefs,
  sources: Parameters<typeof createConnectedPages>[0], refresh:()=>void, capture:()=>Promise<ImageBitmap>,
  setLanguage:(lang:DisplayLanguage)=>void, leds:(on:boolean)=>void) {
  const net=createConnectedPages(sources)
  const setup=createFirstSetup()
  let preview=false, resetOffset=0
  const camera=createCameraPages(prefs,refresh,capture)
  let child:Child|null=null
  let dialog:'key'|'reset'|null=null
  let selected=0
  let rootOffset=0, offset=0, limit=0, last=''
  function key() {
    if (preview) return 'FirstSetup/'+setup.page
    if (dialog) return dialog
    if (connected(child)) return net.page
    if (child==='CameraPreferences') return camera.page
    return child ?? 'Settings'
  }
  function open(page:Child|null) {
    preview=false
    camera.reset()
    selected=0
    dialog=null
    child=page
    if (connected(page)) net.open(page)
    last=''
  }
  const back=()=>open(null)
  function root(p:Painter, lang:DisplayLanguage) {
    const {t}=p, m=messages[lang], v=prefs.data
    const page=(to:Child,icon:Glyph,text:string,info?:string):Row=>({text,icon,info,run:()=>open(to)})
    const option=(id:Switch,icon:Glyph,text:string,info?:string):Row=>({
      text,icon,info,checked:v[id],run(){
        prefs.toggle(id)
        if (id==='leds') leds(prefs.data.leds)
      },
    })
    // ODD RobotSettingsList order, including the conditional developer section.
    const rows:Row[]=[
      page('NetworkSettings','network',m.network,m.disconnected),
      page('RobotName','robot',m.robot,v.name),
      page('RobotSystemVersion','version',m.version,'v'+baseline.robotSoftwareVersion),
      page('LanguageSetting','globe',m.language,languages.find(l=>l.id===lang)!.name),
      page('FileManager','folder',m.files,m.filesHint),
      option('leds','lamp',m.lights,t('Control the strip of color lights on the front of the robot.','控制机器人前方的彩色灯带。')),
      option('updates','update',m.updates,t('If on, fetch updates in the background when released.','启用后，在后台获取已发布的更新。')),
      page('TouchscreenSleep','sleep',m.sleep),
      page('TouchscreenBrightness','brightness',m.brightness),
      page('CameraPreferences','camera',m.camera,t('Choose how to use the deck camera during runs.','选择在运行期间如何使用工作台摄像头。')),
      page('Devices','devices',m.devices),
      page('Privacy','privacy',m.privacy,t('Choose what data to share with Opentrons.','选择要与 Opentrons 共享的数据。')),
      page('RobotEncryptionKey','key',t('Robot encryption key','机器人加密密钥')),
      option('includeSource','update',t('Download protocol source file','下载协议源文件'),t('Include protocol source file in run record downloads.','在下载运行记录时包含协议源文件。')),
      option('recovery','recovery',t('Recovery mode','恢复模式'),t('Pause on protocol errors instead of canceling the run.','协议出错时暂停运行。')),
      page('DeviceReset','restart',t('Device reset','设备重置')),
      option('homeOnBoot','gantry',t('Home gantry on restart','重启时龙门架归位'),t('Homes the gantry along the z-axis.','使龙门架沿 Z 轴归位。')),
      option('disableStackerSensors','stacker',t('Disable Stacker sensors for labware detection','禁用堆栈传感器的耗材检测'),t('Applies to X and Z axes for all connected Stackers.','适用于所有已连接堆栈的 X 轴和 Z 轴。')),
      page('UpdateChannel','channel',t('Update channel','更新频道')),
      option('developer','tools',t('Developer tools','开发者工具'),t('Access additional logging and feature flags.','访问额外的日志记录和功能标志。')),
    ]
    if (v.developer) for (const id of Object.keys(flags) as (keyof typeof flags)[]) {
      rows.push(option(id,'warning',t(flags[id][0],flags[id][1])))
    }
    cards(p,rows)
  }

  function version(p:Painter, lang:DisplayLanguage) {
    const {t}=p, m=messages[lang]
    p.back(m.version,back,886)
    p.label(m.releaseNotes+' https://github.com/Opentrons/opentrons/releases',40,146,23,MUTED,400,944)
    const details=[[m.currentVersion,baseline.robotSoftwareVersion]]
    if (prefs.data.showGitDetails) details.push(
      [t('Current Git commit','当前 Git 提交'),baseline.sourceCommit],
      [t('Source tag','源码标签'),baseline.sourceTag])
    details.forEach(([text,value],i)=>{
      const y=192+i*88
      p.box(40,y,944,80,PANEL,10)
      p.label(text,64,y+40)
      p.label(value,960,y+40,i===1?22:28,INK,400,618,'right')
    })
  }

  function reset(p:Painter, lang:DisplayLanguage) {
    const {t}=p
    p.back(t('Device reset','设备重置'),back,654)
    p.mark(644,62,false,32,'#f09d20')
    p.label(t('Resets cannot be undone','重置无法撤销'),674,62,22,INK,600,312)
    const labels=[
      t('Clear pipette calibration','清除移液器校准'),
      t('Clear gripper calibration','清除转板抓手校准'),
      t('Clear module calibration','清除模块校准'),
      t('Clear labware offset data','清除耗材校准数据'),
      t('Clear protocol run history','清除协议运行历史'),
      t('Clear all stored data','清除所有存储的数据'),
    ]
    p.list(124,344,652,y=>{
      labels.forEach((text,i)=>{
        const checked=i===5 ? selected===31 : !!(selected & 1<<i)
        const h=i===5?138:i===4?108:84
        const color=checked?WHITE:INK
        p.box(40,y,944,h,checked?BLUE:PALE)
        p.label(text,64,y+(i<4?42:32),28,color)
        if (i>=4) p.multi(i===4?t('Clears information about past runs of all protocols.','清除所有协议的过往运行信息。'):
          t('Clears calibrations, protocols, and all settings. You’ll have to redo initial setup before using the robot again.',
            '清除校准数据、协议和所有设置，再次使用机器人前必须重新进行初始设置。'),64,y+(i===4?73:86),800,22,checked?WHITE:MUTED)
        p.box(918,y+h/2-17,34,34,color,6)
        if (checked) p.glyph('check',935,y+h/2,28,BLUE)
        else p.box(921,y+h/2-14,28,28,PALE,4)
        p.add(40,y,944,h,()=>{selected=i===5 ? selected===31 ? 0 : 31 : selected ^ (1<<i)})
        y+=h+8
      })
    })
    p.button(t('Clear data and restart robot','清除数据并重启机器人'),40,492,944,68,
      selected ? ()=>{resetOffset=offset;dialog='reset'} : undefined,RED,WHITE,26)
    if (dialog==='reset') {
      const close=()=>{dialog=null;last='DeviceReset';offset=resetOffset}
      p.dim(close,114,68,796,464)
      p.mark(166,120,false,34,'#f09d20')
      p.label(t('Are you sure you want to reset your device?','确认重置设备吗？'),199,120,28,INK,700,680)
      p.box(114,171,796,1,PANEL,0)
      p.multi(t('This permanently deletes the selected data and restarts the robot.','此操作会永久删除所选数据并重启机器人。'),150,241,715,27,INK)
      p.label(t('Preview only. Nothing is deleted.','预览不会删除任何数据。'),150,348,22,MUTED,400,365)
      p.button(t('Preview initial setup','预览初始设置'),529,316,343,64,()=>{
        setup.open(lang==='zh-CN')
        preview=true
      },PALE,INK,24)
      p.button(t('Go back','返回'),150,430,350,68,close,PALE,INK,26)
      p.button(t('Confirm','确认'),512,430,360,68,undefined,RED,WHITE,26)
    }
  }
  function paint(lang:DisplayLanguage, navigation:()=>void) {
    const name=key()
    if (last!==name) {offset=0;last=name}
    const p=painter(ctx,lang==='zh-CN',child?offset:rootOffset)
    const {t}=p, m=messages[lang], v=prefs.data
    if (preview) setup.paint(p,()=>{preview=false})
    else if (!child) {navigation();root(p,lang)}
    else if (connected(child)) net.paint(p,back,v.name,value=>prefs.change({name:value}))
    else if (child==='CameraPreferences') camera.paint(p,back)
    else if (child==='RobotSystemVersion') version(p,lang)
    else if (child==='DeviceReset') reset(p,lang)
    else if (child==='LanguageSetting') {
      p.back(m.language,back,880)
      languages.forEach(({id,name},i)=>radio(p,140+i*92,name,id===lang,()=>setLanguage(id)))
    } else if (child==='TouchscreenSleep') {
      p.back(m.sleep,back,880)
      p.list(124,476,minutes.length*92+32,y=>minutes.forEach((n,i)=>radio(p,y+i*92,
        n===0?t('Never','从不'):n===60?t('1 hour','1 小时'):t(n+' minutes',n+' 分钟'),v.sleep===n,
        ()=>prefs.change({sleep:n}))))
    } else if (child==='TouchscreenBrightness') {
      p.back(m.brightness,back,880)
      levelTiles(p,6,1,v.display,display=>prefs.change({display}))
    } else if (child==='UpdateChannel') {
      p.back(t('Update channel','更新频道'),back)
      p.multi(t('Stable receives the latest stable releases. Beta gives early access to features that are still being tested.',
        '稳定版接收最新的正式发布。测试版可提前体验尚在测试中的功能。'),40,165,944,26,INK,400,3)
      channels.slice(0,v.developer?3:2).forEach((channel,i)=>radio(p,233+i*92,channel,channel===v.channel,
        ()=>prefs.change({channel}),i===2?t('Alpha versions may contain significant bugs.','Alpha 版本可能包含重大错误。'):undefined))
    } else if (child==='Privacy') {
      p.back(m.privacy,back)
      p.multi(t('Opentrons cares about your privacy. Choose which data you want to share.','Opentrons 重视您的隐私。请选择希望共享的数据。'),40,163,944,26,INK)
      cards(p,[{text:t('Share touchscreen usage','共享触摸屏使用情况'),info:t('Data on how you interact with the touchscreen on Flex.','关于您如何在 Flex 上与触摸屏交互的数据。'),
        checked:v.analytics,run:()=>prefs.toggle('analytics')}],224)
      p.label(t('No data leaves this simulator.','模拟器不会发送任何数据。'),40,388,22,MUTED,400,944)
    } else if (child==='RobotEncryptionKey') {
      p.back(t('Robot encryption key','机器人加密密钥'),back,870)
      cards(p,[{text:t('View robot generated key','查看机器人生成的密钥'),run:()=>{dialog='key'}}])
      if (dialog==='key') {
        p.dim(()=>{dialog=null},147,56,730,488)
        p.label(t('Robot encryption key','机器人加密密钥'),179,104,30,INK,700)
        p.box(147,155,730,1,PANEL,0)
        p.label('— — — — — —',512,250,44,INK,600,622,'center')
        p.multi(t('This simulator has no device key.','模拟器没有设备密钥。'),512,358,660,26,MUTED,400,2,'center')
        p.button(t('Dismiss','关闭'),179,452,666,60,()=>{dialog=null})
      }
    }
    limit=p.limit
    if (child) offset=Math.min(offset,limit)
    else rootOffset=Math.min(rootOffset,limit)
    return p.hits
  }
  return {
    key,paint,
    get filesOpen(){return child==='FileManager'},
    close(){back();rootOffset=0},
    scroll(delta:number) {
      const before=child?offset:rootOffset
      const next=Math.min(limit,Math.max(0,before+delta))
      if (child) offset=next
      else rootOffset=next
      return before!==next
    },
  }
}
