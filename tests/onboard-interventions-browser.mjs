import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_INTERVENTION_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5463, open: false, watch: null, hmr: false },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  for (const zh of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1024, height: 600 } })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('**/interventions', route =>
      route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"></body>' }))
    await page.goto(server.resolvedUrls.local[0] + 'interventions')
    const read = (fn, arg) => page.evaluate(fn, arg)
    await read(async zh => {
      const { createScreen } = await import('/src/flex/display/screen.ts')
      const { loadDisplayFonts } = await import('/src/flex/display/displayFonts.ts')
      const { showcase } = await import('/src/flex/playback/showcase.ts')
      const { makeRecording } = await import('/src/flex/playback/timeline.ts')
      const { replayQuery } = await import('/src/flex/playback/query.ts')
      const { interventionReader } = await import('/src/flex/playback/interventions.ts')
      // Offline panel only. The empty display prop moves away and back between two requests.
      const move = newLocation => ({
        commandType: 'moveLabware',
        params: { labwareId: 'panel', strategy: 'manualMoveWithPause', newLocation }, result: {},
      })
      const movie = makeRecording({ commands: [
        showcase.source.commands[0],
        { commandType: 'waitForDuration', params: { seconds: 3600, message: 'Intermission' }, result: {} },
        { commandType: 'waitForResume', params: { message: 'Showcase · 展示' }, result: {} },
        move({ slotName: 'A3' }), move({ slotName: 'D2' }), move('offDeck'),
        { commandType: 'pause', params: {}, result: {} },
      ] })
      const query = replayQuery(movie, () => 0)
      const interpret = interventionReader(movie)
      const state = { count: 0, cancels: 0 }
      await loadDisplayFonts()
      const lcd = createScreen(() => {})
      document.body.appendChild(lcd.canvas)
      lcd.setLanguage(zh ? 'zh-CN' : 'en-US')
      const ctx = lcd.canvas.getContext('2d')
      const labels = []
      const original = ctx.fillText.bind(ctx)
      ctx.fillText = (s, ...args) => { labels.push(s); original(s, ...args) }
      const run = {
        id: 'a', title: 'Flex · Motion Showcase', total: movie.cues.length,
        percent: 0, actionAt: query.getAction,
      }
      function set(step, now = 0, paint = true) {
        const cue = movie.cues[step - 1]
        if (!cue || cue.issue) throw Error(cue?.issue ?? 'Missing frame')
        Object.assign(run, {
          step, status: cue.pause ? 'waiting' : 'running', elapsedMs: cue.start,
          intervention: interpret(cue.pause ? cue : undefined, now),
          delay: query.getAction(step)?.delay,
        })
        if (paint) lcd.refreshProtocol()
      }
      set(2)
      const port = {
        list: () => [],
        run: () => state.cancels ? undefined : run,
        toggle: () => {
          state.count++
          run.status = run.status === 'running' ? 'paused' : 'running'
          run.intervention = undefined
          lcd.refreshProtocol()
        },
        cancel: async () => { state.cancels++; lcd.refreshProtocol(); return true },
      }
      lcd.bindPlayback(port)
      window.panel = { lcd, state, labels, run, set, paints: 0 }
      lcd.onPaint(() => panel.paints++)
    }, zh)

    const t = (en, cn) => zh ? cn : en
    const tap = (x, y, key) => read(([a, b, k]) => panel.lcd.tap(a, b, false, k), [x, y, key])
    const key = () => read(() => panel.lcd.pressKey)
    const words = () => read(() => {
      panel.labels.length = 0
      panel.lcd.refreshProtocol()
      return panel.labels
    })
    const count = () => read(() => panel.state.count)
    const shown = async (...strings) => {
      const text = await words()
      for (const s of strings) assert.ok(text.includes(s), s + ' missing from ' + JSON.stringify(text))
    }
    const snap = async name => {
      if (!out) return
      const data = await read(() => panel.lcd.canvas.toDataURL())
      const filename = 'intervention-' + (zh ? 'zh-' : 'en-') + name + '.png'
      writeFileSync(resolve(out, filename), Buffer.from(data.split(',')[1], 'base64'))
    }
    const confirm = t('Confirm and resume', '确认并继续')
    const delay = t('Pausing for 3600 seconds. Intermission', '暂停3600s。Intermission')
    await shown(delay)
    assert.doesNotMatch((await words()).join(' '), /skip|跳过|确认并继续|confirm and resume/i)
    await snap('duration')
    await tap(624, 276)
    await shown(t('Paused', '已暂停'), delay)
    await tap(512, 536)
    await shown(delay, '3', '4', 'Showcase · 展示')
    await snap('sequence')
    await read(() => { panel.set(3, 1000); panel.lcd.scroll(200) })
    const paused = await key()
    await shown(confirm, 'Showcase · 展示', '00:00:00')
    await read(() => { panel.set(3, 66250); panel.lcd.swipe(-101); panel.lcd.scroll(600) })
    await tap(934, 82, 'obsolete')
    await tap(624, 276)
    await tap(512, 536)
    assert.equal(await key(), paused)
    assert.equal(await count(), 1)
    await shown('00:01:05')
    await snap('pause')
    await tap(512, 494, paused)
    assert.equal(await count(), 2)
    await read(() => { panel.set(4); panel.set(4,2000) })
    const a = await key()
    const move = t('Move Labware', '移动实验耗材')
    await shown(confirm, move, 'D2', 'A3', 'Display panel · 展示件')
    await snap('move')
    const image = () => read(() => panel.lcd.canvas.toDataURL())
    const start = await image()
    const paints = await read(() => panel.paints)
    await page.waitForFunction(n => panel.paints > n, paints, {timeout:2000})
    await read(() => panel.set(4,3500))
    assert.notEqual(await image(),start)
    assert.equal(await key(),a)
    await snap('move-mid')
    await read(() => panel.set(4,5000))
    assert.notEqual(await image(),start)
    assert.equal(await key(),a)
    await snap('move-end')
    await read(() => panel.set(4,9000))
    assert.equal(await image(),start)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await read(() => panel.set(4,9100))
    const still = await image()
    await read(() => panel.set(4,10500))
    assert.equal(await image(),still)
    await snap('move-reduced')
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    // A timer refresh can be later than the underlying state change.
    await read(() => panel.set(5, 0, false))
    await tap(512, 494, a)
    assert.equal(await count(), 2)
    await shown(confirm, move, 'A3', 'D2')
    const b = await key()
    assert.notEqual(a, b)
    await tap(512, 494, a)
    assert.equal(await count(), 2)
    await tap(512, 494, b)
    assert.equal(await count(), 3)
    await read(() => { panel.set(6); panel.set(6,2000) })
    await shown(t('Off deck', '甲板外'))
    await snap('offdeck')
    // An old cancellation cannot close a different waiting step, even before its first paint.
    await tap(870, 94)
    await shown(t('Cancel run?', '取消运行？'))
    const dialogPaints = await read(() => panel.paints)
    await page.waitForTimeout(155)
    assert.equal(await read(() => panel.paints),dialogPaints)
    await read(() => panel.set(7, 0, false))
    await tap(680, 482)
    assert.equal(await read(() => panel.state.cancels), 0)
    await shown(t('Pausing protocol', '暂停协议'))
    await read(() => {
      panel.run.intervention = { ...panel.run.intervention, message: 'Long note · 备注 '.repeat(20) }
      panel.lcd.refreshProtocol()
      panel.lcd.scroll(120)
    })
    await shown(confirm)
    assert.ok((await words()).some(line => line.endsWith('...')))
    // The historical corpus has no stacker examples. Exercise these two display states directly.
    for (const kind of ['fill', 'empty']) {
      await read(kind => {
        panel.run.intervention = {
          step: 7, kind, name: 'Display panel', slot: 'A4', count: 1, message: 'Showcase', waitedMs: 0,
        }
        panel.lcd.refreshProtocol()
      }, kind)
      await shown(confirm, 'A4', '1 × Display panel', 'Showcase',
        kind === 'fill' ? t('Refill Stacker', '补充堆栈') : t('Empty Stacker', '清空堆栈'))
      await snap(kind)
    }
    await tap(870, 94)
    await shown(t('Cancel run?', '取消运行？'))
    await tap(340, 482)
    await shown(confirm)
    assert.equal(await count(), 3)
    await tap(870, 94)
    await tap(680, 482)
    await shown(t('Run canceled', '运行已取消'))
    assert.deepEqual(await read(() => panel.state), { count: 3, cancels: 1 })
    assert.deepEqual(errors, [])
    await read(()=>panel.lcd.dispose())
    await page.close()
  }
  console.log('PASS bilingual LCD waits, intervention messages, consecutive moves, stale taps, stacker and cancel')
} finally {
  await browser?.close()
  await server.close()
}
