import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenTap, screenPosition } from './screen-touch.mjs'

const out = process.env.FLEX_PROTOCOL_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5419, strictPort: true, open: false, watch: null, hmr: false },
})
await server.listen()
let browser, p
const errors = []
const capture = async (name) => {
  if (!out) return
  const lcd = await p.evaluate(() => flexDebug.machine.screen.canvas.toDataURL())
  writeFileSync(resolve(out, name + '.png'), Buffer.from(lcd.split(',')[1], 'base64'))
  await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 92 })
}
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  p = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 160))
  })
  await p.goto(server.resolvedUrls.local[0])
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  const wait = async (fn) => p.waitForFunction(fn, undefined, { timeout: 65000 })
  const settle = async () =>
    p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))))
  const view = () => p.evaluate(() => flexDebug.protocol.read())
  const tap = async (x, y, name) => {
    await screenTap(p, x, y)
    await settle()
    if (name) await capture(name)
    console.log(
      x,
      y,
      await p.evaluate(() =>
        [
          JSON.parse(flexDebug.machine.screen.pressKey).slice(0, 2),
          flexDebug.protocol.read().phase,
          flexDebug.protocol.read().index,
          flexDebug.protocol.read().message,
        ].join(' '),
      ),
    )
  }
  if (await p.evaluate(() => flexDebug.menu.environment === 'show')) await p.keyboard.press('e')
  await wait(
    () => flexDebug.menu.environment === 'lab' && !flexDebug.menu.switching && !flexDebug.view.transitioning,
  )
  await p.keyboard.press('4')
  await wait(() => !flexDebug.view.transitioning && flexDebug.guide.reach().readable)
  await settle()
  const points = [
    [345, 55],
    [360, 250],
    [891, 82],
    [880, 62],
    [650, 65],
    [680, 500],
    [934, 82],
    [624, 276],
    [400, 276],
    [340, 500],
    [512, 300],
    [120, 450],
    [580, 450],
    [830, 230],
  ]
  const coords = {}
  for (const [x, y] of points) coords[x + ',' + y] = await screenPosition(p, x, y)
  if (out) writeFileSync(resolve(out, 'coords.json'), JSON.stringify(coords))
  await capture('00-home')
  await tap(345, 55, '01-list')
  await tap(360, 250, '02-info')
  await tap(891, 82, '03-parameters')
  await tap(880, 62)
  await wait(() => !flexDebug.protocol.read().busy)
  assert.equal((await view()).phase, 'setup')
  await capture('04-setup')
  await tap(650, 65, '05-preview')
  await tap(680, 500)
  await wait(() => !flexDebug.protocol.read().busy)
  const prepared = await view()
  assert.ok(prepared.ready, prepared.message)
  assert.equal(prepared.rows.filter((r) => !r.match).length, 0)
  await capture('06-ready')
  // Compare rendered node deltas in metres against the shared rig pose on
  // every browser frame. A command log alone cannot detect a GLB snap.
  await p.evaluate(() => {
    const { machine, flex, protocol } = flexDebug
    const carriage = machine.anchors.get('extension').parent
    const slides = ['left', 'right'].map((side) => machine.anchors.get(side).parent)
    const lift = () => machine.installed.get(flex.gripper.id).children.find((c) => c.name === 'zLift')
    const deltas = () => {
      const pose = flex.engine.devices.pose
      return [
        carriage.position.x * 1000 - pose.x,
        -carriage.parent.position.z * 1000 - pose.y,
        slides[0].position.y * 1000 - pose.left,
        slides[1].position.y * 1000 - pose.right,
        lift().position.y * 1000 - pose.extension,
      ]
    }
    const rest = deltas()
    const stats = { samples: 0, maxErrorMm: 0, byKind: {}, firstMismatch: null }
    window.motionReview = stats
    const frame = () => {
      const live = protocol.read()
      const kind = flex.engine.progress?.kind ?? live.phase
      const errors = deltas().map((x, i) => Math.abs(x - rest[i]))
      stats.samples++
      stats.byKind[kind] = (stats.byKind[kind] ?? 0) + 1
      stats.maxErrorMm = Math.max(stats.maxErrorMm, ...errors)
      if (!(stats.maxErrorMm < 0.001) && !stats.firstMismatch)
        stats.firstMismatch = { kind, index: live.index, errors }
      if (!live.history.length) requestAnimationFrame(frame)
    }
    frame()
  })
  await tap(934, 82, '07-unconfirmed')
  await tap(680, 500, '08-attachment')
  await tap(680, 500, '09-running')
  assert.equal((await view()).phase, 'running')
  await tap(624, 276, '10-paused')
  const frozen = await view()
  assert.equal(frozen.phase, 'paused')
  await tap(400, 276, '11-cancel')
  await tap(340, 500)
  assert.equal((await view()).elapsedMs, frozen.elapsedMs)
  await p.evaluate(() => {
    flexDebug.flex.engine.clock.speed = 100
  })
  await tap(624, 276)
  for (let i = 0; i < 4; i++) {
    await wait(() => ['waiting', 'failed', 'stopped', 'completed'].includes(flexDebug.protocol.read().phase))
    const current = await view()
    assert.equal(current.phase, 'waiting', current.message + ' at ' + current.index)
    await capture('12-wait-' + i)
    await tap(624, 276)
  }
  await wait(() => flexDebug.protocol.read().history.length > 0)
  const result = await view()
  assert.equal(result.phase, 'completed', result.message)
  assert.equal(result.history[0].completed, result.steps.length)
  assert.equal(result.history[0].runId, prepared.runId)
  assert.equal(result.history.length, 1)
  const audit = await p.evaluate(() => {
    const { machine, flex, state } = flexDebug
    const steps = flex.runSession.history.map((r) => [r.command.key, r.status, r.startedMs, r.endedMs])
    return {
      steps,
      models: machine.installed.size,
      motion: window.motionReview,
      match:
        state === flex.assembly &&
        Object.values(state).every((item) => machine.installed.get(item.id)?.name === item.part),
    }
  })
  assert.equal(audit.match, true)
  assert.ok(audit.motion.samples > 0 && audit.motion.maxErrorMm < 0.001, JSON.stringify(audit.motion))
  assert.deepEqual(
    audit.steps.map((r) => r[0]),
    result.steps.map((s) => s.key),
  )
  if (out)
    writeFileSync(
      resolve(out, 'audit.json'),
      JSON.stringify({ audit, history: result.history, errors }, null, 2),
    )
  await capture('13-completed')
  await tap(512, 300, '14-summary')
  await tap(120, 450, '15-reset')
  await tap(680, 500, '16-recent')
  assert.equal((await view()).phase, 'idle')
  assert.equal((await view()).hasTips, false)
  // Open the most recent card, change both supported settings on the glass.
  await tap(220, 310)
  await tap(891, 82)
  const point = await screenPosition(p, 512, 350)
  await p.mouse.move(point.x, point.y)
  await p.mouse.wheel(0, 5000)
  await settle()
  await capture('17-choices')
  await tap(905, 375)
  assert.equal((await view()).params.find((r) => r.key === 'plate_reader').value, false)
  await tap(885, 506)
  await tap(586, 500)
  await tap(586, 179)
  await tap(900, 65)
  assert.equal((await view()).params.find((r) => r.key === 'reps').value, 1)
  await tap(880, 62)
  await wait(() => !flexDebug.protocol.read().busy)
  const alt = await view()
  assert.equal(alt.phase, 'setup')
  assert.equal(alt.steps.length, 42)
  assert.notEqual(alt.runId, result.runId)
  assert.ok(alt.rows.some((r) => r.slot === 'A3' && !r.match && !r.part))
  await tap(650, 65, '18-change')
  await tap(680, 500)
  await wait(() => !flexDebug.protocol.read().busy)
  assert.ok((await view()).ready)
  assert.equal(await p.evaluate(() => flexDebug.flex.assembly.A3), undefined)
  // Undo restores the last layout and invalidates play permission.
  await tap(650, 65)
  await wait(() => !flexDebug.protocol.read().busy)
  assert.equal((await view()).ready, false)
  assert.equal(await p.evaluate(() => flexDebug.flex.assembly.A3.part), 'reader')
  await tap(650, 65)
  await tap(680, 500)
  await wait(() => !flexDebug.protocol.read().busy)
  await tap(934, 82)
  await tap(680, 500)
  await tap(680, 500)
  await wait(() => flexDebug.protocol.read().history.length === 2)
  const second = await view()
  assert.equal(second.phase, 'completed', second.message)
  assert.deepEqual(second.history[1], result.history[0])
  assert.equal(second.history[0].completed, 42)
  await tap(512, 300, '19-alt-summary')
  await tap(580, 450)
  await tap(680, 500, '20-again')
  assert.equal((await view()).steps.length, 42)
  await tap(880, 62)
  await wait(() => !flexDebug.protocol.read().busy)
  assert.ok((await view()).ready)
  await p.evaluate(() => {
    flexDebug.flex.engine.clock.speed = 2
  })
  await tap(934, 82)
  await tap(680, 500)
  await tap(680, 500)
  await tap(400, 276)
  assert.equal((await view()).phase, 'paused')
  await tap(680, 500, '21-stopped')
  await wait(() => flexDebug.protocol.read().history.length === 3)
  const last = await view()
  assert.equal(last.phase, 'stopped')
  assert.equal(new Set(last.history.map((r) => r.runId)).size, 3)
  assert.equal(await p.evaluate(() => flexDebug.flex.engine.reserved), false)
  if (out) writeFileSync(resolve(out, 'rerun.json'), JSON.stringify(last.history, null, 2))
  await tap(512, 300, '22-stop-summary')
  await p.waitForTimeout(1500)
  const frames = await p.evaluate(() => flexDebug.frames)
  await p.waitForTimeout(1300)
  const extra = await p.evaluate(() => flexDebug.frames)
  console.log('idle frames', extra - frames)
  assert.ok(extra - frames < 6)
  assert.deepEqual(errors, [])
  console.log('PASS', result.history)
} catch (e) {
  if (p) {
    await capture('failure').catch(() => {})
    console.error(
      await p
        .evaluate(() => {
          const v = window.flexDebug?.protocol.read()
          return v
            ? [
                v.phase,
                v.message,
                v.index,
                flexDebug.flex.runSession?.failure?.stack,
                flexDebug.machine.screen.pressKey.slice(0, 195),
              ]
            : null
        })
        .catch(() => {}),
    )
  }
  throw e
} finally {
  await browser?.close()
  await server.close()
}
