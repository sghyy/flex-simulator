import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

// Exercise camera ownership, object projection and transitions on the
// bundled empty display piece without loading an external recording.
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
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 150000 })
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const state = () => page.evaluate(() => {
    const { director: d, camera, view, frames, menu, playback } = flexDebug
    return { frames, environment: menu.environment, mode: d.mode, active: d.active, fallback: d.fallback,
      selected: d.selected, caption: d.caption, highlight: d.highlight, info: d.info,
      visible: playback.controlsVisible, playing: playback.current?.clock.playing,
      eye: camera.position.toArray(), target: view.controls.target.toArray(), zoom: camera.zoom,
      shift: camera.view?.enabled ? camera.view.offsetY : 0,
      time: playback.presentation.query?.getCurrentState().timeMs }
  })
  const stable = async name => {
    await page.evaluate(async shot => {
      let last = -1, unchanged = 0
      for (let i = 0; i < 110; i++) {
        await new Promise(requestAnimationFrame)
        if (last === flexDebug.frames) unchanged++
        else unchanged = 0
        if (unchanged >= 6) return
        last = flexDebug.frames
      }
      throw Error('Paused view did not settle at ' + shot)
    }, name)
    const snapshot = await state()
    log.push({ name, ...snapshot })
    if (out) await page.screenshot({ path: join(out, name + '.png') })
    return snapshot
  }
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6)
  const same = (a, b) => {
    assert.ok(near(a.eye, b.eye) && near(a.target, b.target) && Math.abs(a.zoom - b.zoom) < 1e-6 &&
      a.shift === b.shift,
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
    const {showcase}=await import('/tests/fixtures/showcase.ts')
    const {entry}=await p.library.importFile(new File([JSON.stringify(showcase.source)],showcase.filename))
    await p.previewEntry(entry.id,'simulate')
    if (!p.query) throw Error(p.error || flexDebug.menu.message)
    if (!p.controlsVisible || !flexDebug.director.active || p.current.clock.playing || p.current.clock.time !== 0)
      throw Error('External preview should open a paused director shot at zero')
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
  const before = await stable('01-showroom')
  assert.equal(before.environment, 'show')
  const times = await start()
  const automatic = await stable('01-director')
  assert.equal(automatic.mode, 'auto')
  assert.ok(automatic.active && !automatic.playing && !automatic.caption)
  await click('播放控制台')
  const modes = await page.evaluate(() => flexDebug.hud.regions()
    .map(r => r.title).filter(name => name.startsWith('播放机位')))
  assert.ok(modes.includes('播放机位 · 自动导演'))
  assert.ok(!modes.includes('播放机位 · 自由') && !modes.includes('播放机位 · 模块'))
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
  for (const [width, height] of [[390, 844], [844, 390], [3840, 2160], [1440, 900]]) {
    await page.setViewportSize({width, height})
    const screen = await stable('05-shot-' + width)
    assert.equal(screen.caption, gripper.caption)
    assert.ok(near(screen.target, gripper.target))
    assert.equal(screen.time, gripper.time)
  }
  await click('播放控制台')
  await click('播放机位 · 自动导演')
  same(automatic, await stable('06-auto'))
  await page.keyboard.press('h')
  const hidden = await stable('07-restored')
  same(before, hidden)
  assert.ok(!hidden.active && !hidden.info && !hidden.highlight && !hidden.caption && !hidden.visible)
  assert.equal(hidden.time, times.middle)
  await page.keyboard.press('h')
  const resumed = await stable('07-reopened')
  same(automatic, resumed)
  assert.equal(resumed.mode, 'auto')
  assert.ok(resumed.active && resumed.visible && !resumed.info && !resumed.highlight && !resumed.caption)
  await choose('robot')
  const robot = await stable('08-robot')
  assert.ok(robot.active)
  await page.mouse.move(260, 225)
  await page.mouse.down()
  await page.mouse.move(340, 292, {steps: 4})
  await page.mouse.up()
  await page.mouse.wheel(0, 120)
  await page.keyboard.press('2')
  const locked = await stable('09-protected')
  assert.ok(locked.active && locked.mode === 'robot')
  same(robot, locked)
  await choose('deck')
  await stable('10-deck')
  await page.evaluate(() => flexDebug.playback.close())
  const after = await stable('11-closed')
  assert.ok(!after.active && !after.caption && !after.highlight)
  same(before, after)
  await page.keyboard.press('e')
  await page.waitForFunction(() => flexDebug.menu.environment === 'lab' && !flexDebug.menu.switching &&
    !flexDebug.view.transitioning, undefined, { timeout: 70000 })
  const lab = await stable('12-laboratory')
  const labTimes = await start(true)
  const labStart = await stable('12-director')
  assert.ok(!labStart.caption && !labStart.highlight && labStart.time === 0 && labStart.active)
  assert.equal(labStart.mode, 'auto')
  await click('播放控制台')
  await click('播放机位 · 夹爪')
  for (const [key, ms] of [['parked', 0], ['start', labTimes.start], ['middle', labTimes.middle],
    ['end', labTimes.end], ['last', labTimes.last], ['rewound', 0]]) {
    if (key !== 'parked') await page.evaluate(ms => flexDebug.playback.jump(ms), ms)
    // Completion has a breathing green strip even with the clock stopped.
    // Check that feedback, then turn it off for the idle-frame assertion.
    if (key === 'last') {
      await page.waitForFunction(() => {
        const { machine, playback } = flexDebug
        const strip = machine.root.getObjectByName('R128_STATUS_LUMINOUS_CORE').material
        return playback.onboard.run()?.status === 'completed' &&
          strip.emissive.getHexString() === '23f153' && strip.emissiveIntensity < .35
      }, undefined, {timeout: 10000})
      await page.evaluate(() => flexDebug.machine.setStatusLights(false))
    }
    const shot = await stable('12-shot-' + key)
    if (key === 'last') await page.evaluate(() => flexDebug.machine.setStatusLights(true))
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
  await choose('target')
  assert.ok((await stable('13-laboratory-shot')).active)
  await page.keyboard.press('h')
  const operator = await stable('13-controls-hidden')
  same(lab, operator)
  assert.ok(!operator.active && !operator.visible)
  assert.equal(operator.time, labTimes.middle)
  await page.keyboard.press('h')
  const reentered = await stable('13-controls-restored')
  assert.ok(reentered.active && reentered.visible && reentered.mode === 'auto')
  assert.equal(reentered.time, labTimes.middle)
  await page.evaluate(() => flexDebug.playback.close())
  const restored = await stable('14-laboratory-reset')
  same(lab, restored)
  assert.ok(!restored.active && !restored.caption)
  // Two stationary, identical props. Select by recorded ID rather than by model.
  const moduleShots = await page.evaluate(async () => {
    const p = flexDebug.playback
    const scene = { robotType: 'Flex', metadata: { protocolName: 'Static camera test' },
      commands: ['D1', 'D3'].map(slotName => ({
        id: 'show-' + slotName, commandType: 'loadModule', status: 'succeeded',
        params: { model: 'magneticBlockV1', location: { slotName } }, result: { moduleId: 'block-' + slotName },
      })) }
    const file = new File([JSON.stringify(scene)], 'camera.json')
    const { entry } = await p.library.importFile(file)
    if (!await p.previewEntry(entry.id, 'simulate')) throw Error(flexDebug.menu.message)
    return p.query.moduleIds.map((id, i) => {
      const { x, y, z } = p.presentation.locate(id)
      return { id, ms: p.query.getAction(i + 1).startMs, expected: [x, y, z] }
    })
  })
  await click('播放控制台')
  await click('播放机位 · 模块')
  assert.equal(moduleShots.length, 2)
  for (const { id, ms, expected } of moduleShots) {
    await page.evaluate(ms => flexDebug.playback.jump(ms), ms)
    const shot = await stable('15-' + id)
    assert.equal(shot.mode, 'module')
    assert.equal(shot.selected, id)
    assert.ok(near(shot.target, expected))
  }
  await page.evaluate(() => flexDebug.playback.close())
  same(lab, await stable('16-restored'))
  assert.deepEqual(errors, [])
  if (out) await writeFile(join(out, 'camera-log.json'), JSON.stringify(log, null, 2))
  console.log('Director WebGL checks passed', log.map(r => r.name).join(', '))
} finally {
  await browser?.close()
  await server.close()
}
