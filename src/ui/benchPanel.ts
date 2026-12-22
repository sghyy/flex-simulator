import { palette, glyph } from './consoleTheme'
import { t } from '../i18n'
import { spots } from '../bench/layout'
import { catalogue, destinations, project, removable } from '../bench/stock'
import { wares } from '../flex/runtime/assembly'
import type { Menu, Command } from './hudTypes'
import { partName, partCaption } from './sceneText'
import type { Tray } from './benchTypes'

type Paint = {
  ctx: CanvasRenderingContext2D
  add: (title: string, x: number, y: number, w: number, h: number, action: () => void) => boolean
  box: (x: number, y: number, w: number, h: number, r: number, color: string, stroke?: string) => void
  text: (
    s: string,
    x: number,
    y: number,
    size?: number,
    color?: string,
    weight?: number,
    align?: CanvasTextAlign,
    max?: number,
  ) => void
  surfaceBox: (x: number, y: number, w: number, h: number, r: number, dark?: boolean) => void
}
const placeName = (id: string) =>
  id.startsWith('p') ? t('常用 ', 'Parts ') + '0' + id.slice(1) : t('交接 ', 'Hand-off ') + id.toUpperCase()
export const trayHeight = 590
export function benchPanel(
  ui: Paint,
  actions: Command,
  thumbnail: (part: string) => Promise<HTMLCanvasElement>,
  redraw: () => void,
) {
  const images = new Map<string, HTMLCanvasElement | null>()
  const failed = new Set<string>()
  return function draw(s: Menu, tab: Tray, x: number, y: number, dark: boolean, wide = false) {
    const { ctx, box, text, surfaceBox, add } = ui
    const { ink: fg, muted: sub, accent: sea, tile, hot: tint, contrast: onBtn, outline } = palette(dark)
    const btn = sea
    const pad = 18
    function label(
      str: string,
      l: number,
      v: number,
      size = 13,
      color = fg,
      bold = 550,
      max = 350,
      align: CanvasTextAlign = 'left',
    ) {
      text(str, x + l, y + v, size, color, bold, align, max)
    }
    function button(
      title: string,
      l: number,
      v: number,
      w: number,
      action: (() => void) | null,
      primary = false,
      caption = title,
      h = 36,
    ) {
      const hot = !!action && add(title, x + l, y + v, w, h, action)
      box(x + l, y + v, w, h, 10, action && primary ? btn : hot ? tint : tile, hot ? sea : undefined)
      label(
        caption,
        l + w / 2,
        v + h / 2,
        13,
        !action ? sub : primary ? onBtn : fg,
        primary ? 650 : 550,
        w - 10,
        'center',
      )
    }
    function picture(part: string, cx: number, cy: number, w: number) {
      if (!images.has(part)) {
        images.set(part, null)
        thumbnail(part)
          .then((image) => {
            images.set(part, image)
            redraw()
          })
          .catch(() => {
            failed.add(part)
            redraw()
          })
      }
      const image = images.get(part)
      if (image) ctx.drawImage(image, x + cx - w / 2, y + cy - w * 0.375, w, w * 0.75)
      else
        label(failed.has(part) ? t('暂无缩略图', 'No preview') : '···', cx, cy, 12, sub, 500, w, 'center')
    }
    function page(count: number, per: number, top: number) {
      const pages = Math.ceil(count / per)
      const p = Math.min(tab.page ?? 0, Math.max(0, pages - 1))
      if (pages > 1) {
        button(
          t('上一页', 'Previous'),
          18,
          top,
          76,
          p > 0 ? () => actions.tray({ ...tab, page: p - 1 }) : null,
          false,
          '‹',
          28,
        )
        label(p + 1 + ' / ' + pages, 196, top + 14, 12, sub, 600, 120, 'center')
        button(
          t('下一页', 'Next'),
          298,
          top,
          76,
          p < pages - 1 ? () => actions.tray({ ...tab, page: p + 1 }) : null,
          false,
          '›',
          28,
        )
      }
      return p * per
    }
    const { placed, hidden } = project(s.stock, s.environment)
    const spot = tab.spot
    const item = s.stock.find((p) => p.item.id === tab.id)
    const goList = () => actions.tray({ mode: 'list' })
    surfaceBox(x, y, wide ? 784 : 392, wide ? 362 : trayHeight, 19, dark)
    if (wide) box(x + 392, y + 16, 1, 330, 0, outline)
    glyph(ctx, 'inventory', x + 29, y + 34, 21, sea)
    const title = {
      library: t('部件库', 'Parts library'),
      item: t('从台面装入', 'Move to deck'),
      pull: t('从甲板取回', 'Retrieve from deck'),
      list: t('工作台清单', 'Workbench'),
      sample: t('满台示例', 'Full workbench'),
    }[tab.mode]
    label(title, pad + 32, 34, 18, fg, 650, 278)
    button(t('关闭工作台清单', 'Close workbench'), 338, 16, 36, () => actions.tray(null), false, '×')
    if (tab.mode === 'list') {
      const places = spots(s.environment)
      const pinned = hidden.filter((e) => e.pin).length
      label(
        t('台面 ', 'On bench ') +
          placed.length +
          ' / ' +
          places.length +
          t('   ·   待交接 ', '   ·   Queued ') +
          (hidden.length - pinned) +
          (pinned ? t('   ·   固定未展 ', '   ·   Pinned off-screen ') + pinned : ''),
        18,
        69,
        13,
        sea,
        650,
      )
      for (const [i, p] of places.entries()) {
        const e = placed.find((row) => row.spot.id === p.id)?.entry
        const l = 18 + i * 72
        const hot = add(t('选择', 'Select ') + placeName(p.id), x + l, y + 90, 68, 82, () =>
          actions.spot(p.id),
        )
        box(x + l, y + 90, 68, 82, 10, hot ? tint : tile, hot ? sea : undefined)
        if (e) picture(e.item.part, l + 34, 119, 64)
        else label('+', l + 34, 120, 23, sea, 500, 50, 'center')
        label(placeName(p.id), l + 34, 155, 11.5, fg, 600, 62, 'center')
      }
      if (wide) { x += 392; y -= 166 }
      label(t('未展示物件', 'Not on display'), 18, 200, 14, fg, 650)
      label(t('按交接顺序', 'Hand-off order'), 373, 200, 12, sub, 500, 170, 'right')
      if (!hidden.length) {
        label(
          t('选择上面的空位，从部件库取件。', 'Select an empty spot above to add a part.'),
          196,
          305,
          14,
          sub,
          500,
          348,
          'center',
        )
        label(
          t('点击已有物件可装入设备。', 'Select a part to move it to the deck.'),
          196,
          333,
          13,
          sub,
          500,
          348,
          'center',
        )
      }
      const start = page(hidden.length, 4, 427)
      const canPrioritize = placed.some((p) => !p.entry.pin)
      hidden.slice(start, start + 4).forEach((e, i) => {
        const v = 216 + i * 51
        box(x + 18, y + v, 356, 47, 9, tile)
        picture(e.item.part, 47, v + 23, 55)
        label(partCaption(e.item.part), 82, v + 15, 12.5, fg, 600, 186)
        label(
          e.pin
            ? t('固定于实验室 · ', 'Lab only · ') + placeName(e.pin)
            : 'OFF_DECK  ·  #' + String(e.number).padStart(2, '0'),
          82,
          v + 33,
          11,
          sub,
          500,
          230,
        )
        if (!e.pin)
          button(
            t('优先交接 ', 'Bring first ') + e.number,
            274,
            v + 7,
            94,
            canPrioritize ? () => actions.stockChange({ kind: 'first', id: e.item.id }) : null,
            true,
            t('优先交接', 'Bring first'),
            33,
          )
      })
      if (wide) { x -= 392; y -= 80 }
      label(
        t('固定件保留原位，交接位按顺序补入。', 'Pinned parts stay in place. Hand-offs refill in order.'),
        18,
        478,
        12,
        sub,
        500,
        352,
      )
      if (s.environment === 'show')
        button(t('满台示例', 'Full workbench'), 18, 505, 356, () => actions.tray({ mode: 'sample' }), true)
      else
        label(
          t('如需载入满台示例，请切换至展厅。', 'Switch to Showroom to load a sample setup.'),
          18,
          525,
          12,
          sub,
        )
      button(
        t('工作台撤销', 'Undo workbench'),
        18,
        549,
        174,
        s.canUndo ? () => actions.history('undo') : null,
        false,
        t('撤销', 'Undo'),
        28,
      )
      button(
        t('工作台重做', 'Redo workbench'),
        200,
        549,
        174,
        s.canRedo ? () => actions.history('redo') : null,
        false,
        t('重做', 'Redo'),
        28,
      )
      return
    }
    if (tab.mode === 'sample') {
      label(
        t('将替换当前装配与台面，之后可以撤销。', 'Replaces the current setup and stock. You can undo it.'),
        18,
        76,
        13,
        sub,
      )
      ;[catalogue[1], catalogue[3], catalogue[7]].forEach((p, i) => picture(p, 74 + i * 122, 167, 119))
      if (wide) { x += 392; y -= 218 }
      ;[
        [
          t('设备装配', 'Device'),
          t('堆栈、读板仪、加热振荡和温控', 'Stacker, reader, shaker and temperature module'),
        ],
        [
          t('工作台', 'Workbench'),
          t('三件常用物件，二十件交接样例', 'Three pinned parts and twenty hand-offs'),
        ],
        [t('试装位置', 'Try a placement'), t('C2 和 D2 保留为空位', 'C2 and D2 are empty')],
      ].forEach(([k, v], i) => {
        label(k, 18, 251 + i * 70, 13, sea, 650)
        label(v, 18, 276 + i * 70, 14, fg, 550, 353)
      })
      label(t('交接顺序为演示数据。', 'Hand-off order is sample data.'), 18, 468, 12, sub)
      button(t('取消', 'Cancel'), 18, 530, 110, goList)
      button(
        t('确认载入', 'Load example'),
        137,
        530,
        237,
        () => actions.stockChange({ kind: 'sample' }),
        true,
      )
      return
    }
    if (!spot) return
    label(
      placeName(spot) + '   /   ' + (s.environment === 'lab' ? t('实验室', 'Lab') : t('展厅', 'Showroom')),
      pad,
      68,
      13,
      sea,
      650,
    )
    if (tab.mode === 'library' || tab.mode === 'pull') {
      const pull = tab.mode === 'pull'
      const choices = pull
        ? removable(s.state).map((slot) => ({ slot, part: s.state[slot]!.part }))
        : catalogue.map((part) => ({ slot: '', part }))
      if (wide) { x += 392; y -= 228 }
      const start = page(choices.length, 8, 483)
      if (wide) { x -= 392; y += 228 }
      label(
        pull
          ? t('选择要取回的物件', 'Select a part to retrieve')
          : t('点击缩略图放到此处', 'Select a thumbnail to place it here'),
        18,
        95,
        12,
        sub,
      )
      if (!choices.length)
        label(
          t('没有可取回的独立部件', 'No compatible items on the deck'),
          196,
          286,
          14,
          sub,
          500,
          350,
          'center',
        )
      choices.slice(start, start + 8).forEach(({ part, slot }, i) => {
        const across = wide && i >= 4
        const l = 18 + (i % 2) * 181 + (across ? 392 : 0),
          v = across ? 37 + Math.floor((i - 4) / 2) * 91 : 116 + Math.floor(i / 2) * 91
        const name = slot ? t('取回 ', 'Retrieve ') + slot : partName(part)
        const hot = add(name, x + l, y + v, 175, 85, () =>
          actions.stockChange(slot ? { kind: 'retrieve', slot, spot } : { kind: 'supply', part, spot }),
        )
        box(x + l, y + v, 175, 85, 12, hot ? tint : tile, hot ? sea : undefined)
        picture(part, l + 87, v + 31, 85)
        const approx = wares.get(part)?.approximate
        if (approx) label(t('近似', 'Approx.'), l + 8, v + 12, 10, sub, 500, 42)
        label((slot ? slot + ' · ' : '') + partCaption(part), l + 87, v + 71, 12, fg, 600, 159, 'center')
      })
      if (wide) { x += 392; y -= 228 }
      button(t('返回清单', 'All items'), 18, 531, 118, goList)
      const target = pull ? 'library' : 'pull'
      button(
        pull ? t('打开部件库', 'Parts library') : t('从甲板取回', 'Retrieve from deck'),
        144,
        531,
        230,
        () => actions.tray({ mode: target, spot }),
        true,
      )
      return
    }
    if (!item) return
    box(x + 18, y + 90, 356, 164, 14, tile)
    picture(item.item.part, 196, 166, 195)
    label(partCaption(item.item.part), 18, 281, 17, fg, 650, 353)
    label(
      (item.pin ? t('手动固定', 'Pinned') : 'OFF_DECK  ·  #' + item.number) +
        (wares.get(item.item.part)?.approximate ? t('  ·  近似外观', '  ·  Approximate model') : ''),
      18,
      306,
      12,
      sub,
    )
    if (wide) { x += 392; y -= 236 }
    const targets = destinations(s.state, item.item.part)
    label(
      targets.length
        ? t('选择安装位置', 'Choose a position')
        : t('没有兼容的空位，请先腾出位置。', 'No compatible empty position.'),
      18,
      345,
      14,
      fg,
      650,
    )
    const start = page(targets.length, 10, 450)
    targets
      .slice(start, start + 10)
      .forEach((slot, i) =>
        button(
          t('装入 ', 'Place at ') + slot,
          18 + (i % 5) * 72,
          365 + Math.floor(i / 5) * 41,
          67,
          () => actions.tray({ ...tab, target: slot }),
          slot === tab.target,
          slot,
        ),
      )
    if (item.pin)
      button(
        t('退回部件库', 'Return to library'),
        18,
        482,
        356,
        () => actions.stockChange({ kind: 'return', id: item.item.id }),
        false,
        undefined,
        32,
      )
    const next = !item.pin && targets.length > 0 && hidden.find((e) => !e.pin)
    if (next) {
      box(x + 18, y + 482, 356, 40, 10, tile)
      picture(next.item.part, 49, 502, 51)
      label(
        t('确认后补位', 'Up next') + '  ·  #' + String(next.number).padStart(2, '0'),
        86,
        502,
        12,
        sea,
        600,
        108,
      )
      label(partCaption(next.item.part), 362, 502, 12, fg, 500, 158, 'right')
    }
    const slot = tab.target
    button(t('取消', 'Cancel'), 18, 531, 102, () => actions.tray(null))
    button(
      t('确认装入', 'Confirm placement'),
      128,
      531,
      246,
      slot && targets.includes(slot)
        ? () => actions.stockChange({ kind: 'take', id: item.item.id, slot })
        : null,
      true,
      slot ? t('确认装入 ', 'Place at ') + slot : t('确认装入', 'Confirm placement'),
    )
  }
}
