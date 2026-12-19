import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_ONBOARD_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 5428, open: false, watch: null, hmr: false } })
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  for (const zh of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1024, height: 600 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/onboard-test', route =>
      route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }))
    await page.goto(server.resolvedUrls.local[0] + 'onboard-test')
    const read = (fn, arg) => page.evaluate(fn, arg)
    await read(async zh => {
      const { createScreen } = await import('/src/flex/display/screen.ts')
      const { loadDisplayFonts } = await import('/src/flex/display/displayFonts.ts')
      await loadDisplayFonts()
      const lcd = createScreen(() => {})
      document.body.appendChild(lcd.canvas)
      lcd.setLanguage(zh ? 'zh-CN' : 'en-US')
      const ctx = lcd.canvas.getContext('2d')
      const labels = []
      const original = ctx.fillText.bind(ctx)
      ctx.fillText = (s, ...args) => { labels.push(s); original(s, ...args) }
      const first = {
        id: 'a', title: 'Alpha', filename: 'alpha.json', builtin: true,
        steps: 10000, durationMs: 70000, hasParameters: false, hardware: [], labware: [],
      }
      const second = {
        ...first, id: 'b', title: 'Bravo', filename: 'bravo.json', builtin: false,
        importedAt: 100000, author: 'Test', hasParameters: true, runTimeParameters: [{ value: 'sensitive' }],
        hardware: [{ slot: 'left', part: 'single50' }, { slot: 'A3', part: 'stagingMagnetic' },
          {slot:'B3',part:'reader'}, {slot:'C1',part:'temperature'}, {slot:'D3',part:'chute'}],
        labware: [{ slot: 'A1', initial: true, name: 'First item' }, { slot: 'D2', initial: false, name: 'Later item' }],
        liquids: [{ name: 'Example color', color: '#4020ff' }],
      }
      const { createLibrary } = await import('/src/flex/playback/library.ts')
      const { openLibraryStore } = await import('/src/flex/playback/libraryStore.ts')
      const store = await openLibraryStore()
      const originalFile = {
        runTimeParameters: [
          {displayName:'Orientation',type:'str',choices:[{displayName:'Left',value:'l'},
            {displayName:'Right',value:'r'}],default:'l',value:'r'},
          {displayName:'Display lights',type:'bool',default:true,value:false},
          {displayName:'Count',type:'int',default:5,value:0,min:0,max:5,suffix:'pcs'},
          {displayName:'No selection',type:'int',default:10},
          {displayName:'Table',type:'csv_file',file:{name:'table.csv',data:'sensitive'}},
        ],
        commands:[{commandType:'setRailLights',params:{on:false},result:{}}],
      }
      await store.save({ ...second, runTimeParameters:undefined },JSON.stringify(originalFile))
      let updates=0
      const oldLibrary=createLibrary(()=>updates++)
      await oldLibrary.ready
      if (oldLibrary.detail('b') || JSON.stringify(oldLibrary.entries).includes('table.csv')) throw Error('Heavy summary')
      await oldLibrary.ensureDetails('b')
      if (updates!==2) throw Error('Missing details update')
      const {parameters}=oldLibrary.detail('b')
      const firstWare={id:'x',slot:'A1',stack:'base',name:'First item',kind:'wells',cols:12,rows:8,
        width:128,height:86,depth:1,quantity:2,standard:true,
        openings:Array.from({length:96},(_,i)=>({
          well:'ABCDEFGH'[i%8]+(1+Math.floor(i/8)), x:14+Math.floor(i/8)*9,y:11+i%8*9,
          width:7,height:7,round:true,fill:i<32?{name:'Example color',color:'#4020ff',volume:0}:
            i<64?{name:'Demo',color:'#e19635',volume:0}:undefined,
        }))}
      const more=['A4','B2','C1','D1','D2','offDeck'].map((slot,i)=>({
        ...firstWare,id:'o'+i,stack:'o'+i,slot,name:'Display '+(i+1),
        ...(i%2 ? {kind:'tips',openings:[]} : {}),
      }))
      const info={
        parameters,labware:[firstWare,{...firstWare,kind:'tips',name:'Later item',quantity:1,standard:false}],
        liquids:second.liquids,deck:{items:[
          {...firstWare,depth:0,id:'base',name:'Support',kind:'solid',openings:[],cols:0,rows:0},
          firstWare,...more],fixtures:second.hardware.slice(1)},
      }
      const state = { entries: [second, first], starts: [], exits: 0, cancels: 0, reads: 0, strategy:'verify' }
      const port = {
        list: () => state.entries,
        strategy: () => state.strategy,
        detail: id => {
          const entry = state.entries.find(e => e.id === id)
          if (!entry) return
          const problems = id === 'b' ? [{ slot: 'left', expected: 'single50', kind: 'missing' },
            {slot:'A4',expected:'staging',actual:'reader',actualSlot:'A3',kind:'conflict'}] : []
          return { entry, check: { ready: !problems.length, problems },details:id==='b'?info:undefined,strategy:state.strategy }
        },
        start: async (id, ...extra) => {
          state.starts.push({ id, strategy:state.strategy, ...extra })
          if (state.reject) return false
          const { entry } = port.detail(id)
          entry.lastUsed = 200000
          state.run = {
            id, title: entry.title, status: 'running', step: 1, total: 10000, percent: 0, elapsedMs: 200,
            actionAt: n => { state.reads++; return { en: 'Action ' + n, label: '动作 ' + n } },
          }
          return true
        },
        run: () => state.run,
        toggle: () => {
          state.run.status = state.run.status === 'running' ? 'paused' : 'running'
          lcd.refreshProtocol()
        },
        cancel: async () => { state.cancels++; state.run = undefined; lcd.refreshProtocol(); return true },
        exit: async () => { state.exits++; state.run = undefined; lcd.refreshProtocol(); return true },
      }
      lcd.bindPlayback(port)
      window.panel = { lcd, state, labels }
    }, zh)
    const t = (en, cn) => zh ? cn : en
    const tap = (x, y) => read(([a, b]) => panel.lcd.tap(a, b), [x, y])
    const key = () => read(() => panel.lcd.pressKey)
    const words = () => read(() => {
      panel.labels.length = 0
      panel.lcd.refreshProtocol()
      return panel.labels
    })
    const shown = async s => {
      const text = await words()
      assert.ok(text.includes(s), s + ' missing from ' + JSON.stringify(text))
    }
    const snap = async name => {
      if (!out) return
      const data = await read(() => panel.lcd.canvas.toDataURL())
      writeFileSync(resolve(out, (zh ? 'zh-' : 'en-') + name + '.png'), Buffer.from(data.split(',')[1], 'base64'))
    }
    await tap(360, 56)
    await shown('Alpha')
    await snap('list')
    await tap(360, 250)
    await shown('Alpha')
    assert.ok(!(await words()).includes(t('Parameters', '参数')))
    await tap(52, 82)
    await tap(360, 335)
    await shown('Bravo')
    await shown(t('Parameters', '参数'))
    await shown('Test')
    assert.ok(!(await words()).join(' ').includes('bravo.json'))
    await snap('summary')
    await tap(275, 197)
    await shown(t('Default value', '默认值'))
    await shown('Orientation')
    await shown('Left')
    await shown('Left, Right')
    assert.ok(!(await words()).includes('Right'))
    assert.ok(!(await words()).includes('table.csv'))
    assert.ok(!(await words()).join(' ').includes('sensitive'))
    await snap('parameters')
    await tap(445, 197)
    await shown(t('Empty', '空置'))
    await snap('hardware')
    await tap(584, 197)
    await shown('Later item')
    await shown(t('Quantity', '数量'))
    await snap('labware')
    await tap(750, 197)
    await shown('Example color')
    await snap('liquids')
    await tap(875, 197)
    for (const axis of ['A','B','C','D','1','2','3','4']) await shown(axis)
    assert.ok(!(await words()).includes('First item'))
    assert.ok(!(await words()).includes('Later item'))
    await tap(415,308)
    await shown(t('Start setup', '开始准备'))
    await snap('deck')
    await tap(895, 82)
    await tap(934, 82)
    assert.equal(await read(() => panel.state.starts.length), 0)
    await shown(t('Needs attention', '需调整'))
    assert.ok(!(await words()).includes(t('Simulate setup', '临时模拟配置')))
    await snap('mismatch')
    await tap(270, 265)
    await shown(t('Values are view only', '本次参数值仅供查看'))
    await shown('table.csv')
    await shown('Right')
    await shown(t('Off', '关'))
    await shown('0 pcs')
    assert.ok(!(await words()).join(' ').includes('sensitive'))
    await snap('values')
    await read(() => panel.lcd.scroll(300))
    await shown(t('No data', '无数据'))
    assert.ok(!(await words()).includes('10'))
    await tap(52, 82)
    await tap(270, 335)
    await shown(t('Instruments', '工具'))
    await shown(t('Empty', '空置'))
    await tap(52, 82)
    await tap(270, 435)
    await shown(t('Deck hardware', '甲板硬件'))
    await shown('A4')
    await shown(t('Map view','地图视图'))
    assert.ok((await words()).some(s=>s.includes('A3 · ')))
    await snap('fixtures-list')
    await tap(888,528)
    await shown(t('List view','列表视图'))
    await shown(t('Staging','扩展板'))
    await snap('fixtures-map')
    await tap(52, 82)
    await tap(270, 530)
    await shown(t('List view','列表视图'))
    await snap('placements')
    const mapKey=await key()
    await tap(390,228)
    await shown('First item')
    await shown('Support')
    await snap('stack')
    await tap(165,243)
    assert.ok(!(await words()).includes(t('Tap labware to view liquid details','点按耗材查看液体详情')))
    await tap(170,159)
    await tap(730,306)
    await shown('Example color')
    await shown('A1')
    await snap('well-colors')
    const selected = await key()
    await tap(810,401)
    assert.notEqual(await key(),selected)
    await shown('Demo')
    await snap('well-colors-alt')
    await tap(940,86)
    await tap(52,62)
    assert.equal(await key(),mapKey)
    await tap(888,528)
    await shown(t('Map view','地图视图'))
    await shown('First item')
    await snap('placements-list')
    await read(k=>panel.lcd.tap(390,228,false,k),mapKey)
    await shown(t('Map view','地图视图'))
    await read(()=>panel.lcd.scroll(1000))
    await shown(t('Off deck','甲板外'))
    await tap(362,415)
    await shown('Display 6')
    await tap(52,62)
    await shown(t('Off deck','甲板外'))
    await tap(835,62)
    await shown(t('Placements confirmed','已确认摆放'))
    await tap(270,530)
    await shown(t('List view','列表视图'))
    await shown(t('Placements confirmed','已确认摆放'))
    await tap(52, 82)
    await shown(t('Protocol setup', '运行准备'))
    await read(() => {panel.state.strategy='simulate';panel.lcd.refreshProtocol()})
    await snap('setup')
    await tap(934, 82)
    assert.deepEqual(await read(() => panel.state.starts), [{ id: 'b', strategy: 'simulate' }])
    await shown(t('Action 1', '动作 1'))
    await snap('running')
    const running = await key()
    await read(() => { panel.state.run.step = 91; panel.lcd.refreshProtocol() })
    assert.equal(await key(), running)
    await tap(624, 276)
    await shown(t('Paused', '已暂停'))
    await read(k => panel.lcd.tap(624, 276, false, k), running)
    await shown(t('Paused', '已暂停'))
    await read(() => { panel.state.reads = 0; panel.lcd.swipe(-112) })
    await shown(t('Action 92', '动作 92'))
    assert.ok(await read(() => panel.state.reads < 15))
    await snap('sequence')
    await read(() => panel.lcd.scroll(800))
    await shown(t('Action 101', '动作 101'))
    await tap(560, 536)
    await shown(t('No images', '暂无图像'))
    await tap(464, 536)
    await read(() => panel.lcd.setShowroom(true))
    await shown(t('Paused', '已暂停'))
    await tap(624,276)
    await shown(t('Running','运行中'))
    await tap(624,276)
    await read(() => panel.lcd.setShowroom(false))
    await shown(t('Paused', '已暂停'))
    await read(() => { panel.state.run.status = 'waiting'; panel.lcd.refreshProtocol() })
    await shown(t('Waiting for user', '等待用户操作'))
    await tap(624, 276)
    await shown(t('Running', '运行中'))
    await tap(400, 276)
    await shown(t('Cancel run?', '取消运行？'))
    await snap('cancel')
    await tap(340, 482)
    await shown(t('Paused', '已暂停'))
    await tap(400, 276)
    await tap(680, 482)
    await shown(t('Run canceled', '运行已取消'))
    await tap(420, 300)
    await snap('canceled')
    await tap(660, 450)
    await shown(t('Protocol setup', '运行准备'))
    await tap(934, 82)
    await read(() => { panel.state.run.status = 'completed'; panel.lcd.refreshProtocol() })
    await shown(t('Run completed', '运行完成'))
    await tap(420, 300)
    await shown(t('Run again', '再次运行'))
    await read(() => { panel.state.run.status = 'paused'; panel.lcd.refreshProtocol() })
    await shown(t('Paused', '已暂停'))
    await read(() => Object.assign(panel.state.run, { status: 'failed', issue: 'Example reason' }))
    await shown(t('Run failed', '运行失败'))
    await tap(420, 300)
    await shown('Example reason')
    await snap('failed')
    await tap(808, 450)
    await shown(t('Error details', '错误详情'))
    await tap(514, 482)
    await tap(240, 450)
    await shown(t('Recent protocols', '最近使用的协议'))
    assert.deepEqual(await read(() => [panel.state.cancels, panel.state.exits]), [1, 1])
    await tap(360, 56)
    await tap(360, 250)
    await tap(895, 82)
    await read(() => { panel.state.reject = true;panel.state.strategy='verify';panel.lcd.refreshProtocol() })
    await tap(934, 82)
    await shown(t('Action unavailable', '操作不可用'))
    assert.deepEqual(await read(() => panel.state.starts.at(-1)), { id: 'a', strategy: 'verify' })
    assert.deepEqual(errors, [])
    await read(()=>panel.lcd.dispose())
    await page.close()
  }
  console.log('PASS bilingual onboard playback, v1 cache, parameter defaults and read-only values, setup, controls and outcomes')
} finally {
  await browser?.close()
  await server.close()
}
