import { networkOnly } from './support/network-only.mjs'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenTap } from './screen-touch.mjs'

const out = process.env.FLEX_SETUP_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5395, open: false, watch: null, hmr: false },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const p = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 180))
  })
  await networkOnly(p)
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const read = (fn, arg) => p.evaluate(fn, arg)
  const idle = async () => {
    await p.waitForFunction(
      () => !flexDebug.menu.switching && !flexDebug.menu.busy && !flexDebug.view.transitioning,
      undefined,
      { timeout: 90000 },
    )
    await read(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))))
  }
  const click = async (title) => {
    const region = await read((value) => flexDebug.hud.regions().find(r => r.title === value), title)
    assert.ok(region, 'Missing settings control: ' + title)
    await p.mouse.click(region.x, region.y)
    await idle()
  }
  async function compare() {
    await click('设置')
    await click('配置比较')
    assert.equal(await read(() => flexDebug.menu.settingsPage), 'compare')
  }
  const mode = async (name) => {
    if (await read(() => !!flexDebug.menu.settingsPage)) await p.keyboard.press('Escape')
    await read((e) => flexDebug.actions.environment(e), name)
    await idle()
    if (name === 'lab') {
      await p.keyboard.press('4')
      await idle()
    }
  }
  const tap = async (x, y) => {
    const overlay = await read(() => flexDebug.menu.settingsPage === 'compare')
    if (overlay) {
      const { width, height } = p.viewportSize()
      const scale = Math.min(.85, (width - 20) / 1024, (height - 20) / 600)
      await p.mouse.click(width / 2 + (x - 512) * scale, height / 2 + (y - 300) * scale)
    } else await screenTap(p, x, y)
    await idle()
  }
  const status = () => read(() => flexDebug.actions.comparison.read().message)
  const capture = async (name) => {
    if (!out) return
    await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 94 })
  }
  const state = async () => {
    const { same, visual, snapshot } = await read(() => {
      const { menu, state, device, machine } = flexDebug
      return {
        same: state === device.assembly,
        visual:
          machine.installed.size === Object.keys(state).length &&
          Object.values(state).every(({ id, part }) => machine.installed.get(id)?.name === part),
        snapshot: { state, stock: menu.stock },
      }
    })
    assert.ok(same && visual, 'App, devices and mounted meshes must agree')
    return snapshot
  }
  await mode('show')
  // This scenario exercises replacing a populated setup and retaining C2.
  assert.equal(await read(() => flexDebug.menu.canUndo), false)
  await read(() => flexDebug.actions.preset('showcase'))
  await idle()
  const initial = await state()
  assert.equal(initial.state.C1, undefined)
  const profiles = () => read(() => flexDebug.actions.comparison.read().profiles.map((r) => r.id))
  const comparison = () => read(() => flexDebug.actions.comparison.read())
  assert.deepEqual(await profiles(), ['current'])
  assert.equal((await comparison()).matched, true)
  await read(() => flexDebug.actions.file('save'))
  await mode('lab')
  await compare()
  assert.deepEqual(await profiles(), ['current', 'saved'])
  assert.equal((await comparison()).selected, 'current')
  assert.equal((await comparison()).matched, true)
  await tap(850, 554)
  assert.equal((await comparison()).ready, true)
  assert.deepEqual(await state(), initial)
  await read(() => flexDebug.actions.setRunTarget({ scope: 'dependencies', positions: { C1: 'temperature' } }))
  assert.deepEqual(await profiles(), ['current', 'saved', 'run'])
  assert.equal((await comparison()).selected, 'run')
  assert.equal((await comparison()).ready, false)
  await capture('01-verify')
  const before = await status()
  await tap(850, 554)
  assert.notEqual(await status(), before, 'Check must give feedback')
  assert.deepEqual(await state(), initial)
  assert.equal(await read(() => flexDebug.menu.canUndo), true)
  await tap(882, 156)
  await capture('02-preview')
  assert.deepEqual(await state(), initial)
  await tap(850, 554)
  const single = await state()
  assert.equal((await comparison()).ready, true)
  assert.equal(single.state.C1.part, 'temperature')
  for (const [slot, item] of Object.entries(initial.state)) assert.deepEqual(single.state[slot], item)
  assert.deepEqual(single.stock, initial.stock)
  await capture('03-ready')
  await tap(580, 554)
  assert.equal((await comparison()).ready, false)
  assert.deepEqual(await state(), initial)
  await tap(270, 156)
  await capture('04-targets')
  await tap(500, 220)
  assert.equal((await comparison()).selected, 'current')
  assert.equal((await comparison()).matched, true)
  await read(async () => {
    const { change } = await import('/src/flex/runtime/assembly.ts')
    const { hardwareRequirements } = await import('/src/flex/runtime/runSetup.ts')
    const target = hardwareRequirements(change({}, { kind: 'preset', name: 'full' }))
    flexDebug.actions.setRunTarget(target)
  })
  assert.equal((await comparison()).strategy, 'verify')
  await tap(882, 156)
  await tap(252, 554)
  await tap(76, 554)
  await tap(850, 554)
  await capture('05-consent')
  assert.deepEqual(await state(), initial)
  await tap(348, 390)
  assert.deepEqual(await state(), initial)
  await tap(850, 554)
  await tap(676, 390)
  const full = await state()
  assert.equal(full.state.B1.part, 'cycler')
  assert.equal(full.state.left.part, 'head1000')
  assert.equal(full.state.D1.part, 'trash')
  assert.equal(full.state.C2.id, initial.state.C2.id)
  assert.deepEqual(full.stock, initial.stock)
  await capture('06-full')
  await tap(580, 554)
  assert.deepEqual(await state(), initial)
  // Fix layout outside preparation and return. Verify reports ready without replacing IDs.
  await tap(672, 156)
  await mode('show')
  await read(() => flexDebug.actions.preset('full'))
  await idle()
  const manual = await state()
  await mode('lab')
  await compare()
  await capture('07-manual')
  assert.equal((await comparison()).ready, false)
  await tap(850, 554)
  assert.equal((await comparison()).ready, true)
  assert.deepEqual(await state(), manual)
  await tap(270, 156)
  await tap(500, 220)
  const live = await comparison()
  assert.equal(live.selected, 'current')
  assert.equal(live.matched, true)
  assert.ok(live.rows.some((r) => r.actual.includes('USB') && r.actual === r.required))
  await tap(270, 156)
  await tap(500, 284)
  assert.equal((await comparison()).selected, 'saved')
  assert.equal((await comparison()).ready, false)
  await tap(882, 156)
  await tap(850, 554)
  await tap(676, 390)
  const saved = await state()
  assert.equal(saved.state.left.part, initial.state.left.part)
  assert.equal(saved.state.B1, undefined, 'Saved target must not install stored racks')
  assert.equal(saved.state.C1, undefined)
  await tap(580, 554)
  assert.deepEqual(await state(), manual)
  // An application can publish the requirement without applying it.
  await read(() => {
    const { machine, actions } = flexDebug
    machine.screen.setLanguage('en-US')
    actions.setRunTarget({ positions: { left: 'single50', B1: 'cycler' }, usbPorts: { B1: 4 } })
  })
  await capture('08-custom')
  await tap(850, 554)
  assert.deepEqual(await state(), manual)
  await tap(882, 156)
  await tap(850, 554)
  await tap(676, 390)
  const custom = await state()
  assert.equal(custom.state.B1.id, manual.state.B1.id)
  assert.equal(custom.state.B1.usbPort, 4)
  assert.equal(custom.state.left.part, 'single50')
  await capture('09-custom-ready')
  await tap(580, 554)
  assert.deepEqual(await state(), manual)
  // Fail both before and after the model swap. Neither failure may change
  // the committed device identity, assembly history, or persisted snapshot.
  const identity = () => read(() => {
    const { device, menu } = flexDebug
    return [device.revision, device.session, menu.canUndo, menu.canRedo, localStorage.getItem('flex-simulator.10.1.0.layout')]
  })
  const beforeFailure = await identity()
  for (const failure of ['load', 'projection']) {
    await read(failure => {
      window.savedPrepare = flexDebug.machine.prepareAssembly
      window.failedLoads = 0
      flexDebug.machine.prepareAssembly = async layout => {
        if (failure === 'load') {
          window.failedLoads++
          return false
        }
        const project = await window.savedPrepare(layout)
        return () => {
          project()
          window.failedLoads++
          throw Error('test: interrupted projection')
        }
      }
    }, failure)
    try {
      await tap(850, 554)
      await tap(676, 390)
      assert.equal(await read(() => window.failedLoads), 1, failure)
      assert.equal((await comparison()).ready, false)
      assert.deepEqual(await state(), manual)
      assert.deepEqual(await identity(), beforeFailure)
    } finally {
      await read(() => {
        flexDebug.machine.prepareAssembly = window.savedPrepare
        delete window.savedPrepare
        delete window.failedLoads
      })
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS: external comparison and physical screen taps, verify, preview, replace, undo, consumable consent, saved and custom targets, manual recheck, loader and projection rollback, mesh identity',
  )
} finally {
  await browser?.close()
  await server.close()
}
