import { destinations, project, type Stock } from '../bench/stock'
import type { Tray, BenchControls } from './benchTypes'
import { benchPanel, trayHeight } from './benchPanel'
import { showroomCards } from './showroomCards'
import { locale, t } from '../i18n'
import type { Preferences } from '../settings'
import { walkPadLayer } from './walkPadLayer'
import { interactionCueLayer, type CueView } from './interactionCueLayer'
import { createRunSetupPage } from '../flex/display/runSetupPage'
import { makeSettingsPanel } from './settingsPanel'
import {
  groupTitle,
  partCaption,
  partName,
  presetTitle,
  sceneMessage,
  shortName,
  slotTitle,
} from './sceneText'
import type { Environment } from '../world/studio'
import * as T from 'three'
import { views, benchCamera, frontCamera } from '../world/camera'
import { drawInstrumentOverlay, type InstrumentOverlay } from './instrumentOverlay'
import type { InstallOverlay } from './installOverlay'
import { drawInstallOverlay } from './installOverlay'
import type { Change } from '../flex/runtime/assembly'
import {
  options,
  wares,
  tools,
  deck,
  displaced,
  base,
  category,
  destination,
  reservedBy,
  type Preset,
  type Assembly,
  type Part,
} from '../flex/runtime/assembly'

import { playbackEntry, playbackOverlay, type SeekRegion } from './playbackPanel.ts'
import type { FilePlayback } from '../flex/playback/player.ts'

type Button = { x: number; y: number; w: number; h: number; title: string; act: () => void }

export type Menu = {
  playback?: FilePlayback
  installation?: InstallOverlay | InstrumentOverlay
  settingsPage: 'general' | 'compare' | 'workbench' | 'camera' | 'graphics' | 'replay' | 'about' | null
  captured: boolean
  cursor?: { x: number; y: number }
  wizard: boolean
  environment: Environment
  group?: string
  page: number
  canUndo: boolean
  canRedo: boolean
  switching: boolean
  index: number
  state: Assembly
  stock: Stock
  tray: Tray | null
  selected: string | null
  moving: boolean
  pending: Part | null | undefined
  message: string
  hidden: boolean
  zones: boolean
  busy: boolean
  open: boolean
}
export type Command = BenchControls & {
  readonly deviceBusy: boolean
  readonly protocolActive: boolean
  readonly comparison: import('../flex/display/runSetupPage').RunSetupControls
  canUndoSetup(): boolean
  undoSetup(): Promise<boolean>
  setRunTarget: (target: import('../flex/runtime/runSetup').RunRequirements) => void
  commitInstallation: (command: Change) => Promise<boolean>
  announce: (message: string) => void
  capture: () => void
  immersive: () => void
  settings: (page?: 'general' | 'graphics' | 'workbench' | 'camera') => void
  environment: (id: Environment, focusScreen?: boolean) => void
  camera: (i: number) => void
  zones: () => void
  config: (slot: string | null) => void
  preset: (s: Preset) => void
  history: (op: 'undo' | 'redo') => void
  file: (op: 'save' | 'load' | 'import' | 'export') => void
  browse: (group: string, page: number) => void
  stage: (p: Part | null) => void
  move: () => void
  accept: () => void
  cancel: () => void
  hide: () => void
  inspect: () => void
  door: () => void
}
const drawings = [
  'M3 7L12 2L21 7L21 17L12 22L3 17ZM3 7L12 12L21 7M12 12V22',
  'M4 21V3H20V21H4M4 7H20M8 7V15H11V7M14 7V15H17V7M9.5 15V18M15.5 15V18',
  'M3 4H21V20H3ZM3 12H21M9 4V20M15 4V20',
  'M3 4H21V18H3ZM8 21H16M12 18V21M7 8H13M7 11H17',
  'M3 7H6M10 7H21M3 17H14M18 17H21M6 7A2 2 0 1 0 10 7A2 2 0 1 0 6 7M14 17A2 2 0 1 0 18 17A2 2 0 1 0 14 17',
  'M5 5L19 19M19 5L5 19',
  'M5 9L12 16L19 9',
  'M5 15L12 8L19 15',
  'M19.61 9.53L21.82 10.09L21.82 13.91L19.61 14.47L19.13 15.63L20.29 17.59L17.59 20.29L15.63 19.13L14.47 19.61L13.91 21.82L10.09 21.82L9.53 19.61L8.37 19.13L6.41 20.29L3.71 17.59L4.87 15.63L4.39 14.47L2.18 13.91L2.18 10.09L4.39 9.53L4.87 8.37L3.71 6.41L6.41 3.71L8.37 4.87L9.53 4.39L10.09 2.18L13.91 2.18L14.47 4.39L15.63 4.87L17.59 3.71L20.29 6.41L19.13 8.37ZM15.5 12A3.5 3.5 0 1 0 8.5 12A3.5 3.5 0 1 0 15.5 12Z',
  'M3 21H21M5 21V3H19V21M14 12H16M5 4L12 6V21',
  'M19 12H4M10 6L4 12L10 18',
  'M2 12Q12 -2 22 12Q12 26 2 12ZM15.5 12A3.5 3.5 0 1 0 8.5 12A3.5 3.5 0 1 0 15.5 12Z',
].map((d) => new Path2D(d))
const ink = '#182e38',
  gray = '#536873',
  muted = '#788b92',
  accent = '#007973',
  light = '#d9efed'

// Painted only on interaction. Controls are a second pass in the same WebGL canvas.
export function makeHud(
  renderer: T.WebGLRenderer,
  actions: Command,
  draw: () => void,
  prefs: Preferences,
  thumbnail: (part: string) => Promise<HTMLCanvasElement>,
  projectSlot: (slot: string) => T.Vector3,
  viewer: CueView,
) {
  const layer = new T.Scene()
  const ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2)
  const surface = document.createElement('canvas')
  const ctx = surface.getContext('2d')!
  const map = new T.CanvasTexture(surface)
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  const paint = new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), paint)
  quad.position.z = -1
  layer.add(quad)
  // A small independent sprite moves at input speed without re-uploading
  // the full settings texture for each relative mouse event.
  const point = document.createElement('canvas')
  point.width = point.height = 64
  const pencil = point.getContext('2d')!
  pencil.beginPath()
  pencil.arc(32, 32, 19, 0, 2 * Math.PI)
  pencil.fillStyle = '#ffffff'
  pencil.strokeStyle = '#0c2538'
  pencil.lineWidth = 7
  pencil.fill()
  pencil.stroke()
  const pointer = new T.Sprite(
    new T.SpriteMaterial({
      map: new T.CanvasTexture(point),
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  )
  pointer.position.z = -0.5
  pointer.renderOrder = 2
  pointer.frustumCulled = false
  layer.add(pointer)
  const walking = walkPadLayer(renderer.domElement, layer, draw, () => actions.protocolActive)
  let areas: Button[] = []
  let hover = '',
    keys = '',
    covered: Button[] = []
  let scale = 1
  let scrub: SeekRegion | undefined
  let current: Menu
  const a11y = document.getElementById('actions')!
  const hint = document.getElementById('hint')!
  const cues = interactionCueLayer(layer, renderer.domElement, draw, prefs, viewer, hint, () =>
    update(current),
  )
  let openTools: (() => void) | undefined, inspect: (() => void) | undefined
  let raised = false,
    returnToScreen = false,
    toolbarBottom = 0
  let lastLocale = locale(),
    lastAnnouncement = ''
  function box(x: number, y: number, w: number, h: number, r: number, color: string, stroke?: string) {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fill()
    if (stroke) {
      ctx.strokeStyle = stroke
      ctx.lineWidth = 1
      ctx.stroke()
    }
  }
  function surfaceBox(x: number, y: number, w: number, h: number, r: number, dark = false) {
    ctx.shadowColor = 'rgba(15,39,54,.23)'
    ctx.shadowBlur = 22
    ctx.shadowOffsetY = 5
    box(x, y, w, h, r, dark ? 'rgba(13,23,36,.88)' : 'rgba(250,252,252,.97)')
    ctx.shadowColor = 'transparent'
    ctx.shadowOffsetY = 0
    box(x, y, w, h, r, 'transparent', dark ? 'rgba(209,236,255,.19)' : '#ffffff')
    covered.push({ x, y, w, h, title: '', act: () => {} })
  }
  function text(
    s: string,
    x: number,
    y: number,
    size = 13,
    color = ink,
    weight = 500,
    align: CanvasTextAlign = 'center',
    maxWidth?: number,
  ) {
    ctx.fillStyle = color
    ctx.font = weight + ' ' + size + 'px "Segoe UI","Microsoft YaHei",system-ui,sans-serif'
    ctx.textAlign = align
    ctx.textBaseline = 'middle'
    ctx.fillText(s, x, y, maxWidth)
  }
  function icon(i: number, x: number, y: number, size: number, color: string) {
    ctx.save()
    ctx.translate(x - size / 2, y - size / 2)
    ctx.scale(size / 24, size / 24)
    ctx.lineWidth = 1.8
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.strokeStyle = color
    ctx.stroke(drawings[i])
    ctx.restore()
  }
  function add(title: string, x: number, y: number, w: number, h: number, act: () => void) {
    areas.push({ x, y, w, h, title, act })
    return title === hover
  }
  function button(
    title: string,
    x: number,
    y: number,
    w: number,
    h: number,
    act: () => void,
    type = 'soft',
    caption = title,
  ) {
    const hot = add(title, x, y, w, h, act)
    const active = type === 'primary'
    box(
      x,
      y,
      w,
      h,
      8,
      active
        ? hot
          ? '#035f5c'
          : accent
        : type === 'on'
          ? hot
            ? '#c8e7e4'
            : light
          : hot
            ? '#dfe8ea'
            : '#ecf1f2',
      type === 'on' ? '#6ab1ad' : undefined,
    )
    text(
      caption,
      x + w / 2,
      y + h / 2,
      12.5,
      active ? '#ffffff' : type === 'on' ? accent : ink,
      600,
      'center',
      w - 12,
    )
  }
  let scrollPanel: (dy: number) => void = () => {}
  let nextWheel = 0
  const drawChoices = showroomCards(
    { ctx, add, box, text },
    thumbnail,
    () => {
      if (current?.selected && !current.settingsPage && !current.moving) update(current)
    },
    actions.stage,
  )
  function panel(x: number, y: number, s: Menu) {
    const slot = s.selected!,
      column = base(slot),
      part = s.state[slot]?.part
    const X = x + 16,
      W = 360
    surfaceBox(x, y, 392, 668, 20)
    text(t('快速配置', 'Quick setup'), X + 2, y + 28, 17, ink, 650, 'left')
    text('FLEX', X + (locale() === 'zh-CN' ? 82 : 109), y + 29, 11, accent, 650, 'left')
    button(
      t('定位选中位置', 'Focus on selection'),
      X + 154,
      y + 13,
      64,
      30,
      actions.inspect,
      'soft',
      t('定位', 'Focus'),
    )
    button(
      s.open ? t('合上舱门', 'Close door') : t('打开舱门', 'Open door'),
      X + 224,
      y + 13,
      92,
      30,
      actions.door,
    )
    const close = add(t('关闭配置', 'Close setup'), X + 323, y + 5, 42, 44, () => actions.config(null))
    icon(5, X + 343, y + 27, 18, close ? accent : gray)
    const preset = (id: Preset, i: number, caption: string) =>
      button(presetTitle(id), X + i * 73, y + 51, 68, 31, () => actions.preset(id), 'soft', caption)
    preset('showcase', 0, t('展示', 'Showcase'))
    preset('full', 1, t('满配', 'Full'))
    preset('optics', 2, t('读板', 'Reader'))
    preset('vacuum', 3, t('真空', 'Vacuum'))
    preset('empty', 4, t('空载', 'Clear'))
    const cell = (id: string, top: number, col: number, tool = false) => {
      const bx = X + col * 91,
        h = tool ? 42 : 31
      const owner = reservedBy(s.state, id)
      const item = s.state[owner ?? id]?.part
      const locked = !owner && !options(id, s.state).length
      const here = column === (owner ?? id)
      const target = s.moving && destination(s.state, slot, id)
      const title = slotTitle(id)
      const hot = !locked && add(t('选择', 'Select ') + title, bx, top, 87, h, () => actions.config(id))
      box(
        bx,
        top,
        87,
        h,
        7,
        here ? ink : hot ? '#dfe9eb' : target ? light : locked ? '#f2f4f4' : '#eaf0f2',
        target ? '#64bcb4' : undefined,
      )
      const color = here ? '#ffffff' : locked ? '#9caab1' : ink
      const name = owner
        ? t('联占', 'Shared')
        : target
          ? t('可用', 'Available')
          : item
            ? shortName(item)
            : locked
              ? t('未开放', 'Locked')
              : tool
                ? t('空', 'Empty')
                : '—'
      text(
        title,
        bx + (tool ? 43.5 : 9),
        top + (tool ? 12 : h / 2),
        12,
        color,
        650,
        tool ? 'center' : 'left',
      )
      text(
        name,
        bx + (tool ? 43.5 : 79),
        top + (tool ? 30 : h / 2),
        11.5,
        here ? '#a4e5df' : item || target ? accent : muted,
        550,
        tool ? 'center' : 'right',
        tool ? 82 : 52,
      )
    }
    tools.forEach((id, i) => cell(id, y + 90, i, true))
    text(t('甲板位置', 'Deck positions'), X + 2, y + 147, 12, gray, 600, 'left')
    text(t('后侧 ↑', 'Rear ↑'), X + 353, y + 147, 11.5, muted, 500, 'right')
    deck.forEach((id, i) => cell(id, y + 161 + Math.floor(i / 4) * 35, i % 4))
    box(X, y + 306, W, 1, 0, '#dce5e7')
    scrollPanel = () => {}
    if (s.moving) {
      text(slotTitle(slot) + '   /   ' + partCaption(part!), X + 1, y + 369, 14, ink, 650, 'left', W)
      text(
        t('选择高亮目标，随附的部件会一同移动。', 'Choose a highlighted spot to move all attached parts.'),
        X + 1,
        y + 413,
        13,
        gray,
        500,
        'left',
      )
      text(
        t(
          '选择可兼容的支架或模块，可将部件移到其上层。',
          'Choose a compatible support or module to stack on top.',
        ),
        X + 1,
        y + 441,
        12,
        gray,
        500,
        'left',
      )
      button(t('取消移动', 'Cancel move'), X, y + 565, W, 39, actions.cancel)
      return
    }
    // Each chip identifies one instance, with a separate target for its empty upper seat.
    const levels = [column]
    while (s.state[levels.at(-1)!] && options(levels.at(-1)! + '+', s.state).length)
      levels.push(levels.at(-1)! + '+')
    text(slotTitle(column), X + 2, y + 329, 14, ink, 650, 'left')
    const chipWidth = (290 - (levels.length - 1) * 4) / levels.length
    if (levels.length > 1)
      levels.forEach((id, i) => {
        const p = s.state[id]?.part
        button(
          t('层位 ', 'Layer ') + id,
          X + 70 + i * (chipWidth + 4),
          y + 315,
          chipWidth,
          28,
          () => actions.config(id),
          slot === id ? 'on' : 'soft',
          p ? shortName(p) : t('＋ 叠放', '+ Stack'),
        )
      })
    else
      text(
        part ? partCaption(part) : t('尚未安装', 'Nothing installed'),
        X + W - 2,
        y + 329,
        12.5,
        gray,
        550,
        'right',
        277,
      )
    const choices = options(slot, s.state)
    const groups = Array.from(new Set(choices.map(category)))
    const current = s.group && groups.includes(s.group) ? s.group : part ? category(part) : groups[0]
    const list = choices.filter((p) => category(p) === current)
    const pages = Math.max(1, Math.ceil(list.length / 6))
    const page = Math.min(
      s.group ? s.page : Math.max(0, Math.floor(list.indexOf(part ?? '') / 6)),
      pages - 1,
    )
    const chunk = groups.length > 6 ? 5 : 6
    const offset = groups.length > 6 ? Math.floor(groups.indexOf(current) / chunk) * chunk : 0
    const shown = groups.length > 1 ? groups.slice(offset, offset + chunk) : []
    const gw = (groups.length > 6 ? 317 : 364) / Math.max(1, shown.length)
    shown.forEach((group, i) => {
      const gx = X + gw * i
      const hot = add(t('分类 ', 'Category ') + groupTitle(group), gx, y + 347, gw - 3, 30, () =>
        actions.browse(group, 0),
      )
      if (hot) box(gx, y + 347, gw - 3, 29, 6, '#edf3f4')
      text(
        groupTitle(group),
        gx + (gw - 3) / 2,
        y + 361,
        12.5,
        current === group ? accent : gray,
        current === group ? 700 : 500,
        'center',
        gw - 6,
      )
      if (current === group) box(gx + 4, y + 374, gw - 11, 2, 1, accent)
    })
    if (groups.length > 6)
      button(
        t('更多分类', 'More categories'),
        X + 319,
        y + 347,
        41,
        28,
        () => actions.browse(groups[offset + chunk] ?? groups[0], 0),
        'soft',
        offset ? t('返回', 'Back') : t('更多', 'More'),
      )
    const jump = (n: number) => actions.browse(current, (page + pages + n) % pages)
    if (pages > 1)
      scrollPanel = (dy) => {
        if (dy && performance.now() > nextWheel) {
          nextWheel = performance.now() + 180
          jump(dy > 0 ? 1 : -1)
        }
      }
    const start = shown.length ? 382 : 350
    const focused = drawChoices(
      list.slice(page * 6, page * 6 + 6),
      X,
      y + start,
      524 - start,
      part,
      s.pending,
    )
    const removed = s.pending === undefined ? [] : displaced(s.state, slot, s.pending)
    const hint = removed.length
      ? t(
          '同时移除 ' + removed.map((k) => k.replaceAll('+', '·')).join('、') + ' 的部件',
          'Also removes parts at ' + removed.join(', '),
        )
      : s.pending === null
        ? t('将移除当前部件', 'The selected part will be removed')
        : s.pending
          ? partCaption(s.pending)
          : focused && focused !== part
            ? partName(focused)
            : part
              ? t('已装 · ', 'Installed · ') + partCaption(part)
              : t(
                  choices.length + ' 个兼容选项',
                  choices.length + (choices.length === 1 ? ' compatible option' : ' compatible options'),
                )
    text(
      (s.pending !== null && !removed.length && wares.get(s.pending ?? focused ?? part ?? '')?.approximate
        ? '≈ '
        : '') + hint,
      X + 1,
      y + 544,
      12.5,
      s.pending === null || removed.length ? '#ad4631' : gray,
      500,
      'left',
      pages > 1 ? 241 : W - 4,
    )
    if (pages > 1) {
      button(t('上一页', 'Previous page'), X + 246, y + 530, 32, 28, () => jump(-1), 'soft', '‹')
      text(page + 1 + ' / ' + pages, X + 303, y + 544, 12, gray, 600)
      button(t('下一页', 'Next page'), X + 328, y + 530, 32, 28, () => jump(1), 'soft', '›')
    }
    if (s.pending !== undefined) {
      button(
        t('取消变更', 'Cancel change'),
        X,
        y + 568,
        138,
        38,
        actions.cancel,
        'soft',
        t('取消', 'Cancel'),
      )
      const clears = removed.length > 0
      button(
        t('确认变更', 'Confirm change'),
        X + 144,
        y + 568,
        216,
        38,
        actions.accept,
        'primary',
        s.busy && !actions.deviceBusy
          ? t('正在准备…', 'Preparing…')
          : s.pending === null
            ? clears
              ? t('确认移除整组', 'Remove all parts')
              : t('确认移除', 'Remove')
            : part
              ? clears
                ? t('确认替换并移除关联件', 'Replace and remove attached parts')
                : t('确认更换', 'Replace')
              : t('确认安装', 'Install'),
      )
    } else if (part) {
      const canMove =
        !['extension', 'roof'].includes(slot) &&
        !part.startsWith('vacuum') &&
        part !== 'cycler' &&
        !part.toLowerCase().includes('chute') &&
        !part.startsWith('head')
      if (canMove)
        button(
          t('移动到空位', 'Move to an empty position'),
          X,
          y + 568,
          177,
          38,
          actions.move,
          'soft',
          t('移动', 'Move'),
        )
      button(t('移除部件', 'Remove part'), canMove ? X + 183 : X, y + 568, canMove ? 177 : W, 38, () =>
        actions.stage(null),
      )
    } else
      text(t('选择部件，确认后安装', 'Choose a part, then confirm to install'), X + 180, y + 588, 13, muted)
    box(X, y + 618, W, 1, 0, '#dce5e7')
    ;(
      [
        t('撤销', 'Undo'),
        t('重做', 'Redo'),
        t('保存', 'Save'),
        t('读取', 'Load'),
        t('导出', 'Export'),
        t('导入', 'Import'),
      ] as const
    ).forEach((name, i) => {
      const gx = X + i * 61
      const enabled = !s.busy && !actions.deviceBusy && (i > 1 || (i === 0 ? s.canUndo : s.canRedo))
      const hot =
        enabled &&
        add(name, gx, y + 625, 55, 34, () =>
          i < 2
            ? actions.history(i === 0 ? 'undo' : 'redo')
            : actions.file((['save', 'load', 'export', 'import'] as const)[i - 2]),
        )
      if (hot) box(gx, y + 625, 55, 34, 7, light)
      text(name, gx + 27.5, y + 642, 12.5, enabled ? accent : '#abb6bb', 600)
    })
  }
  // Keep the simulator's layout comparison out of the device's protocol list.
  // The original 1024 x 600 renderer now has its own responsive settings surface.
  const comparisons: Button[] = []
  const comparison = createRunSetupPage({
    box(x, y, w, h, fill, r, run) {
      box(x, y, w, h, r, fill)
      if (run) comparisons.push({ x, y, w, h, title: '', act: run })
    },
    label(value, x, y, size, color, weight, align = 'left', maxWidth) {
      const b = comparisons.at(-1)
      if (b && !b.title && x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) b.title = value
      text(value, x, y, size, color, weight, align, maxWidth)
    },
    clearHits: () => { comparisons.length = 0 },
  })
  function compare(width: number, height: number) {
    const x = (width - 1024) / 2
    const y = (height - 600) / 2
    box(0, 0, width, height, 0, '#10223799')
    covered.push({ x: 0, y: 0, w: width, h: height, title: '', act: () => {} })
    ctx.save()
    ctx.translate(x, y)
    box(0, 0, 1024, 600, 24, '#ffffff')
    text(t('配置比较', 'Compare hardware'), 40, 43, 33, ink, 700, 'left')
    text(
      t('比较当前硬件与已保存的配置。',
        'Compare installed hardware and saved layouts.'),
      40, 87, 22, gray, 500, 'left', 810,
    )
    comparisons.length = 0
    comparison.paint(actions.comparison, locale() === 'zh-CN')
    ctx.restore()
    // A warning/selector covers the settings title and must be dismissed first.
    for (const button of comparisons)
      add(button.title, x + button.x, y + button.y, button.w, button.h, () => {
        button.act()
        update(current)
      })
    const close = add(t('关闭配置比较', 'Close comparison'), x + 904, y + 12, 104, 88, () => {
      current.settingsPage = 'general'
      update(current)
    })
    icon(5, x + 954, y + 56, 36, close ? accent : ink)
  }
  const preferences = makeSettingsPanel(
    prefs,
    { ctx, box, text, surfaceBox, add, icon },
    actions.settings,
    () => update(current),
    () => {
      actions.settings()
      actions.camera(benchCamera)
    },
  )
  const drawTray = benchPanel({ ctx, add, box, text, surfaceBox }, actions, thumbnail, () => {
    if (current?.tray) update(current)
  })
  function update(s: Menu) {
    current = s
    walking.sync(s)
    cues.sync(s)
    if (s.message) lastAnnouncement = s.message
    if (locale() !== lastLocale) {
      // Keep a previous scene announcement in sync unless Settings has taken over the live region.
      if (lastAnnouncement && hint.textContent === sceneMessage(lastAnnouncement, lastLocale))
        hint.textContent = sceneMessage(lastAnnouncement)
      lastLocale = locale()
    }
    const w = renderer.domElement.clientWidth,
      h = renderer.domElement.clientHeight
    const dpr = Math.min(2, renderer.getPixelRatio())
    const pixels = Math.round(w * dpr),
      lines = Math.round(h * dpr)
    if (surface.width !== pixels || surface.height !== lines) {
      map.dispose()
      surface.width = pixels
      surface.height = lines
    }
    const drawing = !!s.settingsPage && prefs.graphics.platform.panel
    const open = !!s.selected && !drawing
    const comparing = drawing && s.settingsPage === 'compare'
    if (!comparing) comparison.close()
    scale = comparing
      ? Math.min(.85, (w - 20) / 1024, (h - 20) / 600)
      : s.tray
      ? Math.min(1, (h - 22) / trayHeight, (w - 20) / 392)
      : drawing
        ? Math.min(1, (h - 22) / preferences.height, (w - 20) / 392)
        : open
          ? Math.min(1, (h - 24) / 668, (w - 24) / 392)
          : Math.min(1, (w - 20) / 368)
    if (!comparing) scale = Math.max(0.35, scale)
    const width = w / scale,
      height = h / scale
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0)
    ctx.clearRect(0, 0, width + 2, height + 2)
    areas = []
    covered = []
    const span = drawing || open || s.tray ? width - 416 : width
    if (open) panel(width - 406, Math.floor((height - 668) / 2), s)
    const dark = s.environment === 'show'
    toolbarBottom = 0
    scrub = undefined
    if (s.playback?.active) {
      scrub = playbackOverlay(s.playback, s, actions, width, height, { box, surfaceBox, text, add }, prefs)
      publish()
      return
    }
    const controlsHidden = comparing || s.captured || s.wizard || !!s.installation
    if (s.installation) {
      if ('instrument' in s.installation)
        drawInstrumentOverlay(s.installation, width, height, s.index === 3, { box, surfaceBox, text, add })
      else drawInstallOverlay(s.installation, width, height, { box, surfaceBox, text, add })
    } else if (s.wizard || (s.captured && !drawing)) {
      // The on-device wizard owns all controls until it completes or exits.
    } else if (s.tray) {
      drawTray(s, s.tray, width - 402, (height - trayHeight) / 2, dark)
      const tab = s.tray
      const picked = tab.mode === 'item' && s.stock.find((e) => e.item.id === tab.id)
      // Draw only the eligible seats in the existing canvas, keeping them in sync
      // with the camera even while the user orbits or zooms during a preview.
      if (picked && span > 330) {
        const pins = destinations(s.state, picked.item.part).map((slot) => {
          const point = projectSlot(slot)
          return { slot, x: ((1 + point.x) * width) / 2, y: ((1 - point.y) * height) / 2, depth: point.z }
        })
        const separated = pins.every((p) =>
          pins.every((q) => p === q || Math.hypot(p.x - q.x, p.y - q.y) > 23),
        )
        if (separated)
          for (const p of pins) {
            if (p.depth < -1 || p.depth > 1 || p.x < 26 || p.x > span - 26 || p.y < 64 || p.y > height - 96)
              continue
            const active = tab.target === p.slot
            const w = p.slot.length > 2 ? 33 : 23
            const hot = add(t('选择甲板位 ', 'Select deck ') + p.slot, p.x - w / 2, p.y - 11, w, 22, () =>
              actions.tray({ ...tab, target: p.slot }),
            )
            box(
              p.x - w / 2,
              p.y - 10,
              w,
              20,
              7,
              active || hot ? '#007d71' : '#112f39df',
              active ? '#ebfffa' : '#adf0eb',
            )
            text(p.slot, p.x, p.y, 10.5, '#ffffff', 650, 'center', w - 3)
          }
      }
    } else if (comparing) compare(width, height)
    else if (drawing)
      preferences.panel(width - 402, Math.min(18, Math.floor((height - preferences.height) / 2)), dark, s)
    else if (prefs.graphics.platform.panel && !open && !s.hidden) preferences.trigger(width - 108, 18, dark)
    if (!controlsHidden && !s.hidden && span > 228) {
      const x = 18,
        y = 18
      surfaceBox(x, y, 174, 40, 15, dark)
      const choices = [
        ['show', t('展厅', 'Showroom')],
        ['lab', t('实验室', 'Lab')],
      ] as const
      choices.forEach(([id, title], i) => {
        const bx = x + 4 + 84 * i
        const active = s.environment === id
        const hot = add(title, bx, y + 4, 82, 32, () => actions.environment(id))
        if (active || hot)
          box(bx, y + 4, 82, 32, 11, dark ? (active ? '#294757' : '#233040') : active ? ink : '#dee8e9')
        text(
          title,
          bx + 41,
          y + 20,
          13,
          dark ? (active ? '#a6f9fa' : '#d4dce3') : active ? '#ffffff' : ink,
          600,
        )
      })
    }
    if (!controlsHidden && !s.hidden && !open && !drawing && !s.tray) {
      if (s.playback?.canOpen()) playbackEntry(s.playback, width, dark, { box, surfaceBox, text, add })
      const workbench = s.index === benchCamera || s.index === frontCamera
      const labBar = !dark && !workbench
      const touchBar = labBar && matchMedia('(pointer: coarse)').matches
      const tools: { title: string; active: boolean; action: () => void }[] = []
      if (labBar && openTools && !actions.protocolActive)
        tools.push({ title: t('工具', 'Tools'), active: false, action: () => openTools?.() })
      if (!dark && !workbench && !actions.protocolActive)
        tools.push({
          title: s.open ? t('关前窗', 'Close window') : t('开前窗', 'Open window'),
          active: s.open,
          action: actions.door,
        })
      if (!dark && workbench)
        tools.push({ title: t('结束查看', 'Done'), active: false, action: () => actions.camera(0) })
      if (s.index === frontCamera)
        tools.push({
          title: t('俯视台面', 'Top view'),
          active: false,
          action: () => actions.camera(benchCamera),
        })
      if (labBar && !touchBar)
        tools.push({ title: t('鼠标漫游', 'Mouse look'), active: false, action: actions.capture })
      if (workbench)
        tools.push({
          title: t('台前', 'Front view'),
          active: s.index === frontCamera,
          action: () => actions.camera(frontCamera),
        })
      if (workbench || s.zones)
        tools.push({
          title: s.zones ? t('隐藏分区', 'Hide zones') : t('显示分区', 'Show zones'),
          active: s.zones,
          action: actions.zones,
        })
      const full = document.fullscreenElement === document.documentElement
      if (full || (!workbench && document.fullscreenEnabled)) {
        tools.push({
          title: full
            ? t('退出全屏', 'Exit full screen')
            : dark
              ? t('全屏', 'Full screen')
              : t('进入沉浸', 'Immersive'),
          active: full,
          action: actions.immersive,
        })
      }
      if (s.index === benchCamera)
        tools.push({
          title: t('台面清单', 'Inventory'),
          active: false,
          action: () => actions.tray({ mode: 'list' }),
        })
      // Reserve room for Inspect when sizing, but draw its cell only while
      // holding a tool. A new action never shifts a button under the pointer.
      const columns = tools.length + (labBar ? 1 : 0)
      if (labBar && inspect)
        tools.push({
          title: raised ? t('放低', 'Lower') : t('观察', 'Inspect'),
          active: raised,
          action: () => inspect?.(),
        })
      else if (labBar && returnToScreen)
        tools.push({ title: t('去触屏', 'Display'), active: true, action: () => actions.camera(3) })
      const reserved = s.playback?.canOpen() ? (width < 462 ? 395 : 467) : 335
      const single = span >= reserved + columns * (labBar ? 82 : 100)
      const cell = Math.min(100, Math.floor((span - (single ? reserved : 44)) / Math.max(1, columns)))
      const x = single ? 202 : 18
      const y = x === 18 ? 66 : 18
      if (!dark && tools.length) toolbarBottom = y + 40
      if (tools.length) surfaceBox(x, y, tools.length * cell + 6, 40, 15, dark)
      tools.forEach(({ title, active, action }, i) => {
        const bx = x + 4 + i * cell
        const hot = add(title, bx, touchBar ? y : y + 4, cell - 2, touchBar ? 40 : 32, action)
        if (active || hot)
          box(
            bx,
            y + 4,
            cell - 2,
            32,
            11,
            dark ? (active ? '#294757' : '#233040') : active ? ink : '#dee8e9',
          )
        const overflow =
          title === t('台面清单', 'Inventory') ? project(s.stock, s.environment).hidden.length : 0
        const caption = overflow ? t('另有 ' + overflow + ' 件', '+' + overflow + ' more') : title
        text(
          caption,
          bx + cell / 2 - 1,
          y + 20,
          cell < 90 ? 11.5 : 13,
          dark ? (active ? '#a6f9fa' : '#d4dce3') : active ? '#fff' : ink,
          600,
          'center',
          cell - 10,
        )
      })
    }
    if (dark && !controlsHidden && !s.hidden && span > 366) {
      const x = Math.round(span / 2) - 184,
        y = height - 83
      surfaceBox(x, y, 368, 64, 19, dark)
      const captions = [...views, '配置']
      captions.forEach((view, i) => {
        const title = t(view, ['Robot', 'Door', 'Deck', 'Screen', 'Setup'][i])
        const bx = x + 6 + 64 * i
        const active = i === 4 ? open : i === s.index
        const hot = add(title, bx, y + 5, 61, 54, () =>
          i === 4 ? actions.config(open ? null : 'left') : actions.camera(i),
        )
        if (hot || active) box(bx, y + 5, 61, 54, 14, active ? '#294757' : '#233040')
        const color = active ? '#a6f9fa' : hot ? '#fff' : '#c2cdda'
        icon(i, bx + 31, y + 22, 20, color)
        text(title, bx + 31, y + 43, 11.5, color, 600)
      })
      if (s.index === 3 && !drawing && !open && !s.tray && height >= 560) {
        const label = t('进入实验室操作', 'Operate in the lab')
        const hot = add(label, x + 91, y - 49, 186, 39, () => actions.environment('lab', true))
        box(x + 91, y - 49, 186, 39, 14, hot ? '#17675f' : '#163d45', '#71cdc5')
        text(label + '  →', x + 184, y - 29, 13, '#eafffc', 600)
      }
      box(x + 329, y + 16, 1, 32, 0, dark ? '#364354' : '#dce4e6')
      const hot = add(t('隐藏工具栏', 'Hide toolbar'), x + 331, y, 37, 64, actions.hide)
      icon(6, x + 348, y + 32, 16, hot ? '#ffffff' : '#c2cdda')
    } else if (!controlsHidden && s.hidden) {
      const hot = add(t('显示工具栏', 'Show toolbar'), width / 2 - 35, height - 41, 70, 41, actions.hide)
      if (hot) {
        surfaceBox(width / 2 - 23, height - 37, 46, 27, 13)
        icon(7, width / 2, height - 24, 18, accent)
      }
    }
    const note = s.switching
      ? t('正在切换模式…', 'Switching modes…')
      : s.busy && !actions.deviceBusy
        ? t('正在加载部件…', 'Loading parts…')
        : sceneMessage(s.message)
    if (!controlsHidden && note && !cues.handles(s) && (!drawing || span > 360)) {
      const available = span < 368 ? width : span
      const cx = available / 2
      ctx.font = '500 13px "Segoe UI","Microsoft YaHei",system-ui,sans-serif'
      const nw = Math.min(available - 18, Math.ceil(ctx.measureText(note).width + 46))
      const top =
        (open || s.tray) && span < 368
          ? height > 780
            ? (height - 668) / 2 - 52
            : height / 2 - 20
          : s.index === benchCamera && !s.tray && !open
            ? height - 136
            : span < nw + 820 || toolbarBottom > 0
              ? span < 435 || toolbarBottom > 58
                ? 113
                : 70
              : 17
      box(cx - nw / 2, top, nw, 41, 15, 'rgba(20,42,52,.94)')
      text(note, cx, top + 21, 13, 'white', 500, 'center', nw - 32)
    }
    publish()
  }
  function publish() {
    map.needsUpdate = true
    const next = areas.map((a) => a.title).join('|')
    if (next !== keys) {
      keys = next
      a11y.replaceChildren(
        ...areas.map(({ title }) => {
          const b = document.createElement('button')
          b.textContent = title
          b.onclick = () => areas.find((a) => a.title === title)?.act()
          b.onfocus = () => setHover(title)
          b.onblur = () => setHover('')
          return b
        }),
      )
    }
    draw()
  }
  function setHover(title: string) {
    if (title !== hover) {
      hover = title
      update(current)
    }
  }
  function hit(x: number, y: number) {
    const contains = (a: Button) =>
      x >= a.x * scale && x < (a.x + a.w) * scale && y >= a.y * scale && y < (a.y + a.h) * scale
    return areas.find(contains) ?? covered.find(contains)
  }
  return {
    update,
    setTools(action?: () => void) {
      const changed = !!openTools !== !!action
      openTools = action
      if (changed && current) update(current)
    },
    setInspect(action: (() => void) | undefined, lifted: boolean) {
      // A callback may be supplied every frame. Only repaint when the button changes.
      const changed = !!inspect !== !!action || (!!action && raised !== lifted)
      inspect = action
      raised = lifted
      if (changed && current) update(current)
    },
    setReturnToScreen(visible: boolean) {
      if (returnToScreen === visible) return
      returnToScreen = visible
      if (current) update(current)
    },
    walking,
    cues,
    hit,
    scrubAt(x:number,y:number) {
      if (!scrub) return
      const r = scrub, z = scale
      if (x/z < r.x - 8 || x/z > r.x+r.width+8 || y/z < r.y || y/z > r.y+r.height) return
      return (clientX:number) => Math.max(0, Math.min(1, (clientX/z-r.x)/r.width))
    },
    timelineRowAt(x:number,y:number) {
      const list=scrub?.list, browser=current.playback?.current?.browser
      if (!list || !browser || x/scale<list.x || x/scale>=list.x+list.width ||
        y/scale<list.y || y/scale>=list.y+list.height) return
      return list.height*scale/browser.capacity
    },
    setHover,
    wheel: (dy: number) => {
      if (!current.settingsPage) scrollPanel(dy)
    },
    movePointer() {
      draw()
    },
    render() {
      if (current && !current.playback?.active) cues.render(current, toolbarBottom)
      pointer.visible = current?.captured ?? false
      if (pointer.visible) {
        const { clientWidth: w, clientHeight: h } = renderer.domElement
        const p = current.cursor
        const size = p ? 14 : 11
        pointer.scale.set((2 * size) / w, (2 * size) / h, 1)
        pointer.position.set(p ? (2 * p.x) / w - 1 : 0, p ? 1 - (2 * p.y) / h : 0, -0.5)
      }
      renderer.clearDepth()
      renderer.render(layer, ortho)
    },
    regions() {
      return areas.map((a) => ({ title: a.title, x: (a.x + a.w / 2) * scale, y: (a.y + a.h / 2) * scale }))
    },
  }
}
