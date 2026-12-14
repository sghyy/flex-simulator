import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layouts } from '../src/bench/layout.ts'
import { sample } from '../src/bench/stock.ts'
import { setLocale } from '../src/i18n.ts'
import { drawWorkbenchMap } from '../src/ui/workbenchMap.ts'
import { worktopGeometry } from '../src/world/worktop.ts'

function draw(room, stock, lang) {
  setLocale(lang)
  const boxes = [], labels = [], buttons = [], outline = []
  const noop = () => {}
  const ui = {
    left: 18, right: 374, w: 356, dark: room === 'show',
    fill: '#eeeeee', muted: '#556677',
    ctx: {
      save: noop, restore: noop, closePath: noop, stroke: noop, fill: noop, setLineDash: noop,
      beginPath: noop, moveTo: noop, lineTo: (x, y) => outline.push({ x, y }),
    },
    box: (x, y, w, h, r, color, border) => boxes.push({ x, y, w, h, color, border }),
    text: (s, x, y) => labels.push({ s, x, y }),
    add: (title, x, y, w, h, click) => buttons.push({ title, click }),
  }
  let opened = 0
  drawWorkbenchMap(ui, 0, { environment: room, stock }, () => opened++)
  assert.equal(opened, 0)
  assert.equal(buttons.length, 1)
  assert.equal(buttons[0].title, lang === 'zh-CN' ? '查看三维台面' : 'View 3D workbench')
  buttons[0].click()
  assert.equal(opened, 1)
  for (const { x, y, w, h } of boxes) {
    assert.ok(x >= ui.left && x + w <= ui.right && y > 96 && y + h < 558)
  }
  for (const { x, y } of labels) assert.ok(x > ui.left - 1 && x <= ui.right && y > 96 && y < 558)
  return { boxes, outline, labels: labels.map(({ s }) => s) }
}

for (const room of ['lab', 'show']) {
  test(room + ' worktop, zones and places share a uniform 2D scale with the front at the bottom', () => {
    const { boxes, outline, labels } = draw(room, [], 'zh-CN')
    const geometry = worktopGeometry(room === 'show')
    geometry.computeBoundingBox()
    const { min, max } = geometry.boundingBox
    geometry.dispose()
    const left = Math.min(...outline.map((p) => p.x))
    const right = Math.max(...outline.map((p) => p.x))
    const rear = Math.min(...outline.map((p) => p.y))
    const front = Math.max(...outline.map((p) => p.y))
    const scale = (right - left) / ((max.x - min.x) * 1000)
    const near = (a, b) => Math.abs(a - b) < 0.01
    assert.ok(near(front - rear, (max.y - min.y) * 1000 * scale))
    assert.ok(labels.includes('Flex') && labels.includes('台前'))
    assert.equal(labels.includes('外设区'), room === 'lab')
    const { spots, ...zones } = layouts[room]
    for (const area of [...Object.values(zones), ...spots]) {
      const x = left + (area.x - min.x * 1000) * scale
      const y = rear + (area.z + max.y * 1000) * scale
      assert.ok(boxes.some((b) => near(b.w, area.w * scale) && near(b.h, area.h * scale) &&
        near(b.x + b.w / 2, x) && near(b.y + b.h / 2, y)), JSON.stringify(area))
    }
  })
}

test('map is read-only and distinguishes occupied spots from unshown stock across rooms', () => {
  const { stock } = sample()
  const before = structuredClone(stock)
  for (const room of ['show', 'lab']) {
    const n = layouts[room].spots.length
    const empty = draw(room, [], 'en-US')
    const full = draw(room, stock, 'en-US')
    const filled = (drawing) => drawing.boxes.filter((b) => b.color && b.color === b.border)
    assert.equal(filled(empty).length, 0)
    assert.equal(filled(full).length, n)
    assert.ok(full.labels.includes('Occupied ' + n + ' / ' + n))
    assert.ok(full.labels.includes('Not on display ' + (stock.length - n)))
    assert.deepEqual(stock, before)
  }
})
