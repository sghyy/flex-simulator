import { createRobotSettings } from './robotSettings.ts'
import { createPanelPreferences } from './panelPreferences.ts'
import { createTipRemoval } from './tipRemoval.ts'
import { createDeckEditor } from './deckEditor'
import { createInstrumentFlow, type InstrumentFlow } from './instrumentFlow'
import { paintInstrumentWizard } from './instrumentWizard'
import type { InstrumentControls, InstrumentMount } from '../runtime/instruments'
import { loadDisplayFonts } from './displayFonts'
import { emptyArt, icon, type Glyph } from './art'
import type { DeckControls } from './deck'
import { instrumentLabel, messages, type DisplayLanguage, type Message } from './messages'
import { modulePage, type ModuleControls } from './moduleControls'
import { painter } from './protocolPaint'
import { createProtocolPage } from './protocolPage'
import type { ProtocolControls } from '../runtime/protocolView'

const W = 1024
const H = 600
const HEADER = 124
const NAME = 'Opentrons Flex'


// Device colors and logical dimensions follow the reference version in baseline.json.
const INK = '#16212d'
const MUTED = '#4a4c4e'
const GREY = '#737578'
const PANEL = '#cbcccc'
const GREEN = '#8afbab'
const PURPLE = '#9e39a8'
const BLUE = '#006cfa'
const LIGHT_BLUE = '#bfdcfd'
const WHITE = '#ffffff'

const tabs = [NAME, 'Protocols', 'Instruments', 'Settings'] as const
type Tab = (typeof tabs)[number]
type Mount = 'Left' | 'Right' | 'Extension'
const mountIds: Record<Mount, InstrumentMount> = { Left: 'left', Right: 'right', Extension: 'extension' }
type View = Tab | 'Deck' | 'Modules' | Mount
function isMount(view: View): view is Mount {
  return view === 'Left' || view === 'Right' || view === 'Extension'
}
type Overlay = 'More' | 'restart' | 'shutdown'
type Hit = { x: number; y: number; w: number; h: number; run: () => void; hold?: () => void }
type DisplayControls = {
  lights: () => boolean
  doorClosed: () => boolean
  busy: () => boolean
  toggle: () => Promise<void>
  home: () => Promise<void>
  leds: (on: boolean) => void
  capture: () => Promise<ImageBitmap>
}
const menu: { icon: Glyph; label: Message; dialog?: Overlay }[] = [
  { icon: 'home', label: 'home' },
  { icon: 'restart', label: 'restart', dialog: 'restart' },
  { icon: 'power', label: 'shutdown', dialog: 'shutdown' },
  { icon: 'deck', label: 'deck' },
  { icon: 'lamp', label: 'lightsOff' },
]

/** Paint once per visible state change. The scene owns UV mapping and texture uploads. */
export function createScreen(onChange: () => void) {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) throw new Error('Canvas 2D is unavailable')
  const ctx = context
  const hits: Hit[] = []
  // A temporary readout. The underlying device page and navigation stay intact.
  type ReplayCard = { title: string; step: string; action: string; percent: number; stopped: boolean }
  let replay: ReplayCard | undefined
  let showroom = false
  let view: View = NAME
  let overlay: Overlay | null = null
  let controls: DeckControls | undefined
  let device: DisplayControls | undefined
  const preferences = createPanelPreferences()
  const capture = async () => {
    if (!device) throw new Error('Camera unavailable')
    return device.capture()
  }
  const tipRemoval = createTipRemoval()
  let power: 'sleep' | 'off' | 'restarting' | undefined
  let sleepTimer: number | undefined
  let command: 'home' | 'toggle' | undefined
  let feedback: 'door' | 'busy' | 'error' | undefined
  let language: DisplayLanguage = 'en-US'
  let copy = messages[language]
  let selectLanguage = setLanguage
  let instruments: Record<Mount, string | null> = { Left: null, Right: null, Extension: null }
  let wizard: InstrumentFlow | undefined
  let previousInstrument: string | null = null
  let instrumentControls: InstrumentControls | undefined
  let instrumentMenu = false
  let modules: ModuleControls | undefined
  let protocol: ProtocolControls | undefined
  const protocolPage = createProtocolPage(ctx, refresh, () => {
    show(NAME)
    refresh()
  }, {
    pipettes: () => [instruments.Left, instruments.Right],
    instruments: () => show('Instruments'),
    camera: () => ({enabled:preferences.data.camera, recovery:preferences.data.recoveryImage, stream:preferences.data.live}),
    capture,
  })
  const settings = createRobotSettings(ctx, preferences, {
    assembly:()=>controls?.assembly(), history:()=>protocol?.read().history ?? [],
  },refresh,capture,lang=>selectLanguage(lang),on=>device?.leds(on))
  let moduleIndex = 0
  let fromDeck: Tab = NAME
  const editor = createDeckEditor(ctx)
  let lastDeckTap = { x: 0, y: 0, time: -Infinity }
  let installing = false
  void loadDisplayFonts().then(() => {
    refresh()
  })

  function setLanguage(next: DisplayLanguage) {
    if (language === next || !Object.hasOwn(messages, next)) return
    language = next
    copy = messages[language]
    refresh()
  }

  function label(
    value: string,
    x: number,
    y: number,
    size = 28,
    color = INK,
    weight = 600,
    align: CanvasTextAlign = 'left',
    maxWidth = W,
  ) {
    ctx.font =
      weight +
      ' ' +
      size +
      'px "Segoe UI", Arial, "Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", sans-serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = align
    ctx.fillStyle = color
    let text = value
    if (ctx.measureText(value).width > maxWidth) {
      while (text && ctx.measureText(text + '…').width > maxWidth) text = text.slice(0, -1)
      text += '…'
    }
    ctx.fillText(text, x, y)
  }

  function box(x: number, y: number, w: number, h: number, fill: string, radius = 12, run?: () => void) {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, radius)
    ctx.fill()
    if (run) hits.push({ x, y, w, h, run })
  }

  function show(target: View) {
    instrumentMenu = false
    protocolPage.close()
    if (target !== 'Settings' || view !== 'Settings') settings.close()
    tipRemoval.close()
    feedback = undefined
    view = target
    overlay = null
  }

  function navigation(selected: View = view) {
    let x = 40
    for (const tab of tabs) {
      // Use the English tab widths for both locales, retaining the same touch targets.
      ctx.font = '600 32px "Segoe UI", Arial, sans-serif'
      const width = ctx.measureText(tab).width
      label(
        tab === NAME ? preferences.data.name : copy[tab],
        x + width / 2,
        56,
        32,
        selected === tab ? INK : GREY,
        600,
        'center',
        width + 8,
      )
      if (selected === tab) box(x + width / 2 - 20, 85, 40, 5, PURPLE, 2)
      hits.push({ x: x - 14, y: 12, w: width + 28, h: 98, run: () => show(tab) })
      x += width + 32
    }
    hits.push({
      x: 905,
      y: 0,
      w: 119,
      h: HEADER,
      run: () => {
        overlay = 'More'
      },
    })
    for (const y of [44, 62, 80]) box(954, y - 5, 10, 10, MUTED, 5)
  }

  function subHeader(title: string, destination: Tab) {
    icon(ctx, 'back', 64, 62, 48, INK)
    label(title, 104, 62, 38, INK, 700, 'left', 875)
    hits.push({
      x: 0,
      y: 0,
      w: 104,
      h: HEADER,
      run: () => {
        view = destination
      },
    })
  }

  function emptyPage(protocols: boolean) {
    box(40, HEADER, 944, 436, PANEL)
    emptyArt(ctx, 370, 210)
    label(protocols ? copy.emptyProtocols : copy.recent, 512, 413, 32, INK, 700, 'center')
    const caption = protocols ? copy.protocolsHint : copy.recentHint
    label(caption, 512, 460, 28, MUTED, 400, 'center')
  }

  function dashboard() {
    // ODD shows the latest run of each distinct protocol, not all executions.
    const data = protocol?.read()
    const recent = data?.history[0]
    if (!data || !recent) return emptyPage(false)
    const zh = language === 'zh-CN'
    const ui = painter(ctx, zh, 0)
    const missing = data.rows.some((row) => !row.match && row.kind !== 'labware')
    const unavailable = !data.supported
    const color = unavailable ? '#b41a27' : missing ? '#825512' : '#03683e'
    const status = unavailable ? (zh ? '无法运行' : 'Unavailable')
      : missing ? (zh ? '缺少硬件' : 'Missing hardware')
      : (zh ? '运行工作准备完成' : 'Ready to run')
    ui.label(zh ? '再次运行' : 'Run again', 40, 138, 22, MUTED)
    box(40, 168, 413, 392, unavailable ? '#f8c8c9' : missing ? '#ffe1a4' : GREEN, 16, () => {
      if (protocol?.read().history[0]?.runId !== recent.runId) return
      show('Protocols')
      protocolPage.openRecord(recent)
    })
    ui.mark(79, 214, !missing && !unavailable, 30, color)
    ui.label(status, 106, 214, 23, color, 600, 323)
    ui.lines(data.title, 365, 32, 700, 5).forEach((line, i) =>
      ui.label(line, 64, 278 + i * 42, 32, INK, 700, 365),
    )
    const ending = zh
      ? {completed: '已完成', stopped: '已取消', failed: '失败'}
      : {completed: 'Completed', stopped: 'Canceled', failed: 'Failed'}
    const minutes = Math.max(0, Math.round((Date.now() - recent.endedAt) / 60000))
    const unit = minutes >= 1440 ? 'day' : minutes >= 60 ? 'hour' : 'minute'
    const elapsed = minutes < 1 ? (zh ? '不到 1 分钟前' : 'less than a minute ago') :
      new Intl.RelativeTimeFormat(language).format(-Math.floor(minutes / (unit === 'day' ? 1440 : unit === 'hour' ? 60 : 1)), unit)
    ui.label(ending[recent.result] + ' ' + elapsed, 64, 522, 22, MUTED, 400, 365)
  }

  function hasCombinedMount() {
    return /96[- ]channel/i.test(instruments.Left ?? '')
  }

  function mounts() {
    const both = hasCombinedMount()
    const slots: Mount[] = both ? ['Left', 'Extension'] : ['Left', 'Right', 'Extension']
    const nameX = both && language === 'zh-CN' ? 376 : 338
    slots.forEach((slot, index) => {
      const name = instruments[slot]
      const y = HEADER + 104 * index
      const open = name
        ? () => show(slot)
        : wizard
          ? () => {
              // The title of a combined detach/attach procedure remains stable
              // even after the original instrument disappears from the dashboard.
              previousInstrument = slot === 'Left' ? instruments.Right : instruments.Left
              wizard?.begin(mountIds[slot], 'attach')
            }
          : undefined
      box(40, y, 944, 96, name ? GREEN : PANEL, 12, open)
      const title = both && slot === 'Left' ? copy.both : copy[slot]
      label(title, 64, y + 48, both ? 25 : 28)
      label(instrumentLabel(name, language), nameX, y + 48, 28, MUTED, 400, 'left', 902 - nameX)
      icon(ctx, 'next', 936, y + 48, 42, open ? INK : GREY)
    })
    if (showroom || !modules || !modulePage(modules, 0, language === 'zh-CN')) return
    box(40, 464, 944, 96, PANEL, 12, () => {
      moduleIndex = 0
      show('Modules')
    })
    icon(ctx, 'deck', 83, 512, 38, MUTED)
    label(moduleTitle(), 124, 512, 28)
    icon(ctx, 'next', 936, 512, 42, INK)
  }

  function moduleTitle() {
    return language === 'zh-CN' ? '模块控制 · 模拟' : 'Module controls · Simulation'
  }

  function moduleDetail() {
    const zh = language === 'zh-CN'
    const panel = modules && modulePage(modules, moduleIndex, zh)
    if (!panel) {
      show('Instruments')
      navigation()
      mounts()
      return
    }
    moduleIndex = panel.page
    subHeader(moduleTitle(), 'Instruments')
    panel.rows.forEach(({ name, slot, state, action, run }, index) => {
      const y = HEADER + 112 * index
      box(40, y, 944, 100, PANEL)
      label(slot, 72, y + 50, 31)
      label(name, 154, y + 33, 28, INK, 600, 'left', 520)
      label(state, 154, y + 70, 25, MUTED, 400)
      box(710, y + 12, 258, 76, run ? BLUE : GREY, 38, run)
      label(action, 839, y + 50, 26, WHITE, 600, 'center', 236)
    })
    if (panel.pages === 1) return
    label(`${panel.page + 1} / ${panel.pages}`, 512, 522, 28, MUTED, 600, 'center')
    for (const step of [-1, 1]) {
      const next = panel.page + step
      const active = next >= 0 && next < panel.pages
      const x = step < 0 ? 40 : 728
      const title = step < 0 ? (zh ? '上一页' : 'Previous') : (zh ? '下一页' : 'Next')
      box(x, 484, 256, 76, active ? LIGHT_BLUE : PANEL, 38, active ? () => { moduleIndex = next } : undefined)
      label(title, x + 128, 522, 26, active ? INK : GREY, 600, 'center')
    }
  }

  function instrumentDetail(slot: Mount) {
    const mount = mountIds[slot]
    const id = instrumentControls?.assembly()[mount]?.id
    const zh = language === 'zh-CN'
    subHeader(instrumentLabel(instruments[slot], language), 'Instruments')
    if (slot !== 'Extension') {
      for (const x of [940, 956, 972]) box(x - 5, 57, 10, 10, MUTED, 5)
      hits.push({
        x: 905,
        y: 0,
        w: 119,
        h: HEADER,
        run: () => {
          instrumentMenu = true
        },
      })
    }
    const rows = [
      [zh ? '上次校准' : 'Last calibrated', zh ? '无校准数据' : 'No calibration data'],
      [zh ? '序列号' : 'Serial number', id ? 'SIM-' + id.slice(0, 8).toUpperCase() : '—'],
    ]
    rows.forEach(([name, value], i) => {
      const y = HEADER + i * 76
      box(40, y, 944, 68, PANEL, 12)
      label(name, 64, y + 34, 28)
      label(value, 960, y + 34, 28, MUTED, 400, 'right', 580)
    })
    box(40, 484, 468, 76, LIGHT_BLUE, 38, wizard ? () => wizard?.begin(mount, 'detach') : undefined)
    label(zh ? '卸载' : 'Detach', 274, 522, 28, wizard ? INK : GREY, 600, 'center')
    box(
      516,
      484,
      468,
      76,
      wizard ? BLUE : GREY,
      38,
      wizard ? () => wizard?.begin(mount, 'calibrate') : undefined,
    )
    label(zh ? '校准' : 'Calibrate', 750, 522, 28, WHITE, 600, 'center')
    if (instrumentMenu) {
      hits.length = 0
      box(0, 0, W, H, 'rgba(11,19,34,.45)', 0, () => {
        instrumentMenu = false
      })
      box(536, 40, 448, 112, WHITE, 16)
      label(zh ? '退吸头' : 'Drop tips', 584, 96, 28)
      hits.unshift({x:536,y:40,w:448,h:112,run:()=>{
        instrumentMenu=false
        tipRemoval.start()
      }})
    }
  }

  function resetSleep() {
    window.clearTimeout(sleepTimer)
    if (showroom || power || !preferences.data.sleep) return
    sleepTimer=window.setTimeout(()=>{
      if (wizard?.current || installing || device?.busy() || command) return resetSleep()
      power='sleep'
      refresh()
    },preferences.data.sleep*60_000)
  }

  function restart() {
    power='restarting'
    device?.leds(false)
    show(NAME)
    window.setTimeout(()=>{
      power=undefined
      device?.leds(preferences.data.leds)
      resetSleep()
      refresh()
    },1100)
  }

  async function submit(action:'home'|'toggle') {
    if (!device || command || device.busy()) {feedback='busy';return}
    if (action==='home' && !device.doorClosed()) {feedback='door';return}
    command=action
    try {
      await device[action]()
      overlay=null
    } catch {
      feedback='error'
    } finally {
      command=undefined
      refresh()
    }
  }

  function popup(active: Overlay) {
    // Discard underlying targets entirely, including controls behind disabled rows.
    hits.length = 0
    box(0, 0, W, H, 'rgba(11,19,34,.45)', 0)
    if (active === 'More') {
      box(515, 38, 469, 524, WHITE, 16)
      menu.forEach((item, i) => {
        const y = 50 + i * 100
        const { dialog } = item
        const opensDeck = item.label === 'deck' && controls
        const color = command ? GREY : INK
        const zh = language === 'zh-CN'
        const text = item.label==='lightsOff' && device && !device.lights()
          ? (zh?'打开灯光':'Lights on') : item.label==='home' && command==='home'
            ? (zh?'正在归位…':'Homing…') : copy[item.label]
        icon(ctx, item.icon, 570, y + 50, 40, color)
        label(text, 614, y + 50, 28, color,600,'left',358)
        if (command) return
        if (i !== 0) box(540, y, 419, 1, '#dedede', 0)
        if (item.label==='home'||item.label==='lightsOff')
          hits.push({x:515,y,w:469,h:100,run:()=>void submit(item.label==='home'?'home':'toggle')})
        else if (opensDeck)
          hits.push({
            x: 515,
            y,
            w: 469,
            h: 100,
            run: () => {
              fromDeck = view as Tab
              editor.close()
              show('Deck')
            },
          })
        else if (dialog)
          hits.push({
            x: 515,
            y,
            w: 469,
            h: 100,
            run: () => {
              overlay = dialog
            },
          })
      })
      hits.push({
        x: 0,
        y: 0,
        w: 515,
        h: H,
        run: () => {
          overlay = null
        },
      })
      hits.push({
        x: 515,
        y: 0,
        w: W - 515,
        h: 38,
        run: () => {
          overlay = null
        },
      })
      hits.push({
        x: 515,
        y: 562,
        w: W - 515,
        h: H - 562,
        run: () => {
          overlay = null
        },
      })
      hits.push({
        x: 984,
        y: 38,
        w: W - 984,
        h: 524,
        run: () => {
          overlay = null
        },
      })
      return
    }
    const p=painter(ctx,language==='zh-CN',0)
    const close=()=>{overlay=null}
    p.dim(close,152,124,720,352)
    p.label(active === 'restart' ? copy.confirmRestart : copy.confirmShutdown,188,182,34,INK,700,644)
    p.box(152,230,720,1,PANEL,0)
    p.multi(p.t('This only affects the simulated display. The current configuration will be kept.',
      '此操作仅影响模拟器机载屏幕，当前硬件配置将保留。'),188,288,644,24,MUTED)
    p.button(copy.cancel,188,370,316,68,close,LIGHT_BLUE,INK,26)
    p.button(copy[active],520,370,316,68,()=>{
      close()
      if (active==='restart') restart()
      else { power='off'; device?.leds(false); show(NAME) }
    },BLUE,WHITE,26)
    hits.push(...p.hits)
  }

  function paintContent() {
    hits.length = 0
    ctx.fillStyle = WHITE
    ctx.fillRect(0, 0, W, H)
    if (showroom) {
      // A live summary uses the real display texture without navigating the operator's page.
      navigation('Instruments')
      mounts()
      hits.length = 0
      return
    }
    if (wizard?.current) {
      hits.push(
        ...paintInstrumentWizard(ctx, wizard, language, instrumentLabel(previousInstrument, language)),
      )
    } else if (view === 'Deck' && controls) {
      hits.push(...editor.paint(controls, language, () => show(fromDeck), installing))
    } else if (view==='Settings') {
      hits.push(...settings.paint(language,()=>navigation()))
    } else if (view === 'Modules') {
      moduleDetail()
    } else if (tipRemoval.current && isMount(view)) {
      hits.push(...tipRemoval.paint(ctx,language==='zh-CN',controls?.assembly()))
    } else if (isMount(view)) {
      instrumentDetail(view)
    } else if (view === 'Protocols') {
      hits.push(...protocolPage.paint(protocol, language === 'zh-CN', (locked = false) => {
        navigation()
        if (!protocol) emptyPage(true)
        if (locked) hits.length = 0
      }))
    } else {
      navigation()
      if (view === 'Instruments') mounts()
      else if (view === NAME) dashboard()
    }
    if (overlay) popup(overlay)
  }

  function paint() {
    if (power && !showroom) {
      hits.length=0
      const p=painter(ctx,language==='zh-CN',0)
      p.box(0,0,W,H,'#0a0d10',0)
      if (power==='off') {
        p.glyph('power',512,264,72,WHITE)
        p.label(p.t('Tap to turn on','点按开机'),512,356,28,WHITE,600,700,'center')
      } else if (power==='restarting') p.label('Opentrons',512,300,60,WHITE,700,820,'center')
      return
    }
    if (replay) {
      hits.length = 0
      const zh = language === 'zh-CN'
      const accent = replay.stopped ? '#ffcc95' : '#a6f9d5'
      box(0, 0, W, H, '#16212d', 0)
      label(zh ? '分析回放' : 'Analysis replay', 52, 78, 36, accent, 650)
      label(replay.step, W - 52, 78, 36, WHITE, 600, 'right')
      label(replay.title.slice(0, 90), 52, 205, 48, WHITE, 600, 'left', W - 104)
      label(replay.action.slice(0, 90), 52, 302, 34, '#dae4ec', 500, 'left', W - 104)
      box(52, 424, W - 104, 22, '#405363')
      if (replay.percent) box(52, 424, (W - 104) * replay.percent / 100, 22, accent)
      label(replay.stopped ? (zh ? '已停止' : 'Stopped') : replay.percent+'%', 52, 516, 36, accent)
      return
    }
    paintContent()
    if (showroom) return
    if (feedback) {
      hits.length=0
      const p=painter(ctx,language==='zh-CN',0)
      const title=feedback==='door'?p.t('Close the door to home','请关闭前门后再归位'):
        feedback==='busy'?p.t('Robot is busy','设备忙'):p.t('Action unavailable','操作不可用')
      p.dialog(title,p.t('Check the robot and try again.','请检查设备状态后重试。'),()=>{feedback=undefined})
      hits.push(...p.hits)
    }
    if (preferences.data.display < 6) box(0,0,W,H,'rgba(0,0,0,' + (6-preferences.data.display)*0.105 + ')',0)
  }

  function refresh() {
    paint()
    onChange()
  }

  function refreshProtocol() {
    if (!showroom && (view === 'Protocols' || view === NAME || (view === 'Settings' && settings.filesOpen))) refresh()
  }

  // A gesture can span several refreshes, especially while a hand reaches
  // toward the screen. Ignore timer ticks but invalidate changed destinations.
  function pressKey() {
    const page = [showroom, view, overlay, language, wizard?.step, instrumentMenu, moduleIndex,
      view==='Settings'?settings.key():null,tipRemoval.current, power,command,feedback]
    if (protocol && (view === 'Protocols' || view === NAME)) {
      const data = protocol.read()
      return JSON.stringify([...page, protocolPage.key, data.id, data.runId, data.phase, data.busy,
        data.ready, data.strategy, data.history[0]?.runId])
    }
    if (view === 'Protocols') return JSON.stringify([...page, protocolPage.key])
    return JSON.stringify(page)
  }
  function hitAt(x: number, y: number) {
    return hits.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)
  }

  paint()
  resetSleep()
  return {
    canvas,
    showReplay(card?: ReplayCard) {
      if (replay?.percent === card?.percent && replay?.step === card?.step && replay?.stopped === card?.stopped) return
      replay = card
      refresh()
    },
    bindDisplay(controls:DisplayControls) {
      device=controls
      device.leds(preferences.data.leds)
    },
    setShowroom(active: boolean) {
      if (showroom === active) return
      showroom = active
      resetSleep()
      tipRemoval.close()
      feedback=undefined
      if (view==='Settings') settings.close()
      if (showroom) device?.leds(preferences.data.leds)
      else if (power==='off') device?.leds(false)
      instrumentMenu = false
      editor.close()
      overlay = null
      if (isMount(view) || view === 'Modules') show('Instruments')
      refresh()
    },
    get language() {
      return language
    },
    setLanguage,
    tickProtocol() {
      protocol?.tick?.()
    },
    bindProtocol(controls?: ProtocolControls) {
      protocolPage.close()
      protocol = controls
      refreshProtocol()
    },
    refreshProtocol,
    refreshRunSetup: refreshProtocol,
    get waitingKey() {
      return !showroom && view === 'Protocols' ? protocol?.waitingKey : undefined
    },
    get protocolActive() {
      return !showroom && view === 'Protocols'
    },
    get pressKey() {
      return pressKey()
    },
    canHold(x: number, y: number) {
      const hit = hitAt(x, y)
      return !!hit && !!hit.hold
    },
    setModuleControls(actions: ModuleControls) {
      modules = actions
      if (!showroom && (view === 'Instruments' || view === 'Modules')) refresh()
    },
    refreshModules() {
      if (!showroom && (view === 'Instruments' || view === 'Modules' || overlay==='More')) refresh()
    },
    bindInstruments(actions: InstrumentControls) {
      instrumentControls = actions
      wizard = createInstrumentFlow(actions, refresh, () => show('Instruments'))
      if (view === 'Instruments' || isMount(view)) refresh()
    },
    refreshInstruments() {
      if (wizard && !wizard.checkSetup()) return
      if (wizard?.current || view === 'Instruments' || isMount(view)) refresh()
    },
    exitInstrumentWizard() {
      return wizard?.requestExit() ?? false
    },
    get instrumentStep() {
      return wizard?.step ?? null
    },
    bindDeck(actions: DeckControls) {
      controls = actions
      if (overlay === 'More' || view === 'Deck') refresh()
    },
    refreshDeck() {
      if (view === 'Deck' || (view === 'Settings' && settings.key()==='Devices')) refresh()
    },
    dismissDeckDialog() {
      if (view !== 'Deck' || !editor.close()) return false
      refresh()
      return true
    },
    setInstalling(active: boolean) {
      installing = active
      editor.close()
      if (view === 'Deck') refresh()
    },
    onLanguageChange(fn: (next: DisplayLanguage) => void) {
      selectLanguage = fn
    },
    tap(x: number, y: number, held = false, expectedKey?: string) {
      if (expectedKey !== undefined && expectedKey !== pressKey()) return
      if (showroom || x < 0 || x >= W || y < 0 || y >= H) return
      if (power) {
        if (power==='off') restart()
        else if (power==='sleep') {power=undefined;resetSleep()}
        refresh()
        return
      }
      resetSleep()
      const hit = hitAt(x, y)
      if (held) {
        if (hit && hit.hold) {
          hit.hold()
          refresh()
        }
        return
      }
      if (hit) {
        if (view === 'Deck') {
          const time = performance.now()
          // A repeated tap on a low slot or list item can land directly on
          // a newly opened confirmation. It must not submit the change.
          if (
            editor.confirming() &&
            time - lastDeckTap.time < 350 &&
            Math.hypot(x - lastDeckTap.x, y - lastDeckTap.y) < 16
          )
            return
          lastDeckTap = { x, y, time }
        }
        hit.run()
        resetSleep()
        refresh()
      }
    },
    swipe(dx: number) {
      if (showroom || power || feedback || overlay || view !== 'Protocols' || !protocol || !Number.isFinite(dx)) return
      resetSleep()
      if (protocolPage.swipe(dx)) refresh()
    },
    scroll(deltaY: number) {
      if (showroom || power || feedback || overlay || !Number.isFinite(deltaY)) return
      resetSleep()
      if (view === 'Protocols') {
        if (protocolPage.scroll(deltaY)) refresh()
        return
      }
      if (view === 'Deck') {
        if (editor.scroll(deltaY)) refresh()
        return
      }
      if (view === 'Settings' && settings.scroll(deltaY)) refresh()
      else if (tipRemoval.current && tipRemoval.scroll(deltaY)) refresh()
    },
    setInstruments(left: string | null, right: string | null, extension: string | null = null) {
      if (left === instruments.Left && right === instruments.Right && extension === instruments.Extension)
        return
      instruments = { Left: left, Right: right, Extension: extension }
      if (isMount(view) && !instruments[view] && !wizard?.current) show('Instruments')
      if (showroom || view === 'Instruments' || isMount(view)) refresh()
    },
  }
}
