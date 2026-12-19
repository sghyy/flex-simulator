import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

// The bundled empty display piece is sufficient to exercise every camera
// transition, object projection, interruption and lifecycle in the browser.
const out = process.env.FLEX_DIRECTOR_CAPTURE
if (out) await mkdir(out, { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 0, watch: null, hmr: false, open: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
  const errors = [], log = []
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
  page.on('console', e => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 180))
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 150000 })
  const state = () => page.evaluate(() => {
    const { director: d, camera, view, frames, menu, playback } = flexDebug
    return { frames, environment: menu.environment, mode: d.mode, active: d.active, fallback: d.fallback,
      selected: d.selected, caption: d.caption, highlight: d.highlight,
      eye: camera.position.toArray(), target: view.controls.target.toArray(), zoom: camera.zoom,
      time: playback.presentation.query?.getCurrentState().timeMs }
  })
  const stable = async name => {
    await page.evaluate(async () => {
      let last = -1, unchanged = 0
      for (let i = 0; i < 110; i++) {
        await new Promise(requestAnimationFrame)
        if (last === flexDebug.frames) unchanged++
        else unchanged = 0
        if (unchanged >= 6) return
        last = flexDebug.frames
      }
      throw Error('Paused view did not settle')
    })
    const snapshot = await state()
    log.push({ name, ...snapshot })
    if (out) await page.screenshot({ path: join(out, name + '.png') })
    return snapshot
  }
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6)
  const same = (a, b) => {
    assert.ok(near(a.eye, b.eye) && near(a.target, b.target) && Math.abs(a.zoom - b.zoom) < 1e-6,
      JSON.stringify({ a, b }))
  }
  const choose = mode => page.evaluate(m => flexDebug.director.choose(m), mode)
  const click = async title => {
    const at = await page.evaluate(name => flexDebug.hud.regions().find(r => r.title === name), title)
    assert.ok(at, 'Missing HUD action ' + title)
    await page.mouse.click(at.x, at.y)
  }
  const start = async (initial = false) => page.evaluate(async initial => {
    const { playback: p } = flexDebug
    await p.previewEntry('showcase', 'simulate')
    if (!p.query) throw Error(p.error || flexDebug.menu.message)
    p.showControls(true)
    const action = p.query.getAction(6)
    const events = p.query.eventsBetween(action.startMs, action.endMs)
    const from = events.find(e => e.kind === 'attach'), to = events.find(e => e.kind === 'release')
    if (!from || !to) throw Error('Display piece transfer missing')
    const middle = (from.startMs + to.startMs) / 2
    if (!initial) p.jump(middle)
    return { start: action.startMs, middle, end: action.endMs, last: p.query.durationMs }
  }, initial)
  const seek = ms => page.evaluate(t => {
    const { playback: p } = flexDebug
    p.jump(t)
    const { x, y, z } = p.presentation.locate('panel')
    return [x, y, z]
  }, ms)
  const times = await start()
  const before = await stable('01-free')
  assert.equal(before.environment, 'show')
  await click('播放控制台')
  await click('空间信息')
  await click('高亮目标')
  await click('播放机位 · 目标')
  const focused = await stable('02-display-piece')
  assert.ok(focused.active && focused.highlight && focused.selected === 'panel' && focused.caption)
  assert.equal(focused.time, times.middle)
  for (const [key, ms] of [['03-source', times.start], ['04-in-transit', times.middle]]) {
    const expected = await seek(ms)
    const view = await stable(key)
    assert.ok(near(view.target, expected), JSON.stringify({ view, expected }))
  }
  await click('播放控制台')
  await click('播放机位 · 夹爪')
  const gripper = await stable('05-instrument')
  assert.ok(gripper.selected && gripper.selected !== 'panel' && !gripper.fallback)
  for (const [width, height] of [[390, 844], [844, 390], [1440, 900]]) {
    await page.setViewportSize({width, height})
    const screen = await stable('05-shot-' + width)
    assert.equal(screen.caption, gripper.caption)
    assert.ok(near(screen.target, gripper.target))
    assert.equal(screen.time, gripper.time)
  }
  await choose('auto')
  await stable('06-auto')
  await choose('free')
  same(before, await stable('07-restored'))
  await choose('robot')
  const robot = await stable('08-robot')
  assert.ok(robot.active)
  await page.mouse.click(260, 225)
  const interrupted = await stable('09-interrupted')
  assert.equal(interrupted.active, false)
  same(before, interrupted)
  await choose('deck')
  await stable('10-deck')
  await page.evaluate(() => flexDebug.playback.close())
  const after = await stable('11-closed')
  assert.ok(!after.active && !after.caption && !after.highlight)
  same(before, after)
  await page.keyboard.press('e')
  await page.waitForFunction(() => flexDebug.menu.environment === 'lab' && !flexDebug.menu.switching &&
    !flexDebug.view.transitioning, undefined, { timeout: 70000 })
  const labTimes = await start(true)
  const lab = await stable('12-laboratory')
  assert.ok(!lab.caption && !lab.highlight && lab.time === 0)
  await click('播放控制台')
  await click('播放机位 · 夹爪')
  for (const [key, ms] of [['parked', 0], ['start', labTimes.start], ['middle', labTimes.middle],
    ['end', labTimes.end], ['last', labTimes.last], ['rewound', 0]]) {
    if (key !== 'parked') await page.evaluate(ms => flexDebug.playback.jump(ms), ms)
    const shot = await stable('12-shot-' + key)
    assert.equal(shot.time, ms)
    assert.equal(shot.mode, 'gripper')
    const blocked = await page.evaluate(() => {
      const { machine, camera } = flexDebug
      const hits = []
      for (const x of [-.12, 0, .12]) for (const y of [-.12, 0, .12]) {
        if (machine.blockedDisplay(x, y, camera) || machine.pick(x, y, camera, false)?.screen) hits.push([x, y])
      }
      return hits
    })
    assert.deepEqual(blocked, [], key + ' · screen overlaps the tracked subject')
  }
  await seek(labTimes.middle)
  await choose('free')
  await stable('12-lab-at-middle')
  await choose('target')
  assert.ok((await stable('13-laboratory-shot')).active)
  await page.keyboard.press('h')
  same(lab, await stable('13-controls-hidden'))
  await page.keyboard.press('h')
  await choose('target')
  assert.ok((await stable('13-controls-restored')).active)
  await page.evaluate(() => flexDebug.playback.close())
  const restored = await stable('14-laboratory-reset')
  same(lab, restored)
  assert.ok(!restored.active && !restored.caption)
  assert.deepEqual(errors, [])
  if (out) await writeFile(join(out, 'camera-log.json'), JSON.stringify(log, null, 2))
  console.log('Director WebGL checks passed', log.map(r => r.name).join(', '))
} finally {
  await browser?.close()
  await server.close()
}
