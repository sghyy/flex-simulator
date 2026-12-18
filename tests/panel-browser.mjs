import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out=process.env.FLEX_PANEL_CAPTURE
if(out) mkdirSync(out,{recursive:true})
const server=await createServer({server:{host:'127.0.0.1',port:5397,open:false,watch:null,hmr:false}})
await server.listen()
let browser
try {
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
  for(const zh of [false,true]){
    const page=await browser.newPage({viewport:{width:1024,height:600}})
    await page.clock.install()
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    await page.route('**/panel-test',route=>route.fulfill({contentType:'text/html',body:'<body style="margin:0"></body>'}))
    await page.goto(server.resolvedUrls.local[0]+'panel-test')
    const read=(fn,arg)=>page.evaluate(fn,arg)
    await read(async zh=>{
      const {createScreen}=await import('/src/flex/display/screen.ts')
      const {loadDisplayFonts}=await import('/src/flex/display/displayFonts.ts')
      await loadDisplayFonts()
      const screen=createScreen(()=>{})
      document.body.appendChild(screen.canvas)
      const ctx=screen.canvas.getContext('2d')
      const rows=[]
      const draw=ctx.fillText.bind(ctx),fill=ctx.fillRect.bind(ctx)
      ctx.fillText=(s,x,y,...args)=>{rows.push({s,x,y});draw(s,x,y,...args)}
      ctx.fillRect=(x,y,w,h)=>{if(x===0&&y===0&&w===1024&&h===600)rows.length=0;fill(x,y,w,h)}
      const state={lights:true,leds:true,door:false,homes:0,blocked:false}
      screen.bindDisplay({
        lights:()=>state.lights,doorClosed:()=>state.door,busy:()=>state.blocked,
        toggle:async()=>{state.lights=!state.lights},home:async()=>{state.homes++},leds:on=>{state.leds=on},
        capture:async()=>createImageBitmap(screen.canvas),
      })
      screen.setLanguage(zh?'zh-CN':'en-US')
      screen.setInstruments('Flex 1-Channel 50 µL',null)
      window.panel={screen,state,rows}
    },zh)
    const l=(en,cn)=>zh?cn:en
    const tap=(x,y)=>read(([x,y])=>panel.screen.tap(x,y),[x,y])
    const scroll=n=>read(n=>panel.screen.scroll(n),n)
    const key=()=>read(()=>JSON.parse(panel.screen.pressKey))
    const state=()=>read(()=>panel.state)
    const row=async (text,top=0)=>read(([text,top])=>panel.rows.find(r=>r.s===text&&r.y>=top&&r.y<590),[text,top])
    const snap=async name=>{
      if (!out) return
      const data=await read(()=>panel.screen.canvas.toDataURL())
      writeFileSync(resolve(out,(zh?'zh-':'en-')+name+'.png'),Buffer.from(data.split(',')[1],'base64'))
    }
    const hit=async(text,top=0)=>{
      const item=await row(text,top)
      assert.ok(item,'No '+text+' on '+JSON.stringify(await read(()=>panel.rows)))
      await tap(item.x+3,item.y)
    }
    const find=async (text)=>{
      await scroll(-8000)
      for(let i=0;i<15;i++){
        const item=await row(text,132)
        if(item) return item
        await scroll(275)
      }
      assert.fail('Missing '+text+' on '+JSON.stringify(await read(()=>panel.rows)))
    }
    const pick=async(text,pageName)=>{
      const item=await find(text)
      await tap(492,item.y)
      if(pageName) assert.ok((await key()).includes(pageName),text+' '+JSON.stringify(await key()))
    }
    const back=()=>tap(54,62)
    await hit(l('Settings','设置'))
    await snap('01-settings')
    for(const [text,name] of [[l('Network settings','网络设置'),'NetworkSettings'],[l('Robot name','机器人名称'),'RobotName'],
      [l('Robot system version','机器人系统版本'),'RobotSystemVersion'],[l('Language','语言 (Language)'),'LanguageSetting'],
      [l('File manager','文件管理器'),'FileManager'],[l('Devices','设备'),'Devices']]){
      await pick(text,name)
      await snap(name)
      await back()
      assert.ok((await key()).includes('Settings'))
    }
    await pick(l('Status LEDs','状态LED灯'))
    assert.equal((await state()).leds,false)
    assert.equal((await state()).lights,true)
    await snap('02-controls')
    const stored=()=>read(()=>JSON.parse(localStorage.getItem('flex-simulator.odd.v1')))
    await pick(l('Automatically download updates','自动下载更新'))
    assert.equal((await stored()).updates,false)
    await pick(l('Touchscreen sleep','触控屏休眠'),'TouchscreenSleep')
    await scroll(1000)
    await tap(470,515)
    assert.equal((await stored()).sleep,60)
    await snap('03-sleep')
    await page.clock.fastForward(3600010)
    assert.ok((await key()).includes('sleep'))
    await tap(54,62)
    assert.ok(!(await key()).includes('sleep') && (await key()).includes('TouchscreenSleep'))
    await back()
    await pick(l('Touchscreen brightness','触控屏亮度'),'TouchscreenBrightness')
    await tap(80,322)
    assert.equal((await stored()).display,5)
    await snap('04-brightness')
    await tap(944,322)
    await back()
    await pick(l('Camera preferences','摄像头偏好设置'),'CameraPreferences')
    await tap(919,257)
    await tap(919,424)
    assert.equal((await stored()).live,true)
    await snap('05-camera')
    await scroll(999)
    await hit(l('Image and video settings','图像和视频设置'))
    await snap('06-controls')
    await tap(405,155);await tap(425,352)
    assert.equal((await stored()).zoom,1.5)
    await back()
    for(let i=1;i<4;i++){await tap(463,165+88*i);await tap(944,322);await back()}
    assert.equal((await stored()).saturation,75)
    await tap(875,60)
    await page.waitForFunction(()=>JSON.parse(panel.screen.pressKey).includes('preview'))
    await snap('07-preview')
    await tap(904,58)
    await tap(422,513)
    assert.equal((await stored()).zoom,1)
    await back();await back()
    await pick(l('Privacy','隐私'),'Privacy')
    await tap(904,277)
    assert.equal((await stored()).analytics,true)
    await snap('08-privacy')
    await back()
    await pick(l('Robot encryption key','机器人加密密钥'),'RobotEncryptionKey')
    await tap(190,156)
    await snap('09-key')
    await tap(533,475);await back()
    await pick(l('Download protocol source file','下载协议源文件'))
    await pick(l('Recovery mode','恢复模式'))
    await pick(l('Home gantry on restart','重启时龙门架归位'))
    await pick(l('Disable Stacker sensors for labware detection','禁用堆栈传感器的耗材检测'))
    assert.deepEqual(await stored().then(v=>[v.includeSource,v.recovery,v.homeOnBoot,v.disableStackerSensors]),[true,false,false,true])
    await pick(l('Device reset','设备重置'),'DeviceReset')
    await tap(494,521)
    assert.ok((await key()).includes('DeviceReset'))
    await scroll(900);await tap(883,370)
    await snap('10-reset')
    await tap(416,514)
    assert.ok((await key()).includes('reset'))
    await snap('11-confirm')
    await tap(713,462)
    assert.ok((await key()).includes('reset'))
    const saved = await stored()
    assert.equal(saved.analytics,true)
    await tap(716,351)
    assert.ok((await key()).some(k=>String(k).startsWith('FirstSetup/')))
    await back()
    assert.ok((await key()).includes('reset'))
    assert.deepEqual(await stored(), saved)
    await tap(324,463);await back()
    await pick(l('Update channel','更新频道'),'UpdateChannel')
    assert.equal(await row('Alpha'),undefined)
    await tap(485,358);await back()
    assert.equal((await stored()).channel,'Beta')
    await pick(l('Developer tools','开发者工具'))
    await scroll(9999)
    await snap('12-developer')
    await tap(420,516)
    assert.equal((await stored()).showGitDetails,true)
    await pick(l('Update channel','更新频道'),'UpdateChannel')
    await hit('Alpha');await snap('13-channel');await back()
    assert.equal((await stored()).channel,'Alpha')
    await pick(l('Robot system version','机器人系统版本'),'RobotSystemVersion')
    assert.ok(await row('v10.1.0'))
    await snap('14-version')
    await back()
    await pick(l('Language','语言 (Language)'),'LanguageSetting')
    await tap(325,zh?178:270)
    assert.equal(await read(()=>panel.screen.language),zh?'en-US':'zh-CN')
    await tap(325,zh?270:178)
    await back()
    await tap(954,60);await tap(712,104)
    assert.equal((await state()).homes,0)
    await snap('15-guard')
    await tap(506,475)
    await read(()=>{panel.state.door=true})
    await tap(720,102)
    assert.equal((await state()).homes,1)
    await tap(956,60);await tap(741,507)
    assert.equal((await state()).lights,false)
    await tap(956,60);await snap('16-menu');await tap(750,293)
    await snap('17-power')
    await tap(679,405)
    assert.ok((await key()).includes('off'))
    await tap(490,279)
    await page.waitForFunction(()=>!JSON.parse(panel.screen.pressKey).includes('restarting'))
    await hit(l('Instruments','硬件'))
    await tap(285,160);await tap(948,60);await tap(685,88)
    await snap('18-tips')
    assert.ok((await key()).includes('before'))
    await tap(650,440);await tap(460,258);await tap(105,230);await tap(702,492)
    assert.ok((await key()).includes('preview'))
    await tap(895,60);await tap(689,486)
    assert.equal((await key())[1],'Left')
    assert.deepEqual(errors,[])
    await page.close()
    console.log(zh?'中文':'English','settings routes, toggles, dialogs, clock, power and instrument navigation passed')
  }
}finally{
  await browser?.close()
  await server.close()
}
