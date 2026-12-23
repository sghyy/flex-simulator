import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { screenPosition } from './screen-touch.mjs'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const out = process.env.FLEX_BODY_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5426, open: false, hmr: false, watch: null },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const p = await browser.newPage({ viewport: { width: 3840, height: 2160 }, locale: 'zh-CN' })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error' || /GL_INVALID|gloves unavailable/.test(e.text()))
      errors.push(e.text().slice(0, 120))
  })
  const read = (fn, arg) => p.evaluate(fn, arg)
  const idle = async () => {
    await p.waitForFunction(
      () => !flexDebug.view.transitioning && !flexDebug.menu.switching && !flexDebug.menu.busy,
    )
    await read(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))))
  }
  const shot = async (name) => {
    if (out) await p.screenshot({ path: resolve(out, name + '.jpg'), quality: 94 })
  }
  const click = async () => {
    await p.mouse.down()
    await p.mouse.up()
    await idle()
  }
  await p.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await p.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  await p.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  const lab = await read(() => flexDebug.hud.regions().find((b) => b.title === '实验室'))
  await p.mouse.click(lab.x, lab.y)
  await idle()
  await p.keyboard.press('v')
  await p.waitForFunction(() => !!document.pointerLockElement && flexDebug.menu.captured)
  const glass = () => read(() => flexDebug.machine.screen.canvas.toDataURL())
  const state = () =>
    read(() => {
      const { hands, guide, camera, view, menu } = flexDebug
      const hit = { screen: true, x: 620, y: 57 }
      return {
        eye: camera.position.toArray(),
        zoom: camera.zoom,
        reachable: hands.canReach(
          camera.position,
          camera.getWorldDirection(camera.position.clone()),
          hit?.screen ? hit : undefined,
        ),
        readable: guide.reach().readable,
        index: view.index,
        message: menu.message,
      }
    })
  // Big screens can be legible beyond an arm's reach. Aim the reticle at
  // a button that changes pages, so replaying the first click is observable.
  await read(() => {
    const { camera, machine, view, menu } = flexDebug
    view.roaming(185, false)
    const eye = camera.position.clone().set(0.535, view.eyeHeight, 0.84)
    view.standAt(eye, machine.screenPoint(620, 57), true)
    menu.index = -1
  })
  await idle()
  const before = await state()
  console.log('4K initial', before)
  assert.ok(before.readable && !before.reachable)
  const original = await glass()
  await click()
  await p.waitForTimeout(390)
  const adjusted = await state()
  console.log('4K adjusted', adjusted)
  assert.ok(adjusted.eye[2] < before.eye[2] && adjusted.eye[2] > 0.319)
  assert.equal(adjusted.eye[1], before.eye[1])
  assert.equal(adjusted.zoom, before.zoom)
  assert.ok(adjusted.readable && adjusted.message.includes('调整站位'))
  assert.equal(await glass(), original)
  await shot('reach-adjusted')
  const hit = await screenPosition(p, 620, 57)
  assert.ok(hit)
  await read(({ x, y }) => {
    const point = flexDebug.menu.cursor
    for (let n = 5; n > 0; n--)
      document.dispatchEvent(
        new MouseEvent('mousemove', {
          movementX: Math.round((x - point.x) / n),
          movementY: Math.round((y - point.y) / n),
        }),
      )
  }, hit)
  await click()
  await p.waitForFunction(() => !flexDebug.hands.touching)
  assert.ok((await read(() => flexDebug.hands.error)) < 0.0001, 'Second click must make contact')
  assert.ok((await glass()) !== original)
  await p.mouse.click(30, 30, { button: 'right' })
  await idle()
  // Traverse the actual screen surface at each stance. The viewport here
  // changes projection only. Mobile taps are tested separately, without IK.
  for (const [width, height] of [
    [3840, 2160],
    [1280, 800],
    [390, 844],
    [844, 390],
  ]) {
    await p.setViewportSize({ width, height })
    await idle()
    for (const cm of [140, 157, 185]) {
      const data = await read((cm) => {
        const { view, hands, camera, menu, guide, actions } = flexDebug
        view.roaming(cm, false)
        menu.index = 0
        view.set(0, true)
        hands.clear()
        hands.tick(performance.now(), true)
        actions.camera(3)
        view.animate(Infinity)
        hands.tick(performance.now() + 80, true)
        const direction = camera.getWorldDirection(camera.position.clone())
        const points = [
          [24, 20],
          [500, 50],
          [1000, 20],
          [24, 580],
          [1000, 580],
        ]
        // Check the deformed skin in world space, independently of the
        // saved wrist target. Sample the full reach and withdrawal.
        const mesh = hands.root.getObjectByName('right hand').getObjectByProperty('isSkinnedMesh', true)
        const a = flexDebug.machine.screenPoint(0, 0),
          b = flexDebug.machine.screenPoint(1024, 600)
        const v = a.clone()
        let depth = 0
        function skin() {
          for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
            mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld)
            if (v.x >= a.x && v.x <= b.x && v.y >= b.y && v.y <= a.y) depth = Math.min(depth, v.z - a.z)
          }
        }
        let commits = 0
        const errors = points.map(([x, y]) => {
          if (!hands.canReach(camera.position, direction, { x, y })) return null
          hands.tap(x, y, () => commits++)
          const start = performance.now()
          for (let elapsed = 10; elapsed <= 830; elapsed += 10) {
            hands.tick(start + elapsed, true)
            skin()
          }
          const err = hands.error
          hands.tick(performance.now() + 900, true)
          return err
        })
        return { commits, depth, readable: guide.reach().readable, errors, eye: camera.position.toArray() }
      }, cm)
      console.log(width, height, cm, data.eye, data.commits, data.depth, Math.max(...data.errors))
      assert.equal(data.commits, 5)
      assert.ok(data.depth > -0.0001, 'Glove crossed glass')
      assert.ok(data.readable && data.errors.every((v) => v != null && v < 0.0001))
      assert.ok(Math.abs(data.eye[1] + 1.053 - cm / 100) < 1e-6)
    }
  }
  await p.mouse.click(30, 30, { button: 'right' })
  await idle()
  await read(() => {
    const { camera, machine, view, menu } = flexDebug
    const eye = camera.position.clone().set(0.16, view.eyeHeight, -1.35)
    view.standAt(eye, machine.screenPoint(512, 300), true)
    menu.index = -1
  })
  await idle()
  // Notify the HUD of leaving the reading station, just as a real move does.
  await read(() => flexDebug.actions.announce(''))
  const blocked = await glass()
  const obscured = await read(() => {
    const { camera, menu, machine } = flexDebug
    return [
      menu.captured,
      menu.cursor,
      camera.position.toArray(),
      machine.pick(0, 0, camera, false),
      machine.blockedDisplay(0, 0, camera),
      machine.screenPoint(512, 300).project(camera).toArray(),
    ]
  })
  assert.ok(
    obscured[0] && !obscured[1] && !obscured[3]?.screen && obscured[4],
    'Ray hits the back of the chassis',
  )
  await click()
  console.log('After click', await state())
  assert.ok((await state()).message.includes('遮挡'))
  assert.equal(await glass(), blocked)
  // Disabling just the body must leave the physical screen operational.
  // The hardware page is already open. Select the instruments row.
  await p.setViewportSize({ width: 1280, height: 800 })
  await read(() => {
    const { preferences, view, camera, machine, menu } = flexDebug
    preferences.setGeneral({ bodyVisible: false, eyeHeight: 157 })
    const eye = camera.position.clone().set(0.54, view.eyeHeight, 0.335)
    view.standAt(eye, machine.screenPoint(500, 276), true)
    menu.index = -1
  })
  await idle()
  assert.equal(await read(() => flexDebug.hands.root.visible), false)
  assert.ok((await state()).readable)
  const hidden = await glass()
  await click()
  assert.ok((await glass()) !== hidden && !(await read(() => flexDebug.hands.touching)))
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const reduced = await read(() => {
    const { preferences, hands } = flexDebug
    preferences.setGeneral({ bodyVisible: true })
    let count = 0
    hands.tap(500, 276, () => count++)
    return [count, hands.touching]
  })
  assert.deepEqual(reduced, [1, false])
  assert.deepEqual(errors, [])
  console.log('Reach adjustment, fixed height/lens, 60 contacts and occlusion passed.')
} finally {
  await browser?.close()
  await server.close()
}
