import type { Graphics } from '../graphics/controller'
import {
  schema,
  presetNames,
  presetValues,
  type Parameter,
  type Preset,
  type Values,
} from '../graphics/settings.ts'
import type { SettingsControls as Controls } from './hudTypes'
import { t } from '../i18n.ts'

const titles: Record<Parameter, string> = {
  scale: 'Render scale',
  msaa: 'MSAA',
  fxaa: 'FXAA',
  ao: 'Ambient occlusion',
  dof: 'Depth of field',
  reflection: 'Table reflections',
  shadow: 'Key shadows',
  exposure: 'Exposure',
  grain: 'Surface grain',
  anisotropy: 'Filtering',
  fps: 'FPS limit',
  peripherals: 'Accessories and cables',
}
const title = (k: Parameter) => t(schema[k].title, titles[k])
const english: Record<Preset, string> = {
  auto: 'Auto',
  low: 'Low',
  balanced: 'Balanced',
  high: 'High',
  ultra: 'Ultra',
  custom: 'Custom',
}
const presetLabel = (id: Preset) => t(presetNames[id], english[id])

function label(k: Parameter, v: Values[Parameter]) {
  if (typeof v === 'boolean') return v ? t('开', 'On') : t('关', 'Off')
  if (k === 'fps') return v ? String(v) : t('跟随', 'Auto')
  if (k === 'msaa' || k === 'anisotropy') return v ? v + '×' : t('关', 'Off')
  if (k === 'scale' && !v) return t('自动', 'Auto')
  if (k === 'shadow') return String(v)
  return v + '%'
}

export function makeGraphicsPanel(g: Graphics) {
  let tab = 0
  return function draw(ui: Controls, y: number, redraw: () => void) {
    const {
      left,
      right,
      w,
      text,
      add,
      box,
      chip,
      run,
      fg,
      ink,
      muted,
      fill,
      accent,
      line,
      bright,
      hotFill,
      dark,
    } = ui
    const advanced = g.platform.advanced
    const showroom = !g.isLaboratory()
    const s = g.getSettings(),
      e = g.getEffectiveSettings(),
      c = g.getCapabilities()
    // Follow the active tier in auto mode while keeping user overrides visible.
    const choice = s.preset === 'auto' && e.preset !== 'custom' ? presetValues(e.preset, s, c) : s
    const details = t('场景细节', 'Scene details')

    function strip(k: Parameter, bx: number, cy: number, bw: number) {
      const opts = schema[k].options
      const n = opts.length
      box(bx, cy - 17, bw, 34, 10, fill)
      opts.forEach((v, i) => {
        const caption = label(k, v)
        const size = (bw - 6) / n
        chip(
          title(k) + ' ' + caption,
          caption,
          bx + 3 + i * size,
          cy - 14,
          size,
          28,
          choice[k] === v,
          () => g.set(k, v),
          g.platform.rules[k] === 'user' && g.supports(k, v),
        )
      })
    }
    function row(k: Parameter, cy: number) {
      text(title(k), left, cy, 13, fg, 550, 'left')
      if (k === 'dof' && !showroom) {
        text(t('实验室保持全景清晰', 'Off in the lab'), right, cy, 12, muted, 500, 'right')
        return
      }
      const fixed = g.platform.rules[k] === 'fixed'
      if (fixed) {
        text(t('由平台管理', 'Platform managed'), right, cy, 12, muted, 500, 'right')
        return
      }
      if (typeof s[k] !== 'boolean') {
        strip(k, left + 100, cy, 256)
        return
      }
      const on = !!e[k]
      const enabled = g.supports(k, true)
      const hot = enabled && add(title(k), left, cy - 20, w, 40, () => run(() => g.set(k, !on)))
      if (!enabled) text(t('当前设备不可用', 'Unavailable'), right - 52, cy, 11, muted, 500, 'right')
      box(right - 42, cy - 12, 42, 24, 12, on ? bright : hot ? hotFill : dark ? '#435365' : '#bdccd1')
      box(right - (on ? 21 : 39), cy - 9, 18, 18, 9, on && dark ? ink : '#ffffff')
    }
    box(left, y + 54, w, 38, 11, fill)
    ;(['auto', 'low', 'balanced', 'high', 'ultra'] as const).forEach((id, i) => {
      chip(
        t('画质预设 ', 'Quality preset ') + presetLabel(id),
        presetLabel(id),
        left + 3 + i * 70,
        y + 57,
        70,
        32,
        s.preset === id,
        () => g.setPreset(id),
      )
    })
    const caption = {
      auto: t('按设备能力和持续操作表现调节', 'Adapts to your device and frame times'),
      low: t('减少渲染负担，优先保持操作流畅', 'Prioritizes responsiveness'),
      balanced: t('平衡细节和流畅度', 'Balances detail and performance'),
      high: t('保留台面反射与远景层次', 'Adds reflections and depth of field'),
      ultra: t('提高采样与阴影精度，适合高性能设备', 'Higher sampling and shadow detail'),
      custom: t('单独调整参数，预览即时生效', 'Individual settings, live preview'),
    }
    text(caption[s.preset], left, y + 114, 12, muted, 500, 'left', 230)
    text(t('生效 · ', 'Active · ') + presetLabel(e.preset), right, y + 114, 12, accent, 650, 'right')
    if (advanced) {
      box(left, y + 172, w, 1, 0, line)
      const tabs = [t('画面', 'Display'), t('光影', 'Lighting'), t('材质', 'Materials')]
      if (showroom) tabs.push(details)
      if (tab >= tabs.length) tab = 0
      const width = w / tabs.length
      tabs.forEach((name, i) => {
        const bx = left + i * width
        const hot = add(t('图形 · ', 'Graphics · ') + name, bx, y + 133, width, 40, () => {
          tab = i
          redraw()
        })
        text(name, bx + width / 2, y + 153, 13, i === tab || hot ? accent : muted, 650, 'center', width - 4)
        if (i === tab) box(bx + width / 2 - 19, y + 171, 38, 3, 1.5, bright)
      })
      if (tab === 0) {
        text(t('渲染比例', 'Render scale'), left, y + 197, 13, fg, 550, 'left')
        text(t('实际 ', 'Actual ') + e.scale + '%', right, y + 197, 12, muted, 550, 'right')
        strip('scale', left, y + 230, w)
        row('msaa', y + 274)
        row('fxaa', y + 316)
        row('fps', y + 358)
        text(
          t('跟随浏览器刷新，可另设每秒帧数上限', 'Auto follows browser refresh. You can set a lower cap.'),
          left,
          y + 394,
          11.5,
          muted,
          500,
          'left',
        )
      } else if (tab === 1) {
        row('shadow', y + 203)
        row('exposure', y + 246)
        row('ao', y + 289)
        row('dof', y + 332)
        row('reflection', y + 375)
      } else if (tab === 2) {
        row('grain', y + 205)
        row('anisotropy', y + 249)
        box(left, y + 280, w, 1, 0, line)
        text(
          t('表面微纹影响喷涂与拉丝材质的细节强度。', 'Grain affects painted and brushed surfaces.'),
          left,
          y + 307,
          12,
          muted,
          500,
          'left',
        )
        text(
          t(
            '微纹过滤改善斜视时的纹理，越高越耗资源。',
            'Filtering sharpens angled surfaces at a higher GPU cost.',
          ),
          left,
          y + 331,
          12,
          muted,
          500,
          'left',
        )
        text(t('设备支持', 'Supported'), left, y + 375, 12, muted, 500, 'left')
        text(
          c.hdr
            ? 'MSAA ' +
                (c.samples.length ? c.samples.join(' / ') + '×' : t('不可用', 'off')) +
                t('   ·   微纹过滤 ', '   ·   Filtering ') +
                c.maxAnisotropy +
                '×'
            : t('基础渲染', 'Basic rendering'),
          right,
          y + 375,
          12,
          fg,
          550,
          'right',
        )
      } else {
        row('peripherals', y + 205)
        text(
          t('电源适配器、集线器、急停按钮及连接线。', 'Power adapters, hub, emergency stop and cables.'),
          left,
          y + 237,
          12,
          muted,
          500,
          'left',
          w,
        )
        box(left, y + 266, w, 1, 0, line)
        text(t('适用场景', 'Rooms'), left, y + 294, 13, fg, 550, 'left')
        text(t('仅展厅', 'Showroom only'), right, y + 294, 13, accent, 600, 'right')
        text(
          t('隐藏外设后，已安装的模块和台面物件仍然可见。', 'Modules and workbench items stay visible.'),
          left,
          y + 324,
          12,
          muted,
          500,
          'left',
          w,
        )
      }
    } else {
      row('fps', y + 162)
      text(
        t('跟随浏览器刷新，可另设每秒帧数上限', 'Auto follows browser refresh. You can set a lower cap.'),
        left,
        y + 198,
        12,
        muted,
        500,
        'left',
      )
      box(left, y + 218, w, 1, 0, line)
      if (showroom) {
        text(details, left, y + 239, 14, fg, 650, 'left')
        row('peripherals', y + 267)
        box(left, y + 289, w, 1, 0, line)
      }
      const summaryY = y + (showroom ? 308 : 244)
      text(t('当前画质', 'Active quality'), left, summaryY, 14, fg, 650, 'left')
      const flag = (v: boolean) => (v ? t('开', 'On') : t('关', 'Off'))
      const rows = [
        [title('scale'), e.scale + '%'],
        [title('shadow'), String(e.shadow)],
        [title('reflection'), flag(e.reflection)],
        [title('ao'), flag(e.ao)],
      ]
      rows.forEach(([label, value], i) => {
        const cy = summaryY + (i + 1) * (showroom ? 22 : 34)
        text(label, left, cy, 13, muted, 500, 'left')
        text(value, right, cy, 13, fg, 600, 'right')
      })
    }
    const yy = y + 412
    box(left, yy, w, 78, 12, fill)
    const aa = c.hdr
      ? (e.msaa ? e.msaa + '× MSAA' : '') + (e.fxaa ? (e.msaa ? ' + FXAA' : 'FXAA') : '') ||
        t('关闭', 'Off')
      : t('浏览器管理', 'Browser managed')
    text(e.width + ' × ' + e.height, left + 12, yy + 22, 14, fg, 650, 'left')
    text(t('抗锯齿  ', 'AA  ') + aa, right - 12, yy + 22, 12, accent, 600, 'right')
    const stats = g.metrics
    text(
      stats.fps
        ? t('最近操作  ', 'Recent  ') + stats.fps + ' FPS   ·   ' + stats.ms.toFixed(1) + ' ms'
        : t('转动或缩放镜头可查看帧率', 'Orbit or zoom to see FPS'),
      left + 12,
      yy + 54,
      11.5,
      muted,
      500,
      'left',
      213,
    )
    text(stats.draws + t(' 次绘制', ' draws'), right - 12, yy + 54, 11.5, muted, 500, 'right')
  }
}
