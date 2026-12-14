import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5432, open: false, hmr: false, watch: null },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  const models = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' || /GL_INVALID|INVALID_OPERATION|Program Info Log/.test(msg.text()))
      errors.push(msg.text().slice(0, 400))
  })
  page.on('request', (r) => {
    if (r.url().endsWith('.glb')) models.push(r.url().split('/').at(-1))
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 90000 })
  const startup = [...models]
  const stats = await page.evaluate(async () => {
    const { machine, renderer, graphics, warmup } = window.flexDebug
    const { prepareInstallMotion } = await import('/src/flex/visual/installMotion.ts')
    const before = renderer.info.programs.length
    const state = JSON.stringify(window.flexDebug.state)
    const root = machine.root.children.map((group) => group.uuid)
    const timings = []
    for (const name of ['head1000', 'head1000', 'head200', 'grip', 'single50', 'eight1000', 'bridge96']) {
      const t = performance.now()
      await machine.instrumentPreview(name)
      timings.push([name, +(performance.now() - t).toFixed(1)])
    }
    for (const [part, slot] of [
      ['temperature', 'A1'],
      ['cycler', 'B1'],
      ['stacker', 'A3'],
      ['reader', 'B3'],
    ]) {
      const t = performance.now()
      const motion = await prepareInstallMotion(machine, slot, part)
      timings.push([part, +(performance.now() - t).toFixed(1)])
      motion.dispose()
    }
    return {
      warmup,
      interactiveMs: performance.getEntriesByName('flex:interactive')[0]?.startTime,
      timings,
      quality: graphics.getEffectiveSettings(),
      newPrograms: renderer.info.programs.length - before,
      memory: renderer.info.memory,
      gl: renderer.getContext().getError(),
      stable:
        JSON.stringify(window.flexDebug.state) === state &&
        root.join() === machine.root.children.map((group) => group.uuid).join(),
    }
  })
  console.log(JSON.stringify(stats))
  assert.deepEqual(errors, [])
  assert.deepEqual(stats.warmup.failed, [])
  assert.equal(stats.gl, 0)
  assert.equal(stats.stable, true)
  for (const asset of ['head200', 'head1000', 'bridge96', 'racks96', 'mod-hub', 'mod-vacuum', 'mod-hepa'])
    assert.ok(startup.includes(asset + '.glb'), asset)
  assert.ok(!startup.some((file) => /^(ware|tip)-/.test(file)))
  assert.deepEqual(models, startup)
  assert.equal(stats.newPrograms, 0)
} finally {
  await browser?.close()
  await server.close()
}
