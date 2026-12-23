import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenTap } from './screen-touch.mjs'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5277, hmr: false, watch: null, open: false },
})
await server.listen()
let browser, page
const evaluate = (fn) => page.evaluate(fn)
const wait = (fn) => page.waitForFunction(fn, undefined, { timeout: 65000 })
const tap = (x = 900, y = 522) => screenTap(page, x, y)
const settled = () =>
  wait(() => !flexDebug.menu.installation && !flexDebug.menu.busy && !flexDebug.view.transitioning)
const out = process.env.FLEX_MANUAL_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const captured = new Set()
const errors = []
const steps = []
let pausedDuringCarry = false
const summary = () =>
  evaluate(() => {
    const {
      machine: { manual: m },
      work,
      view,
      installation,
      menu,
    } = flexDebug
    return {
      step: installation.pose?.step,
      phase: menu.installation?.phase,
      paused: menu.installation?.paused,
      cue: m.prompt?.kind,
      op: m.openness,
      holding: m.borrowing,
      scene: work.state,
      transitioning: view.transitioning,
      eye: flexDebug.camera.position.toArray(),
      stage: menu.installation?.stage,
    }
  })
async function hud(title) {
  const r = await page.evaluate((t) => flexDebug.hud.regions().find((b) => b.title === t), title)
  assert.ok(r, title)
  await page.mouse.click(r.x, r.y)
}
// Resolve the real visible target in scene space. Deliberately use pointer
// events for both device and drawer rather than bypassing the input router.
async function capture(kind) {
  if (!out) return
  const section = await evaluate(() => flexDebug.menu.installation?.instrument)
  if (kind === 'place' && await evaluate(() => flexDebug.installation.pose?.step === 'lift')) return
  const name = {
    open: 'window',
    loosen: 'driver',
    place: section === 'attach' ? 'instrument' : section === 'attachProbe' ? 'probe' : !section ? 'module' : null,
    connect: 'cable',
    tighten: section === 'attach' ? 'fasten' : null,
    remove: 'plate',
  }[kind]
  if (!name || captured.has(name)) return
  captured.add(name)
  await page.waitForFunction(
    (name) => {
      const {
        machine: { manual },
        installation,
        menu,
      } = flexDebug
      const pose = installation.pose
      if (!manual.grips.some((g) => g.weight > 0.91)) return false
      switch (name) {
        case 'window':
          if (manual.openness < 0.345) return false
          // Pause the actual timeline so the short swing cannot leave the
          // frame while Chrome is reading pixels on a loaded machine.
          if (!menu.installation.paused) menu.installation.pause()
          return true
        case 'driver':
          return pose?.progress > 0.17
        case 'module':
          return pose?.progress > 0.53
        case 'cable':
          return pose?.progress > 0.242
        case 'plate':
          return pose?.progress > 0.3
        case 'instrument':
          return menu.installation.progress > 0.115
        case 'probe':
          return menu.installation.progress > 0.18 && manual.grips.every(g => g.weight === 1)
        case 'fasten':
          return manual.grips.some((g) => g.style === 'driver') && menu.installation.progress > 0.46
        default:
          return true
      }
    },
    name,
    { timeout: 30000 },
  )
  const contacts = await evaluate(async () => {
    const { gripOffset } = await import('/src/world/handContact.ts')
    const {
      machine: { manual },
      hands,
    } = flexDebug
    return manual.grips.map((g) => {
      const arm = hands.arms[g.side === 1 ? 1 : 0]
      const palm = gripOffset(g.style === 'pinch' || g.style === 'plug', g.side)
        .applyQuaternion(arm.rotation)
        .add(arm.wrist)
      return {
        hand: g.side,
        reach: arm.reachable,
        mm: Math.round(palm.distanceTo(g.point) * 1000),
        weight: Math.round(g.weight * 100),
      }
    })
  })
  console.log('Contact', name, contacts)
  await page.screenshot({ path: resolve(out, 'manual-' + name + '.jpg'), quality: 95 })
  if (name === 'window') await evaluate(() => flexDebug.menu.installation.pause())
}
async function press() {
  const hit = await evaluate(() => {
    const {
      machine: { manual },
      work,
      camera,
      hud,
      renderer,
    } = flexDebug
    const { clientWidth: w, clientHeight: h } = renderer.domElement
    const kind = manual.prompt?.kind ?? work.state.focus
    function test(nx, ny) {
      const x = Math.round(((nx + 1) * w) / 2),
        y = Math.round(((1 - ny) * h) / 2)
      if (x < 0 || x >= w || y < 0 || y >= h || hud.hit(x, y)) return
      if (work.hit((2 * x) / w - 1, 1 - (2 * y) / h) === (manual.prompt ? 'prompt' : kind))
        return { kind, x, y }
    }
    if (manual.prompt) {
      camera.updateMatrixWorld()
      const target = manual.prompt.point.clone().project(camera)
      return test(target.x, target.y)
    }
    for (let i = 0; i < 50; i++)
      for (let j = 0; j <= i; j++) {
        for (const sign of [-1, 1])
          for (const signY of [-1, 1]) {
            const pt = test((i * sign) / 60, (j * signY) / 60) ?? test((j * sign) / 60, (i * signY) / 60)
            if (pt) return pt
          }
      }
  })
  assert.ok(hit, 'Expected an unobstructed, visible and clickable marker')
  console.log('Action', hit.kind, hit.x, hit.y)
  steps.push(hit.kind)
  await page.mouse.click(hit.x, hit.y)
  await wait(() => !flexDebug.machine.manual.prompt)
  if (hit.kind === 'take' && !pausedDuringCarry) {
    await wait(() => flexDebug.installation.transfer.moving && flexDebug.view.transitioning)
    await hud('暂停')
    await wait(() => flexDebug.menu.installation.paused && !flexDebug.view.transitioning)
    const pose = () => evaluate(() => ({
      camera: flexDebug.camera.matrixWorld.toArray(),
      grips: flexDebug.machine.manual.grips.map(g => g.point.toArray()),
      arms: flexDebug.hands.arms.map(a => [a.elbow, a.wrist, a.rotation].map(v => v.toArray())),
      load: flexDebug.installation.transfer.state,
    }))
    const stopped = await pose()
    assert.equal(stopped.grips.length, 2)
    await page.waitForTimeout(220)
    assert.deepEqual(await pose(), stopped)
    await hud('继续')
    pausedDuringCarry = true
  }
  await capture(hit.kind)
}
async function respondUntil(stop) {
  for (let i = 0; i < 36; i++) {
    await page.waitForFunction(
      (stop) => {
        const { machine, work, view, menu } = flexDebug
        if (view.transitioning || work.busy) return false
        return (
          (stop === 'finished' ? !menu.installation && !menu.busy : menu.installation?.stage === stop) ||
          machine.screen.instrumentStep === stop ||
          machine.manual.prompt ||
          (machine.manual.borrowing && work.state.focus && !work.state.job)
        )
      },
      stop,
      { timeout: 65000 },
    )
    if (
      await page.evaluate(
        (s) => s === 'finished' ? !flexDebug.menu.installation && !flexDebug.menu.busy :
          flexDebug.menu.installation?.stage === s || flexDebug.machine.screen.instrumentStep === s,
        stop,
      )
    )
      return
    await press()
  }
  assert.fail('Step did not finish: ' + stop)
}
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  page = await browser.newPage({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text())
  })
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  await evaluate(() => flexDebug.actions.preset('empty'))
  await settled()
  await evaluate(() => flexDebug.actions.environment('lab'))
  if (out) await evaluate(async () => {
    const { motionDiagnostics } = await import('/tests/motion-diagnostics.mjs')
    window.samples = []
    let frame = -1
    function sample() {
      const { installation, hands, machine, work, frames, menu } = flexDebug
      if (menu.installation && frame !== frames && hands.clearance) {
        frame = frames
        const sample = motionDiagnostics(hands, window.samples.at(-1), performance.now())
        window.samples.push({
          ...sample, renderFrame: frame,
          load: installation.transfer.state && { ...installation.transfer.state },
          stage: installation.pose?.step ?? menu.installation.instrument,
          progress: installation.pose?.progress ?? menu.installation.progress,
          cue: machine.manual.prompt?.id, task: work.state.job, moving: installation.transfer.moving,
          ...(sample.arms.some(a => a.depthMm > 3 || a.driftMm > 0.9 && a.weight > 0.999 ||
            a.deltaDeg > 18 || a.wristBendDeg > 80) && {
            joints: hands.arms.map(a => [a.shoulder, a.elbow, a.wrist, a.rotation].map(v => v.toArray())),
            grips: machine.manual.grips.map(g => [g.side, g.point.toArray()]),
            eye: flexDebug.camera.position.toArray(), yaw: hands.pose?.yaw,
          }),
        })
      }
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  await tap(926, 60)
  await tap(721, 400)
  if (process.env.FLEX_MANUAL_EXTENDED) {
    // Cancel mid-drawer, with the operator bent down and the tool on loan.
    // The next attempt must start from the same physical state.
    await tap(340, 402)
    await tap(775, 432)
    await tap(775, 482)
    await wait(() => !!flexDebug.machine.manual.prompt && !flexDebug.view.transitioning)
    await press()
    await wait(() => flexDebug.work.state.focus === 'handle' && !flexDebug.view.transitioning)
    await press()
    await wait(() => flexDebug.work.state.bend > 0.065 && flexDebug.work.state.open > 0.03)
    await hud('取消安装流程')
    await settled()
    const work = (await summary()).scene
    assert.equal(work.location, 'tray')
    assert.equal(work.open, 0)
    assert.equal(work.bend, 0)
    assert.equal(await evaluate(() => flexDebug.installation.transfer.count), 0)
    assert.equal(await evaluate(() => !!flexDebug.state.C1), false)
    // From the far drawer the LCD is beyond the 1.35 m assisted walk.
    // Walk back along the front of the bench before requesting the screen.
    assert.equal(await evaluate(() => flexDebug.guide.approach()), 'far')
    await page.keyboard.down('d')
    try {
      await page.waitForFunction(() => flexDebug.camera.position.x > -0.34, undefined, { timeout: 8000 })
    } finally {
      await page.keyboard.up('d')
    }
    steps.length = 0
  }
  await tap(340, 402)
  await tap(775, 432)
  await tap(775, 482)
  await wait(() => !!flexDebug.machine.manual.prompt && !flexDebug.view.transitioning)
  assert.equal((await summary()).cue, 'open')
  await hud('暂停')
  assert.equal(await evaluate(() => flexDebug.machine.manual.activate()), false)
  await hud('继续')
  await respondUntil('choose')
  for (const action of ['open', 'handle', 'tray', 'loosen', 'remove', 'take', 'place', 'connect', 'tighten'])
    assert.ok(steps.includes(action), action)
  assert.equal(await evaluate(() => !!flexDebug.state.C1), false)
  const socket = await evaluate(() => {
    const { scene, camera, renderer } = flexDebug
    camera.updateMatrixWorld()
    const obj = scene.getObjectByName('Installation · USB').getObjectByName('USB-2')
    const p = obj.getWorldPosition(camera.position.clone()).project(camera)
    return {
      x: ((1 + p.x) * renderer.domElement.clientWidth) / 2,
      y: ((1 - p.y) * renderer.domElement.clientHeight) / 2,
    }
  })
  await page.mouse.click(socket.x, socket.y)
  await settled()
  assert.equal(await evaluate(() => flexDebug.state.C1.usbPort), 2)
  assert.equal((await summary()).scene.location, 'pad')
  assert.equal((await summary()).op, 0)
  await tap(389, 402)
  await tap(634, 456)
  await wait(() => !!flexDebug.machine.manual.prompt)
  await page.keyboard.press('Escape')
  await settled()
  assert.equal(await evaluate(() => flexDebug.state.C1.usbPort), 2)
  await tap(389, 402)
  await tap(634, 456)
  await wait(() => !!flexDebug.machine.manual.prompt)
  if (process.env.FLEX_MANUAL_EXTENDED) {
    const n = steps.length
    await respondUntil('finished')
    for (const kind of ['open','loosen','remove','take','place','tighten','pad'])
      assert.ok(steps.slice(n).includes(kind), 'Reverse handoff: ' + kind)
  } else await hud('跳过动画')
  await settled()
  assert.equal(await evaluate(() => !!flexDebug.state.C1), false)
  assert.equal(await evaluate(() => flexDebug.installation.transfer.count), 0)
  assert.equal(await evaluate(() => !!flexDebug.machine.manual.driverPose), false)
  console.log('Manual installation, pause, USB, cancel, skip verified')
  if (process.env.FLEX_MANUAL_EXTENDED) {
    const n = steps.length
    await tap(755, 402)
    await tap(775, 432)
    await tap(775, 382)
    await respondUntil('choose')
    await hud('USB-6')
    await settled()
    assert.equal(await evaluate(() => flexDebug.state.C3.part), 'stacker')
    const tower = steps.slice(n)
    assert.ok(tower.filter((s) => s === 'place').length >= 2)
    assert.ok(tower.filter((s) => s === 'tighten').length >= 2)
    const i = steps.length
    await tap(605, 402)
    await tap(775, 382)
    await tap(775, 382)
    for (let n = 0; n < 3; n++) {
      await wait(() => !!flexDebug.machine.manual.prompt && !flexDebug.view.transitioning)
      await press()
    }
    await settled()
    assert.deepEqual(steps.slice(i), ['open', 'take', 'place'])
    assert.equal(await evaluate(() => flexDebug.state.C3.part), 'stackerMagnetic')
    console.log('Tower, second fixture and magnetic block verified')
  }
  await tap(946, 62)
  await tap(620, 57)
  await tap(500, 172)
  await wait(() => flexDebug.machine.screen.instrumentStep === 'choose')
  await tap()
  await wait(() => flexDebug.machine.screen.instrumentStep === 'before')
  await tap()
  await respondUntil('mount')
  await tap()
  await wait(() => flexDebug.menu.installation?.phase === 'select')
  await hud('1 通道 50 µL')
  await respondUntil('attached')
  assert.equal(await evaluate(() => flexDebug.state.left.part), 'single50')
  await tap()
  await wait(() => flexDebug.machine.screen.instrumentStep === 'probe')
  await tap()
  await respondUntil('removeProbe')
  await tap()
  await respondUntil('calibrated')
  await tap()
  await settled()
  assert.deepEqual(steps.slice(-7), ['pad', 'tighten', 'pad', 'probe', 'place', 'returnProbe', 'place'])
  assert.equal(await evaluate(() => !!flexDebug.machine.root.getObjectByName('Calibration.Probe')), false)
  assert.equal((await summary()).scene.location, 'pad')
  assert.deepEqual(errors, [])
  console.log('Instrument, probe, return, tool reuse verified')
} catch (error) {
  if (page) console.error(await summary(), errors)
  throw error
} finally {
  if (out && page) {
    writeFileSync(resolve(out, 'contacts.json'), JSON.stringify(await evaluate(() => window.samples || [])))
    await page.screenshot({path:resolve(out,'last.jpg')})
  }
  await browser?.close()
  await server.close()
}
