import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import reference from './reference/analyses.json' with { type: 'json' }

// The browser receives captured analysis data only from this test. The simulator
// has no startup hook, demo sequence, alternate clock or scene override.
const out = process.env.FLEX_PROJECTION_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5421, strictPort: true, watch: null, hmr: false, open: false },
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 }, locale: 'zh-CN', reducedMotion: 'no-preference',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 200))
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  const idle = async () => {
    await page.waitForFunction(() => !flexDebug.menu.switching && !flexDebug.view.transitioning &&
      !flexDebug.menu.busy && !flexDebug.flex.engine.blocked)
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  assert.ok(await page.evaluate(() => !('protocol' in flexDebug) && !flexDebug.flex.runSession))
  await page.evaluate(() => flexDebug.actions.environment('show'))
  await idle()
  await page.evaluate(() => flexDebug.actions.camera(2))
  await idle()
  const report = { software: reference.software, commit: reference.commit, cases: {} }
  for (const name of ['lid', 'display', 'pair']) {
    const { analysis } = reference.cases.find((item) => item.name === name)
    await page.evaluate(() => flexDebug.actions.preset('empty'))
    await idle()
    const result = await page.evaluate(async (analysis) => {
      const { prepareAnalysis } = await import('/src/flex/commands/analysis.ts')
      const { flex, machine } = flexDebug
      const prepared = await prepareAnalysis(flex, analysis, 'simulate')
      if (!prepared.ready) throw new Error('Hardware preparation failed')
      const { session } = prepared
      const lamps = new Set()
      machine.root.traverse((node) => {
        for (const m of [node.material].flat())
          if (m?.userData.flexLightChannel === 'cabin') lamps.add(m)
      })
      const modules = analysis.modules.map(({ id, location: { slotName: slot }, model }) => {
        const lid = model === 'thermocyclerModuleV2'
        const device = flex.engine.devices.at(slot)
        const root = machine.installed.get(device.id)
        const asset = root.getObjectByName(lid ? 'mod-cycler' : 'mod-shaker')
        const clip = asset.animations.find((c) => c.name === (lid ? 'R10_TC_Lid_Open' : 'R10_HS_Latch_Open'))
        const tracks = clip.tracks.map((track) => {
          const [node, field] = track.name.split('.')
          const current = asset.getObjectByName(node)[field]
          const curve = track.createInterpolant()
          return (phase) => {
            const reference = curve.evaluate(phase * clip.duration)
            const actual = current.toArray()
            const error = (sign) => Math.max(...actual.map((v, i) => Math.abs(v - sign * reference[i])))
            return field === 'quaternion' ? Math.min(error(-1), error(1)) : error(1)
          }
        })
        return {
          id, slot, instance: device.id, group: root.uuid,
          state: () => lid ? device.state.lid_position : device.state.labware_latch_status,
          error: (phase) => Math.max(...tracks.map((sample) => sample(phase))),
        }
      })
      // Capture the instant each command commits, including commands completed
      // between two rendered frames. No mutations of simulator state.
      const boundaries = []
      const unsubscribe = session.subscribe(() => {
        const current = session.history[boundaries.length]
        if (current?.status !== 'succeeded') return
        boundaries.push({
          sourceId: current.sourceId,
          command: current.request.commandType,
          lights: flex.engine.railLights,
          cabin: [...lamps].map((m) => m.emissiveIntensity),
          joints: modules.map((m) => ({
            slot: m.slot, state: m.state(), error: m.error(Number(m.state() === 'open')),
          })),
        })
      })
      const frames = []
      let raf
      function sample() {
        raf = requestAnimationFrame(sample)
        const progress = flex.engine.progress
        const i = session.history.length - 1
        const cmd = analysis.commands[i]
        if (progress?.kind !== 'joint' || !cmd) return
        const target = modules.find((m) => m.id === cmd.params.moduleId)
        const phase = cmd.commandType.includes('/open') ? progress.fraction : 1 - progress.fraction
        const others = modules.filter((m) => m !== target)
        frames.push({
          i, slot: target.slot, phase, error: target.error(phase),
          otherError: Math.max(0, ...others.map((m) => m.error(Number(m.state() === 'open')))),
          interior: Math.min(target.error(0), target.error(1)) > 1e-6,
        })
      }
      raf = requestAnimationFrame(sample)
      try {
        const bindings = await prepared.run()
        return {
          status: session.status,
          released: !flex.engine.reserved,
          bindings,
          models: modules.map(({ id, slot, instance, group }) => ({ id, slot, instance, group })),
          boundaries, frames,
        }
      } finally {
        cancelAnimationFrame(raf)
        unsubscribe()
      }
    }, analysis)
    report.cases[name] = result
    await idle()
    if (out) {
      writeFileSync(resolve(out, 'projection.json'), JSON.stringify(report, null, 2))
      await page.screenshot({ path: resolve(out, name + '.jpg'), quality: 95 })
    }
    assert.equal(result.status, 'completed')
    assert.equal(result.released, true)
    const { boundaries, frames, models } = result
    assert.deepEqual(boundaries.map((b) => b.sourceId), analysis.commands.map((c) => c.id))
    assert.deepEqual(boundaries.map((b) => b.command), analysis.commands.map((c) => c.commandType))
    for (const m of models) assert.equal(result.bindings[m.id], m.instance)
    for (const b of boundaries) {
      assert.ok(b.cabin.length > 0 && b.cabin.every((intensity) => b.lights ? intensity > 0 : intensity === 0))
      for (const joint of b.joints)
        if (joint.state !== 'unknown') assert.ok(joint.error < 1e-6, JSON.stringify(joint))
    }
    for (const frame of frames)
      assert.ok(frame.error < 1e-6 && frame.otherError < 1e-6, JSON.stringify(frame))
    const moving = (command) => frames.filter((f) => f.interior && analysis.commands[f.i].commandType === command)
    if (name === 'display') {
      assert.deepEqual(boundaries.map((b) => b.lights), [true, true, false, false, true])
    } else if (name === 'lid') {
      assert.deepEqual(boundaries.slice(-2).map((b) => b.joints[0].state), ['closed', 'open'])
      for (const cmd of ['thermocycler/closeLid', 'thermocycler/openLid']) assert.ok(moving(cmd).length > 1)
    } else {
      assert.equal(new Set(models.map((m) => m.group)).size, 2)
      assert.equal(new Set(models.map((m) => m.instance)).size, 2)
      assert.deepEqual(boundaries.slice(-3).map((b) => b.joints.map((m) => m.state)), [
        ['closed', 'unknown'], ['closed', 'closed'], ['open', 'closed'],
      ])
      const opening = moving('heaterShaker/openLabwareLatch')
      assert.ok(opening.length > 1 && opening.every((frame) => frame.slot === 'B1'))
    }
    console.log('PASS', name, boundaries.length, 'command boundaries,', frames.length, 'joint frames')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
