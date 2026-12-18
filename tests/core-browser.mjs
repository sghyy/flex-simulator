import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenTap } from './screen-touch.mjs'

const out = process.env.FLEX_CORE_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const url = process.env.FLEX_CORE_URL
const server = url
  ? null
  : await createServer({
      server: { host: '127.0.0.1', port: 5391, open: false, watch: null, hmr: false },
    })
await server?.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const p = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'no-preference',
  })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 200))
  })
  await p.goto(url ?? server.resolvedUrls.local[0])
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  const read = (fn, arg) => p.evaluate(fn, arg)
  const idle = async () => {
    await p.waitForFunction(
      () =>
        !flexDebug.menu.switching &&
        !flexDebug.menu.busy &&
        !flexDebug.view.transitioning &&
        !flexDebug.flex.engine.busy,
      undefined,
      { timeout: 90000 },
    )
    await read(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  }
  const lcd = () => read(() => flexDebug.machine.screen.canvas.toDataURL())
  const shot = async (name, screen = false) => {
    if (!out) return
    await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 95 })
    if (screen)
      writeFileSync(resolve(out, name + '-lcd.png'), Buffer.from((await lcd()).split(',')[1], 'base64'))
  }
  const mode = async (name) => {
    await read((next) => flexDebug.actions.environment(next), name)
    await idle()
    assert.equal(await read(() => flexDebug.menu.environment), name)
  }
  const history = () => read(() => flexDebug.flex.engine.history)
  const tap = async (x, y) => {
    await screenTap(p, x, y)
    await idle()
  }
  const command = async (y, name) => {
    const n = (await history()).length
    const before = await lcd()
    await tap(840, y)
    const log = await history()
    assert.equal(log.length, n + 1, name + ' must dispatch once')
    assert.equal(log.at(-1).commandType, name)
    assert.equal(log.at(-1).status, 'succeeded')
    assert.notEqual(await lcd(), before, name + ' must repaint the LCD')
  }

  // Inspect mounted model nodes independently of runtime state and joint projection.
  await read(() => {
    window.coreSample = () => {
      const { machine, state, flex } = flexDebug
      const group = (slot) => machine.installed.get(state[slot].id)
      function trackErrors(root, asset, name) {
        const model = root.getObjectByName(asset)
        const tracks = model.animations.find((c) => c.name === name).tracks
        return [0, 1].map((end) =>
          Math.max(
            ...tracks.map((track) => {
              const [node, field] = track.name.split('.')
              const values = model.getObjectByName(node)[field].toArray()
              const start = end ? track.values.length - values.length : 0
              const error = (sign) =>
                Math.max(...values.map((v, i) => Math.abs(v - sign * track.values[start + i])))
              return field === 'quaternion' ? Math.min(error(-1), error(1)) : error(1)
            }),
          ),
        )
      }
      const reader = group('B3')
      const lid = reader.getObjectByName('mod-readerLid')
      const distance = (name) =>
        lid
          .getWorldPosition(lid.position.clone())
          .distanceTo(reader.getObjectByName(name).getWorldPosition(lid.position.clone()))
      return {
        root: machine.root.uuid,
        devices: ['B1', 'B3', 'C3'].map((slot) => flex.deck[slot].module.id),
        cycler: flex.deck.B1.module.lid_position,
        reader: flex.deck.B3.module.is_lid_on(),
        shaker: flex.deck.C3.module.state.labware_latch_status,
        lid: trackErrors(group('B1'), 'mod-cycler', 'R10_TC_Lid_Open'),
        latch: trackErrors(group('C3'), 'mod-shaker', 'R10_HS_Latch_Open'),
        cover: [distance('READER_LID_SEATED_ORIGIN_ANCHOR'), distance('LID_DOCK_ORIGIN_ANCHOR')],
      }
    }
  })
  const sample = () => read(() => window.coreSample())
  const matches = (s, cycler, reader, shaker) => {
    assert.deepEqual([s.cycler, s.reader, s.shaker], [cycler, reader, shaker])
    assert.ok(s.lid[Number(cycler === 'open')] < 1e-6, JSON.stringify(s))
    assert.ok(s.cover[Number(!reader)] < 1e-6, JSON.stringify(s))
    if (shaker !== 'unknown') assert.ok(s.latch[Number(shaker === 'open')] < 1e-6, JSON.stringify(s))
  }

  await read(() => flexDebug.actions.preset('full'))
  await idle()
  const initial = await sample()
  matches(initial, 'open', false, 'unknown')
  await mode('lab')
  await p.keyboard.press('4')
  await idle()
  await tap(620, 57)
  await shot('01-instruments', true)
  await tap(512, 512)
  await shot('02-module-controls', true)
  await command(174, 'thermocycler/closeLid')
  matches(await sample(), 'closed', false, 'unknown')
  await command(286, 'absorbanceReader/closeLid')
  matches(await sample(), 'closed', true, 'unknown')
  await command(398, 'heaterShaker/openLabwareLatch')
  matches(await sample(), 'closed', true, 'open')
  await shot('03-updated-controls', true)
  await mode('show')
  const stable = await sample()
  matches(stable, 'closed', true, 'open')
  assert.deepEqual(stable.devices, initial.devices)
  assert.equal(stable.root, initial.root)
  const inactive = await lcd()
  await read(() => flexDebug.machine.screen.tap(512, 512))
  assert.equal(await lcd(), inactive)
  await shot('04-closed')
  const capture = await read(async () => {
    const api = flexDebug.flex.createProtocolContext()
    await api.capture_image({filename:'inspection.png',resolution:[360,240]})
    const data = api.captured_images['inspection.png']
    const bitmap = await createImageBitmap(new Blob([data], {type:'image/png'}))
    const temp = document.createElement('canvas')
    temp.width = bitmap.width
    temp.height = bitmap.height
    const ctx = temp.getContext('2d')
    ctx.drawImage(bitmap,0,0)
    const palette = new Set(ctx.getImageData(0,0,temp.width,temp.height).data)
    return [bitmap.width,bitmap.height,palette.size > 16]
  })
  assert.deepEqual(capture,[360,240,true])
  const recorded = await read(async () => {
    const {session} = await flexDebug.flex.prepareRun({positions:{},scope:'dependencies'})
    await session.run(async()=>session.submit({
      commandType:'captureImage',params:{fileName:'frame',resolution:[420,300]},
    }))
    const image=await createImageBitmap(new Blob([session.capturedImages.frame],{type:'image/png'}))
    const dims=[image.width,image.height]
    image.close()
    return [session.status,dims,session.history[0].receipt.resolution]
  })
  assert.deepEqual(recorded,['completed',[420,300],[420,300]])

  const pauseMidway = async () => {
    await read(() => {
      window.coreResult = flexDebug.flex.deck.B1.module.open_lid().catch((e) => e.name)
    })
    await p.waitForFunction(() => {
      const { engine } = flexDebug.flex
      if (engine.busy && Math.min(...window.coreSample().lid) > 0.01) engine.pause()
      return engine.paused
    })
    const paused = await sample()
    assert.equal(paused.cycler, 'in_between')
    assert.equal(await read(() => flexDebug.flex.deck.B1.module.state.lid_position), 'closed')
    await p.waitForTimeout(180)
    assert.deepEqual(await sample(), paused)
  }
  await pauseMidway()
  await shot('05-paused')
  await read(() => flexDebug.flex.engine.cancel())
  assert.equal(await read(() => window.coreResult), 'Cancelled')
  await idle()
  assert.equal((await history()).at(-1).status, 'cancelled')
  assert.deepEqual(await sample(), stable)
  await pauseMidway()
  await read(() => flexDebug.flex.engine.resume())
  assert.equal(await read(() => window.coreResult), 'open')
  await idle()
  matches(await sample(), 'open', true, 'open')
  await shot('06-open')
  await read(async () => {
    const pending = flexDebug.flex.deck.B1.module.close_lid()
    flexDebug.flex.engine.skip()
    await pending
  })
  await idle()
  assert.deepEqual(await sample(), stable)

  await read(() => {
    window.oldModule = flexDebug.flex.deck.B1.module
    flexDebug.actions.preset('empty')
  })
  await idle()
  assert.equal(await read(() => flexDebug.flex.modules.length), 0)
  assert.equal(await read(() => window.oldModule.valid), false)
  await read(() => flexDebug.actions.history('undo'))
  await idle()
  const restored = await sample()
  assert.deepEqual(restored.devices, initial.devices)
  assert.equal(restored.root, initial.root)
  assert.equal(await read(() => window.oldModule.valid), false)
  matches(restored, 'open', false, 'unknown')
  await mode('lab')
  matches(await sample(), 'open', false, 'unknown')
  assert.deepEqual(errors, [])
  console.log(JSON.stringify({ initial, stable, restored, history: await history(), errors }, null, 2))
} finally {
  await browser?.close()
  await server?.close()
}
