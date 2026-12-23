import { palette, night, day } from './consoleTheme'
import { version } from '../../package.json'
import baseline from '../flex/baseline.json' with { type: 'json' }
import { t, type Locale } from '../i18n'
import {
  defaultSoundVolume,
  maxSettingsBytes,
  scenes,
  type Notice,
  type Preferences,
  type PresenceOption,
} from '../settings'
import { makeGraphicsPanel } from './graphicsPanel'
import type { Menu, SettingsControls as Controls, SettingsPaint, SettingsTheme } from './hudTypes'
import { drawWorkbenchMap } from './workbenchMap'
import { replayOptions } from './replaySettings'

export type { SettingsControls as Controls } from './hudTypes'

function status(code: Notice) {
  const strings: Record<Notice, string> = {
    saved: t('已保存到此浏览器', 'Saved in this browser'),
    default: t('默认设置', 'Default settings'),
    changed: t('有未保存的更改', 'Unsaved changes'),
    migrated: t('已读取旧版画质，保存可升级', 'Old graphics loaded. Save to upgrade.'),
    restored: t('已读取保存的设置', 'Saved settings loaded'),
    reset: t('已还原默认，保存可覆盖存档', 'Defaults restored. Save to keep.'),
    imported: t('已导入设置，保存后可自动读取', 'Imported. Save to keep.'),
    graphicsOnly: t('已导入旧版画质，常规设置保留', 'Graphics imported. General settings kept.'),
    empty: t('未找到已保存的设置', 'No saved settings'),
    readError: t('存储不可用，仅本次有效', 'Storage unavailable. Session only.'),
    writeError: t('保存失败，可导出设置文件', 'Save failed. Try exporting.'),
    badFile: t('设置文件不匹配，当前设置已保留', 'Incompatible file. No changes made.'),
    badStorage: t('存档不可用，当前设置已保留', 'Invalid save. No changes made.'),
    exported: t('已导出设置文件', 'Settings exported'),
    tooLarge: t('文件过大，当前设置已保留', 'File too large. No changes made.'),
    failed: t('设置未更新', 'Could not apply settings'),
    startupFallback: t('实验室加载失败，已进入展厅', 'Lab unavailable. Showroom loaded.'),
  }
  return strings[code]
}
const name = (id: Locale) => (id === 'zh-CN' ? '简体中文' : 'English')
const height = 642
const wideHeight = 362

function colors(dark: boolean): SettingsTheme {
  const theme = palette(dark)
  return {
    dark, fg: theme.ink, muted: theme.muted, accent: theme.accent,
    ink: theme.contrast, fill: theme.tile, line: theme.outline,
    bright: theme.accent, hotFill: theme.hot, disabled: dark ? '#8599ac' : '#718890',
  }
}

/** Reflow whole groups together. Paint and hits always use the same transform. */
function columns(p: SettingsPaint, y: number, split: number, graphics: boolean): SettingsPaint {
  function point(x: number, top: number, h = 0): [number, number] {
    const center = top + h / 2 - y
    // The graphics summary belongs under the preset selector in landscape.
    if (graphics && center >= 468 && center < 555) return [x, top - 215]
    if (center < split) return [x, top]
    const offset = graphics && center < 468 ? split - 23 : height - wideHeight
    return [x + 392, top - offset]
  }
  return {
    ...p,
    box: (x, by, w, h, ...rest) => p.box(...point(x, by, h), w, h, ...rest),
    add: (label, x, by, w, h, fn) => p.add(label, ...point(x, by, h), w, h, fn),
    text: (label, x, by, ...rest) => p.text(label, ...point(x, by), ...rest),
    icon: (id, x, by, ...rest) => p.icon(id, ...point(x, by), ...rest),
  }
}

export function makeSettingsPanel(
  p: Preferences,
  paint: SettingsPaint,
  toggle: () => void,
  redraw: () => void,
  openBench: () => void,
) {
  const { surfaceBox } = paint
  let { box, text, add, icon } = paint
  const drawGraphics = makeGraphicsPanel(p.graphics)
  function feedback() {
    document.getElementById('hint')!.textContent = status(p.status)
    redraw()
  }
  function run(action: () => unknown) {
    try {
      action()
    } catch {
      p.report('failed')
    }
    feedback()
  }
  function saveFile() {
    const url = URL.createObjectURL(new Blob([p.exportJSON()], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'Flex-Settings.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
    p.report('exported')
  }
  function openFile() {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.json,application/json'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      if (file.size > maxSettingsBytes) p.report('tooLarge')
      else
        try {
          p.importJSON(await file.text())
        } catch {
          p.report('badFile')
        }
      feedback()
    }
    input.click()
  }
  function general(ui: Controls, y: number, menu: Menu) {
    const { left, right, w, chip, fg, muted, accent, fill, line } = ui
    const g = p.getSettings().general
    const live = p.getEffectiveSettings().general
    function group(label: string, hint: string, top: number, items: [string, boolean, () => void][]) {
      text(label, left, top, 13, fg, 600, 'left')
      text(hint, right, top, 12, muted, 500, 'right', 210)
      box(left, top + 15, w, 40, 11, fill)
      const size = (w - 6) / items.length
      items.forEach(([caption, on, choose], i) =>
        chip(label + ' ' + caption, caption, left + 3 + i * size, top + 18, size, 34, on, choose),
      )
    }
    group(t('界面语言', 'Interface language'), name(live.language), y + 130, [
      [t('跟随浏览器', 'Browser'), g.language === 'auto', () => p.setGeneral({ language: 'auto' })],
      ['简体中文', g.language === 'zh-CN', () => p.setGeneral({ language: 'zh-CN' })],
      ['English', g.language === 'en-US', () => p.setGeneral({ language: 'en-US' })],
    ])
    group(t('设备语言', 'Device language'), name(live.deviceLanguage), y + 209, [
      [
        t('跟随界面', 'Follow interface'),
        g.deviceLanguage === 'follow',
        () => p.setGeneral({ deviceLanguage: 'follow' }),
      ],
      ['简体中文', g.deviceLanguage === 'zh-CN', () => p.setGeneral({ deviceLanguage: 'zh-CN' })],
      ['English', g.deviceLanguage === 'en-US', () => p.setGeneral({ deviceLanguage: 'en-US' })],
    ])
    const label = t('帧率显示', 'FPS meter')
    text(label, left, y + 295, 13, fg, 600, 'left')
    box(left + 86, y + 275, 144, 40, 11, fill)
    ;[true, false].forEach((showFps, i) => {
      const caption = showFps ? t('开', 'On') : t('关', 'Off')
      chip(label + ' ' + caption, caption, left + 89 + i * 69, y + 278, 69, 34,
        g.showFps === showFps, () => p.setGeneral({ showFps }))
    })
    const compare = t('配置比较', 'Compare')
    const hot = add(compare, right - 110, y + 275, 110, 40, () => {
      menu.settingsPage = 'compare'
      redraw()
    })
    box(right - 110, y + 275, 110, 40, 11, hot ? ui.hotFill : fill)
    text(compare + '  ›', right - 55, y + 295, 13, accent, 650)
    if (menu.environment === 'lab') {
      group(t('启动模式', 'Startup mode'), t('下次启动时生效', 'Applies at next launch'), y + 340, [
        [
          t('展厅', 'Showroom'),
          g.environment === 'show',
          () => p.setGeneral({ environment: 'show', camera: 0 }),
        ],
        [
          t('实验室', 'Lab'),
          g.environment === 'lab',
          () => p.setGeneral({ environment: 'lab', camera: 0 }),
        ],
      ])
      const title = t('身体与提示', 'Body & cues')
      const hot = add(title, left, y + 413, w, 44, () => {
        cameraGroup = 'presence'
        menu.settingsPage = 'camera'
        redraw()
      })
      box(left, y + 413, w, 44, 11, hot ? ui.hotFill : fill)
      text(title, left + 13, y + 435, 13.5, fg, 650, 'left')
      text(
        t('摆臂、字幕与提示音', 'Arm swing, prompts and sound'),
        right - 32,
        y + 435,
        12,
        muted,
        500,
        'right',
      )
      text('›', right - 15, y + 434, 21, accent, 550)
      const touch = matchMedia('(pointer: coarse)').matches
      const notes = [
        touch
          ? t('左下摇杆走动，滑动场景转头。', 'Use the left stick to walk. Swipe to look.')
          : t(
              '按 K 查看双手。用白点对准机载屏，点按操作。',
              'K to view hands. Aim at the display and click.',
            ),
        touch
          ? t('轻点屏幕操作，读屏时滑动列表。', 'Tap the display to use it. Swipe lists to scroll.')
          : t(
              '右键继续转头，Tab 打开或关闭相机设置。',
              'Right-click to look around. Tab toggles camera settings.',
            ),
        t(
          '实验室始终显示已装配的外设与线缆。',
          'Installed accessories and cables stay visible in the lab.',
        ),
      ]
      notes.forEach((label, i) => text(label, left, y + 481 + i * 25, 12.5, muted, 500, 'left', w))
      return
    }
    text(t('启动组合', 'Startup presets'), left, y + 332, 13, fg, 600, 'left')
    text(t('下次启动时生效', 'Applies at next launch'), right, y + 332, 12, muted, 500, 'right')
    const picks = [t('整机展示', 'Showcase'), t('甲板观察', 'Deck view'), t('屏幕特写', 'Screen view')]
    Object.values(scenes).forEach((scene, i) => {
      const on = g.environment === scene.environment && g.camera === scene.camera
      const x = left + i * 121
      const hot = add(t('启动组合 ', 'Startup preset ') + picks[i], x, y + 354, 114, 36, () =>
        run(() => p.setGeneral(scene)),
      )
      box(x, y + 354, 114, 36, 10, hot ? ui.hotFill : fill, on ? accent : line)
      icon([0, 2, 3][i], x + 17, y + 372, 15, on ? accent : muted)
      text(picks[i], x + 66, y + 372, 12, on ? accent : fg, 600, 'center', 84)
    })
    group(
      t('启动模式', 'Startup mode'),
      g.environment === 'lab'
        ? t('第一人称 · 机载操作', 'First person · Touchscreen')
        : t('环绕观察 · 快速配置', 'Orbit · Quick setup'),
      y + 416,
      [
        [t('展厅', 'Showroom'), g.environment === 'show', () => p.setGeneral({ environment: 'show' })],
        [t('实验室', 'Lab'), g.environment === 'lab', () => p.setGeneral({ environment: 'lab' })],
      ],
    )
    group(t('启动机位', 'Startup camera'), '', y + 492, [
      [
        g.environment === 'lab' ? t('机前', 'Front') : t('整机', 'Robot'),
        g.camera === 0,
        () => p.setGeneral({ camera: 0 }),
      ],
      [t('舱门', 'Door'), g.camera === 1, () => p.setGeneral({ camera: 1 })],
      [t('甲板', 'Deck'), g.camera === 2, () => p.setGeneral({ camera: 2 })],
      [t('触摸屏', 'Screen'), g.camera === 3, () => p.setGeneral({ camera: 3 })],
    ])
  }
  function replay(ui: Controls, y: number) {
    const { left, right, w, chip, fg, muted, accent, fill, line, disabled } = ui
    text(t('回放提示', 'Replay hints'), left, y + 128, 13, accent, 700, 'left')
    text(t('观察液体', 'Inspect liquids'), left, y + 375, 13, accent, 700, 'left')
    box(left, y + 347, w, 1, 0, line)
    replayOptions(p.getSettings().general).forEach(({ key, label, hint, enabled, value }, i) => {
      const top = y + [171, 235, 299, 418][i]
      const inset = i === 1 || i === 2 ? 12 : 0
      text(label, left + inset, top - 11, 14, enabled ? fg : disabled, 630, 'left', w - 134 - inset)
      text(hint, left + inset, top + 11, 12, enabled ? muted : disabled, 500, 'left', w - 134 - inset)
      box(right - 122, top - 21, 122, 42, 11, fill)
      for (const state of [true, false]) {
        const name = state ? t('开启', 'On') : t('关闭', 'Off')
        chip(label + ' ' + name, name, right - (state ? 119 : 61), top - 18, 58, 36, value === state,
          () => p.setGeneral({ [key]: state }), enabled)
      }
    })
    box(left, y + 471, w, 56, 12, fill)
    text(t('回放中可随时打开「观察」调整设置。', 'Use View during replay to change these options.'),
      left + 13, y + 489, 12, fg, 600, 'left', w - 26)
    text(t('隐藏提示后，回放报告仍保留完整记录。', 'The report retains all hidden findings.'),
      left + 13, y + 510, 12, muted, 500, 'left', w - 26)
  }
  function presence(ui: Controls, y: number, reduced: boolean, group: 'presence' | 'actions') {
    const { left, right, w, chip, fg, muted, accent, fill, line } = ui
    const g = p.getSettings().general
    function heading(title: string, top: number) {
      text(title, left, y + top, 13, accent, 700, 'left')
      box(left + 105, y + top, w - 105, 1, 0, line)
    }
    function option(key: PresenceOption, title: string, description: string, top: number) {
      text(title, left, y + top - 11, 14, fg, 630, 'left', w - 134)
      text(description, left, y + top + 11, 12, muted, 500, 'left', w - 134)
      box(right - 122, y + top - 21, 122, 42, 11, fill)
      const on = t('开启', 'On')
      const off = t('关闭', 'Off')
      chip(title + ' ' + on, on, right - 119, y + top - 18, 58, 36, g[key], () =>
        p.setGeneral({ [key]: true }),
      )
      chip(title + ' ' + off, off, right - 61, y + top - 18, 58, 36, !g[key], () =>
        p.setGeneral({ [key]: false }),
      )
    }
    if (group === 'actions') {
      heading(t('实验室操作', 'Lab actions'), 174)
      option(
        'manualActions',
        t('手动参与', 'Hands-on steps'),
        t('在关键步骤亲手操作', 'Perform key steps yourself'),
        212,
      )
      option(
        'objectHighlights',
        t('物件高亮', 'Object highlights'),
        t('标出当前可操作的物件', 'Highlight interactive objects'),
        262,
      )
      option(
        'bendAssist',
        t('辅助俯身', 'Bend assist'),
        t('操作低处物件时自动俯身', 'Lean down to reach low objects'),
        312,
      )
      heading(t('实验室声音', 'Lab audio'), 351)
      option(
        'actionSounds',
        t('动作音效', 'Action sounds'),
        t('脚步、取放、工具和接线声', 'Steps, handling, tools and cables'),
        389,
      )
      option(
        'ambientSounds',
        t('环境音', 'Room tone'),
        t('实验室内的通风声', 'Soft ventilation in the lab'),
        439,
      )
      const volume = t('总音量', 'Master volume')
      text(volume, left, y + 486, 13.5, fg, 650, 'left')
      text(t('含提示音', 'Includes cues'), left + 117, y + 486, 12, muted, 500, 'left')
      text(g.soundVolume + '%', right, y + 486, 15, accent, 650, 'right')
      box(left, y + 502, w, 42, 11, fill)
      const cell = (w - 6) / 6
      const levels = [
        [t('静音', 'Mute'), 0],
        ['−10', g.soundVolume - 10],
        ['−1', g.soundVolume - 1],
        ['+1', g.soundVolume + 1],
        ['+10', g.soundVolume + 10],
        [defaultSoundVolume + '%', defaultSoundVolume],
      ] as const
      levels.forEach(([label, value], i) => {
        const fixed = i === 0 || i === levels.length - 1
        const target = Math.min(100, Math.max(0, value))
        chip(
          volume + ' ' + label,
          label,
          left + 3 + i * cell,
          y + 505,
          cell,
          36,
          fixed && value === g.soundVolume,
          () => p.setGeneral({ soundVolume: target }),
          fixed || target !== g.soundVolume,
        )
      })
      return
    }
    heading(t('第一人称', 'First person'), 177)
    option(
      'bodyVisible',
      t('第一人称身体', 'First-person body'),
      t('低头可见手套、双臂和白大褂', 'Look down to see arms and coat'),
      218,
    )
    option(
      'armSwing',
      t('行走摆臂', 'Arm swing'),
      reduced
        ? t('系统减少动态效果时暂停摆臂', 'Paused by reduced motion')
        : g.bodyVisible
          ? t('随步伐摆动，独立于镜头晃动', 'Moves with each step, even without bob')
          : t('开启第一人称身体后可见', 'Visible with first-person body on'),
      278,
    )
    heading(t('操作引导', 'Guidance'), 329)
    option(
      'operationHints',
      t('操作提示', 'Action prompts'),
      t('需要操作时显示下一步指示', 'Show the next action when needed'),
      370,
    )
    option(
      'directionHints',
      t('方向辅助', 'Direction arrows'),
      t('目标在视野外时显示方向箭头', 'Point to targets outside your view'),
      430,
    )
    option(
      'cueSound',
      t('提示音', 'Cue sound'),
      t('需要操作时播放短促提示音', 'Play a tone when input is needed'),
      490,
    )
    text(
      t(
        '仅在实验室生效。关闭操作提示后仍会显示错误。',
        'Lab only. Errors still appear when prompts are off.',
      ),
      left,
      y + 538,
      12,
      muted,
      500,
      'left',
      w,
    )
  }
  let cameraGroup: 'show' | 'lab' | 'presence' | 'actions' | undefined
  function cameras(ui: Controls, y: number, menu: Menu) {
    const { left, right, w, chip, fg, muted, accent, fill, line } = ui
    const g = p.getSettings().general
    const group = cameraGroup ?? menu.environment
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    box(left, y + 111, w, 40, 11, fill)
    const tabs = [
      ['show', t('展厅轨道', 'Orbit'), 62],
      ['lab', t('实验室漫游', 'Walk'), 73],
      ['presence', t('身体与提示', 'Body & cues'), 80],
      ['actions', t('操作与声音', 'Actions & sound'), 99],
      [undefined, t('VR · 预留', 'VR · Later'), 36],
    ] as const
    let x = left + 3
    tabs.forEach(([section, label, width]) => {
      chip(
        label,
        section === undefined ? 'VR' : label,
        x,
        y + 114,
        width,
        34,
        group === section,
        () => {
          cameraGroup = section
        },
        section !== undefined,
      )
      x += width
    })
    if (group === 'presence' || group === 'actions') return presence(ui, y, reduced, group)
    type Speed = 'orbitRotation' | 'orbitZoom' | 'walkSpeed' | 'lookSpeed' | 'eyeHeight'
    function adjust(key: Speed, title: string, top: number) {
      const height = key === 'eyeHeight'
      const min = height ? 140 : 50,
        max = height ? 185 : 150
      const value = g[key],
        normal = height ? 157 : 100
      const suffix = height ? ' cm' : '%'
      text(title, left, y + top, 13.5, fg, 650, 'left')
      text(value + suffix, right, y + top, 15, accent, 650, 'right')
      box(left, y + top + 14, w, 38, 10, fill)
      const steps = height ? [-5, -1, 0, 1, 5] : [-25, -5, 0, 5, 25]
      steps.forEach((step, i) => {
        const label = step ? (step > 0 ? '+' : '−') + Math.abs(step) : t('默认 ', 'Reset ') + normal
        const name = step
          ? (height ? t('视线高度', 'Eye height') : title) + ' ' + label + suffix
          : height
            ? t('还原视线高度', 'Reset eye height')
            : t('还原', 'Reset ') + title
        chip(
          name,
          label,
          left + 3 + i * 62 + (i > 2 ? 40 : 0),
          y + top + 17,
          i === 2 ? 102 : 62,
          32,
          !step && value === normal,
          () => p.setGeneral({ [key]: step ? Math.min(max, Math.max(min, value + step)) : normal }),
          !step || (step < 0 ? value > min : value < max),
        )
      })
    }
    const hint = (msg: string, at: number) => text(msg, left, y + at, 12, muted, 500, 'left', w)
    if (group === 'show') {
      text(t('松手阻尼', 'Orbit damping'), left, y + 179, 13.5, fg, 650, 'left')
      text(
        reduced ? t('系统已减少动态效果', 'Reduced motion') : g.orbitDampingMs + ' ms',
        right,
        y + 179,
        14,
        accent,
        650,
        'right',
      )
      box(left, y + 193, w, 40, 10, fill)
      const labels = [t('关闭', 'Off'), t('轻', 'Light'), t('标准', 'Standard'), t('沉稳', 'Heavy')]
      ;[0, 40, 85, 150].forEach((ms, i) =>
        chip(
          t('松手阻尼 ', 'Orbit damping ') + labels[i],
          labels[i],
          left + 3 + i * 87.5,
          y + 196,
          87.5,
          34,
          g.orbitDampingMs === ms,
          () => p.setGeneral({ orbitDampingMs: ms }),
        ),
      )
      hint(
        reduced
          ? t(
              '已保留偏好，系统减少动态效果时松手即停。',
              'Motion preference saved. System motion reduction is on.',
            )
          : t(
              '阻尼越长，松手后镜头越缓慢地停稳。',
              'Longer damping brings the view to rest more gradually.',
            ),
        253,
      )
      adjust('orbitRotation', t('旋转速度', 'Orbit speed'), 292)
      adjust('orbitZoom', t('缩放速度', 'Zoom speed'), 374)
      box(left, y + 450, w, 1, 0, line)
      hint(
        t(
          '左键拖动旋转，右键平移，滚轮调整观察距离。',
          'Drag to orbit, right-drag to pan, scroll to zoom.',
        ),
        477,
      )
      hint(t('这些设置仅影响展厅。', 'These settings only affect the showroom.'), 502)
      return
    }
    adjust('eyeHeight', t('视线离地高度', 'Standing eye height'), 177)
    adjust('lookSpeed', t('转头灵敏度', 'Look sensitivity'), 252)
    adjust('walkSpeed', t('步行速度', 'Walk speed'), 327)
    function row(
      title: string,
      top: number,
      labels: [string, string],
      on: boolean,
      change: (first: boolean) => void,
    ) {
      text(title, left, y + top + 19, 13.5, fg, 630, 'left', 148)
      box(right - 198, y + top, 198, 38, 11, fill)
      labels.forEach((label, i) =>
        chip(title + ' ' + label, label, right - 195 + i * 96, y + top + 3, 96, 32, on === (i === 0), () =>
          change(i === 0),
        ),
      )
    }
    row(t('步行晃动', 'Head bob'), 397, [t('开启', 'On'), t('关闭', 'Off')], g.headBob, (headBob) =>
      p.setGeneral({ headBob }),
    )
    if (matchMedia('(pointer: coarse)').matches) {
      hint(t('左下摇杆走动，推得越远走得越快。', 'Use the left stick. Push farther to walk faster.'), 465)
      hint(t('滑动场景转头，可边走边看。', 'Swipe the scene to look while walking.'), 489)
      hint(
        t('轻点机载屏操作，屏幕较小时先走近。', 'Tap to use the display. A first tap may walk closer.'),
        513,
      )
      if (reduced)
        hint(t('系统减少动态效果已生效，步行晃动暂停。', 'System motion reduction suspends head bob.'), 540)
      return
    }
    row(
      t('鼠标转头', 'Mouse look'),
      445,
      [t('点击接管', 'Click to look'), t('按住拖动', 'Drag')],
      g.mouseLook === 'capture',
      (first) => p.setGeneral({ mouseLook: first ? 'capture' : 'drag' }),
    )
    hint(
      t(
        '转头灵敏度在沉浸时也生效。接管后按 Tab 开关设置。',
        'Look sensitivity applies in immersive mode. Tab for settings.',
      ),
      reduced ? 496 : 500,
    )
    hint(
      t(
        'WASD 移动，按住 Shift 快走。V 切换鼠标接管，Esc 释放。',
        'WASD walk · Shift walk faster · V toggle capture · Esc release',
      ),
      reduced ? 512 : 520,
    )
    hint(
      t(
        '4 读屏或返回   ·   5 分区图   ·   6 台前   ·   I 清单',
        '4 Screen / back   ·   5 Map   ·   6 Front   ·   I Inventory',
      ),
      reduced ? 528 : 540,
    )
    if (reduced)
      hint(t('系统减少动态效果已生效，步行晃动暂停。', 'System motion reduction suspends head bob.'), 544)
  }
  function about(ui: Controls, y: number) {
    const { left, right, w, fg, muted, accent, fill, line } = ui
    box(left, y + 120, w, 89, 15, fill)
    icon(0, left + 40, y + 164, 42, accent)
    text('Flex Simulator', left + 79, y + 151, 22, fg, 650, 'left')
    text(t('三维模拟器 · 预览版', '3D simulator · Preview'), left + 79, y + 181, 12, muted, 500, 'left')
    const facts = [
      [t('模拟器版本', 'Simulator version'), version],
      [t('Flex 软件参考版本', 'Flex software target'), baseline.robotSoftwareVersion],
      [t('渲染引擎', 'Renderer'), 'Three.js  ·  WebGL 2'],
    ]
    facts.forEach(([title, value], i) => {
      const cy = y + 233 + i * 35
      text(title, left, cy, 13, muted, 500, 'left')
      text(value, right, cy, 13, fg, 650, 'right')
      box(left, cy + 17, w, 1, 0, line)
    })
    text(t('快捷操作', 'Shortcuts'), left, y + 339, 14, fg, 650, 'left')
    const keys = [
      ['WASD', t('移动', 'Walk')],
      ['Shift', t('按住快走', 'Walk faster')],
      ['V', t('切换鼠标接管', 'Toggle capture')],
      ['Esc', t('释放鼠标 / 返回', 'Release / back')],
      ['K', t('查看双手', 'View hands')],
      ['4', t('读屏 / 返回', 'Screen / back')],
      ['5', t('工作台分区图', 'Workbench map')],
      ['6', t('台前视角', 'Bench front')],
      ['I', t('工作台清单', 'Inventory')],
      ['B', t('分区标记', 'Zone markings')],
      ['E', t('切换环境', 'Environment')],
      ['C', t('展厅配置', 'Showroom setup')],
      ['G', t('图形设置', 'Graphics')],
      ['H', t('隐藏工具栏', 'Hide controls')],
    ]
    keys.forEach(([key, label], i) => {
      const x = left + (i % 2) * 186,
        cy = y + 364 + Math.floor(i / 2) * 26
      box(x, cy - 11, 46, 22, 6, fill)
      text(key, x + 23, cy, 12, accent, 650)
      text(label, x + 56, cy, 12.5, fg, 500, 'left', 114)
    })
    text(
      t('仅供虚拟展示，未连接真实设备。', 'Virtual preview. No hardware connection.'),
      left,
      y + 544,
      12,
      muted,
      500,
      'left',
      w,
    )
  }
  return {
    height, wideHeight,
    trigger(x: number, y: number, dark: boolean, compact = false) {
      const title = t('设置', 'Settings')
      const width = compact ? 44 : 100
      const hot = paint.add(title, x, y, width, 44, toggle)
      surfaceBox(x, y, width, 44, 13, dark)
      const color = hot ? palette(dark).accent : palette(dark).ink
      paint.icon(8, x + 22, y + 22, 20, color)
      if (!compact) paint.text(title, x + 63, y + 22, 13, color, 600)
    },
    panel(x: number, y: number, dark: boolean, menu: Menu, wide = false) {
      if (!menu.settingsPage) return
      const graphics = menu.settingsPage === 'graphics'
      const cuts = { show: 352, lab: 312, presence: 313, actions: 340 }
      const split = graphics ? (p.graphics.platform.advanced ? 236 : 245)
        : menu.settingsPage === 'camera' ? cuts[cameraGroup ?? menu.environment]
          : menu.settingsPage === 'workbench' ? (menu.environment === 'show' ? 360 : 312)
            : menu.settingsPage === 'replay' ? 340 : 320
      const layout = wide ? columns(paint, y, split, graphics) : paint
      ;({ box, text, add, icon } = layout)
      const theme = colors(dark)
      const { fg, muted, ink, fill, bright, hotFill, accent, disabled, line } = theme
      const left = x + 18,
        right = x + 374,
        w = 356
      surfaceBox(x, y, wide ? 784 : 392, wide ? wideHeight : height, 19, dark)
      if (wide) paint.box(x + 392, y + 15, 1, wideHeight - 30, 0, line)
      box(left, y + 14, 32, 32, 9, dark ? night.tile : day.tile)
      icon(8, left + 16, y + 30, 19, accent)
      text(menu.mode ? t('工作台','Workbench') : t('模拟器设置', 'Settings'), left + 43, y + 30, 18, fg, 650, 'left')
      const platform = p.graphics.platform.profile
      text(
        platform === 'developer'
          ? t('开发预览', 'Preview')
          : platform === 'desktop'
            ? t('桌面', 'Desktop')
            : t('网页', 'Web'),
        right - 46,
        y + 30,
        11.5,
        muted,
        500,
        'right',
      )
      const close = add(t('关闭设置', 'Close settings'), right - 28, y + 9, 40, 42, toggle)
      icon(5, right - 7, y + 30, 18, close ? accent : muted)
      const chip: Controls['chip'] = (title, caption, bx, by, bw, h, on, action, enable = true) => {
        const padding = Math.max(0, Math.min(3, (40 - h) / 2))
        const hot = enable && add(title, bx, by - padding, bw, h + 2 * padding, () => run(action))
        if (on || hot) box(bx, by, bw, h, 8, on ? (enable ? bright : disabled) : hotFill)
        text(
          caption,
          bx + bw / 2,
          by + h / 2 + 0.5,
          12.5,
          on ? ink : enable ? fg : disabled,
          on ? 650 : 500,
          'center',
          bw - 6,
        )
      }
      const ui = { ...layout, ...theme, w, left, right, chip, run }
      if (menu.mode && menu.settingsPage === 'workbench') {
        drawWorkbenchMap(ui, y, menu, openBench)
        return
      }
      const labels = {
        general: t('常规', 'General'),
        camera: t('相机', 'Camera'),
        graphics: t('图形', 'Graphics'),
        workbench: t('工作台', 'Workbench'),
        replay: t('回放', 'Replay'),
        about: t('关于', 'About'),
      }
      const pages = ['general', 'camera', 'graphics', 'workbench', 'replay', 'about'] as const
      // Give the longer Workbench label breathing room in English.
      const tabs = [57, 55, 63, 76, 53, 46]
      box(left, y + 95, w, 1, 0, line)
      let bx = left + 3
      pages.forEach((key, i) => {
        const width = tabs[i]
        const hot = add(labels[key], bx, y + 54, width, 43, () => {
          if (key === 'camera') cameraGroup = menu.environment
          menu.settingsPage = key
          redraw()
        })
        const on = menu.settingsPage === key
        if (hot) box(bx, y + 59, width, 34, 9, hotFill)
        if (on) box(bx + 6, y + 94, width - 12, 3, 1.5, accent)
        text(labels[key], bx + width / 2, y + 76, 13, on ? accent : muted, 650, 'center', width - 5)
        bx += width
      })
      if (menu.settingsPage === 'general') general(ui, y, menu)
      else if (menu.settingsPage === 'camera') cameras(ui, y, menu)
      else if (menu.settingsPage === 'graphics') drawGraphics(ui, y + 56, redraw)
      else if (menu.settingsPage === 'workbench') drawWorkbenchMap(ui, y, menu, openBench)
      else if (menu.settingsPage === 'replay') replay(ui, y)
      else about(ui, y)
      const yy = y + height - 174
      if (menu.settingsPage !== 'graphics') box(left, yy + 90, w, 1, 0, line)
      const limit =
        menu.settingsPage === 'graphics' ? p.graphics.getEffectiveSettings().limits[0] : undefined
      const warnings: Record<string, string> = {
        分辨率受限: 'Resolution capped',
        多重采样受限: 'MSAA capped',
        主灯阴影受限: 'Shadow size capped',
        微纹过滤受限: 'Filtering capped',
        使用浏览器基础绘制: 'Basic renderer',
      }
      text(status(p.status), left, yy + 101, 11.5, muted, 500, 'left', limit ? 226 : w)
      if (limit)
        text(t(limit, warnings[limit] ?? 'Device limit'), right, yy + 101, 11.5, accent, 550, 'right', 122)
      const footer: [string, string, () => void][] = [
        [t('还原默认', 'Restore defaults'), t('默认', 'Reset'), p.reset],
        [t('读取设置', 'Load settings'), t('读取', 'Load'), p.load],
        [t('导入设置', 'Import settings'), t('导入', 'Import'), openFile],
        [t('导出设置', 'Export settings'), t('导出', 'Export'), saveFile],
      ]
      footer.forEach(([title, caption, fn], i) => {
        const bx = left + i * 59
        box(bx, yy + 119, 54, 37, 9, fill)
        chip(title, caption, bx, yy + 119, 54, 37, false, fn)
      })
      chip(
        t('保存设置', 'Save settings'),
        t('保存设置', 'Save settings'),
        right - 112,
        yy + 119,
        112,
        37,
        true,
        p.save,
      )
    },
  }
}
