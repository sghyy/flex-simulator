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
  await p.goto(server.resolvedUrls.local[0])
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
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
    const overlay = await read(() => flexDebug.hud.regions().find(r => r.title === '关闭配置比较'))
    if (overlay) {
      const { width, height } = p.viewportSize()
      const scale = (overlay.x - width / 2) / (956 - 512)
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
      const { menu, state, flex, machine } = flexDebug
      return {
        same: state === flex.assembly,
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
  assert.equal(await read(() => flexDebug.menu.canUndo), false)
  await tap(882, 156)
  await capture('02-preview')
  assert.deepEqual(await state(), initial)
  await tap(850, 554)
  const single = await state()
  assert.equal(await read(() => flexDebug.flex.runSession?.ready), true)
  assert.equal(single.state.C1.part, 'temperature')
  for (const [slot, item] of Object.entries(initial.state)) assert.deepEqual(single.state[slot], item)
  assert.deepEqual(single.stock, initial.stock)
  await capture('03-ready')
  await tap(580, 554)
  assert.equal(await read(() => !!flexDebug.flex.runSession?.ready), false)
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
  assert.equal(await read(() => !!flexDebug.flex.runSession?.ready), false)
  await tap(850, 554)
  assert.equal(await read(() => flexDebug.flex.runSession?.ready), true)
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
  assert.equal(await read(() => !!flexDebug.flex.runSession?.ready), false)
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
  // Failure during loading must leave the old machine and the undo stack intact.
  const failed = await read(async () => {
    const { machine, flex } = flexDebug
    const savedApply = machine.prepareAssembly
    machine.prepareAssembly = async () => false
    try {
      await flex.prepareRun({ positions: {} }, 'simulate')
      return 'unexpected success'
    } catch (e) {
      return e.name
    } finally {
      machine.prepareAssembly = savedApply
    }
  })
  assert.equal(failed, 'LayoutNotApplied')
  assert.deepEqual(await state(), manual)
  const viaAPI = await read(async () => {
    const result = await flexDebug.flex.prepareRun(
      { positions: { left: 'single50', B1: 'cycler' } },
      'simulate',
    )
    return [
      result.context.load_instrument('flex_1channel_50', 'left').id,
      result.context.load_module('thermocyclerModuleV2').id,
    ]
  })
  const api = await state()
  assert.deepEqual(viaAPI, [api.state.left.id, api.state.B1.id])
  await mode('show')
  // An empty command queue does not release the hardware, even during pause.
  const lock = await read(async () => {
    const { actions, flex, machine, menu } = flexDebug
    const run = flex.runSession
    run.start()
    actions.history('undo')
    actions.door()
    run.pause()
    actions.preset('empty')
    actions.config('left')
    actions.cancel()
    const saved = await actions.commitInstallation({ kind: 'set', slot: 'left', part: null })
    return [run.status, flex.engine.reserved, saved, menu.open, flex.engine.motion.door, machine.manual.openness]
  })
  assert.deepEqual(lock, ['paused', true, false, false, 0, 0])
  await idle()
  assert.deepEqual(await state(), api)
  assert.deepEqual(await read(() => {
    const { actions, flex, machine, menu } = flexDebug
    flex.runSession.stop()
    actions.door()
    const open = [menu.open, flex.engine.motion.door, machine.manual.openness]
    actions.door()
    return [open, [menu.open, flex.engine.motion.door, machine.manual.openness]]
  }), [[true, 1, 1], [false, 0, 0]])
  await read(() => flexDebug.actions.history('undo'))
  await idle()
  assert.deepEqual(await state(), manual)
  // Take the actual manual route from a mismatch through the on-device deck
  // wizard and an unconstrained port, then recheck the same requirement.
  await read(() => {
    const { actions, preferences, machine } = flexDebug
    actions.preset('showcase')
    preferences.setGeneral({ manualActions: false })
    machine.screen.setLanguage('zh-CN')
  })
  await idle()
  await mode('lab')
  await read(() =>
    flexDebug.actions.setRunTarget({
      positions: { left: 'single1000', right: 'eight50', extension: 'grip', C1: 'temperature' },
    }),
  )
  await compare()
  await tap(850, 554)
  assert.equal((await state()).state.C1, undefined)
  await read(async () => {
    const { session } = await flexDebug.flex.prepareRun({ scope: 'dependencies', positions: { extension: 'grip' } })
    session.start()
  })
  await p.keyboard.press('Escape')
  await idle()
  await tap(926, 60)
  await tap(721, 400)
  await tap(340, 402)
  await tap(775, 432)
  await tap(775, 482)
  await idle()
  assert.equal(await read(() => !!flexDebug.menu.installation), false)
  assert.equal((await state()).state.C1, undefined)
  await read(() => flexDebug.flex.runSession.stop())
  await tap(340, 402)
  await tap(775, 432)
  await tap(775, 482)
  await p.waitForFunction(() => flexDebug.installation.pose?.step === 'choose', undefined, { timeout: 45000 })
  assert.deepEqual(await read(() => [
    flexDebug.menu.open, flexDebug.flex.engine.motion.door, flexDebug.machine.manual.openness,
  ]), [false, 1, 1], 'A temporary installation opening does not replace the original user preference')
  assert.equal(
    await read(async () => {
      try {
        await flexDebug.flex.prepareRun({ positions: {} }, 'simulate')
        return 'unexpected success'
      } catch (e) {
        return e.name
      }
    }),
    'DeviceBusy',
  )
  const button = await read(() => flexDebug.hud.regions().find((r) => r.title === 'USB-5'))
  assert.ok(button)
  await p.mouse.click(button.x, button.y)
  await p.waitForFunction(() => !flexDebug.menu.installation && !!flexDebug.state.C1, undefined, {
    timeout: 45000,
  })
  await idle()
  await tap(944, 62)
  await compare()
  const byHand = await state()
  assert.deepEqual(await read(() => [
    flexDebug.menu.open, flexDebug.flex.engine.motion.door, flexDebug.machine.manual.openness,
  ]), [false, 0, 0])
  assert.equal(byHand.state.C1.usbPort, 5)
  await tap(850, 554)
  assert.deepEqual(await state(), byHand)
  await capture('10-verified-by-hand')
  const verified = await read(() => flexDebug.flex.runSession?.id)
  assert.ok(verified)
  for (const analysis of ['pending', 'failed']) {
    await read(
      (analysis) => flexDebug.actions.setRunTarget({ scope: 'dependencies', analysis, positions: {} }),
      analysis,
    )
    await tap(882, 156)
    await tap(850, 554)
    assert.deepEqual(await state(), byHand)
    assert.equal(await read(() => !!flexDebug.flex.runSession?.ready), false)
    await capture('11-analysis-' + analysis)
  }
  await read(() =>
    flexDebug.actions.setRunTarget({
      scope: 'dependencies',
      analysis: 'completed',
      positions: { C1: 'temperature' },
    }),
  )
  assert.equal(await read(() => !!flexDebug.flex.runSession?.ready), false)
  await capture('12-matched')
  await tap(850, 554)
  const confirming = await read(() => flexDebug.flex.runSession?.id)
  assert.ok(confirming)
  assert.notEqual(confirming, verified)
  assert.equal(await read(() => flexDebug.flex.runSession?.ready), true)
  await tap(850, 554)
  assert.equal(await read(() => flexDebug.flex.runSession?.id), confirming)
  assert.deepEqual(await state(), byHand)
  await capture('13-ready')
  await mode('show')
  await read(() => flexDebug.actions.preset('empty'))
  await idle()
  await read(async () => {
    const { flex, actions } = flexDebug
    await flex.prepareRun({ positions: { extension: 'grip' } }, 'simulate')
    const added = await actions.commitInstallation({ kind: 'set', slot: 'D1', part: 'nest_96_wellplate_2ml_deep' })
    if (!added) throw new Error('Fixture not installed')
    actions.config('D1')
  })
  const beforeTransfer = await state()
  const movedId = beforeTransfer.state.D1.id
  await read(async () => {
    const { flex, actions } = flexDebug
    const { session } = await flex.prepareRun({ positions: { extension: 'grip' } })
    session.start()
    const id = flex.assembly.D1.id
    await session.execute({ commandType: 'moveLabware', id, destination: 'B2' })
    actions.history('undo')
    await session.execute({ commandType: 'moveLabware', id, destination: 'B1' })
    await session.finish()
  })
  const moved = await state()
  assert.equal(moved.state.B1.id, movedId)
  assert.equal(await read(() => flexDebug.menu.selected), null)
  async function history(which, slot) {
    await read((which) => flexDebug.actions.history(which), which)
    await idle()
    const snapshot = await state()
    if (slot) {
      assert.equal(snapshot.state[slot]?.id, movedId)
      assert.equal(await read(({ id, slot }) => {
        const { machine } = flexDebug
        return machine.installed.get(id).parent === machine.anchors.get(slot)
      }, { id: movedId, slot }), true)
    }
    return snapshot
  }
  assert.deepEqual(await history('undo', 'D1'), beforeTransfer)
  assert.equal((await history('undo')).state.D1, undefined, 'The preceding user edit must remain undoable')
  assert.deepEqual(await history('redo', 'D1'), beforeTransfer)
  assert.deepEqual(await history('redo', 'B1'), moved)
  await read(async (id) => {
    await flexDebug.flex.engine.execute({ commandType: 'moveLabware', id, destination: 'B2' })
  }, movedId)
  assert.equal((await state()).state.B2.id, movedId)
  assert.deepEqual(await history('undo', 'B1'), moved)
  assert.deepEqual(errors, [])
  console.log(
    'PASS: external comparison and physical screen taps, verify, preview, replace, undo, consumable consent, saved and custom targets, manual recheck, loader rollback, API and mesh identity',
  )
} finally {
  await browser?.close()
  await server.close()
}
