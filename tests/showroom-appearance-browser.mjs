import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { uiOnly } from './support/ui-only.mjs'

const server = await createServer({
  server: { host: '127.0.0.1', port: 4845, watch: null, hmr: false, open: false },
})
await server.listen()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(120000)
  await uiOnly(page)
  const errors = [],
    downloads = []
  page.on('pageerror', (err) => {
    errors.push(err.message)
    console.error(err.message)
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  page.on('request', (r) => {
    if (r.url().includes('.glb')) downloads.push(r.url())
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('[data-mode=show]').click()
  await page.locator('#session').waitFor()
  const frame = page.frames()[1],
    el = (selector) => frame.locator(selector)
  const click = (selector) => el(selector).click()
  const ready = () => frame.waitForFunction(() => !flexDebug.menu.busy && !flexDebug.view.transitioning)
  async function load(value) {
    await el('.sr-panel header select').selectOption(value)
    await ready()
  }
  const finish = async (id) => {
    await click('[data-appearance=' + id + ']')
    await ready()
    assert.equal(await el('[data-appearance=' + id + ']').getAttribute('aria-pressed'), 'true')
  }
  await click('[data-configure]')
  await ready()
  assert.equal(await el('[data-appearance=flex]').getAttribute('aria-pressed'), 'true')
  await load('showcase')
  await frame.evaluate(() => {
    const { machine, menu, camera } = flexDebug
    const originals = []
    machine.root.traverse((o) => {
      if (o.isMesh)
        originals.push({
          o,
          geometry: o.geometry,
          material: o.material,
          visible: o.visible,
          color: o.material.color?.getHex(),
        })
    })
    window.baseline = { originals, state: menu.state, pose: camera.matrixWorld.clone() }
  })
  const before = downloads.length
  await finish('aaw')
  const check = await frame.evaluate(() => {
    const { machine, menu, camera } = flexDebug
    const { originals, state, pose } = window.baseline
    const masks = []
    const protectedParts = [],
      seals = [],
      plates = [],
      colors = {},
      changed = []
    for (const { o, material, visible, geometry, color } of originals) {
      let asset = ''
      for (let n = o; n; n = n.parent)
        if (n.userData.assetKey) {
          asset = n.userData.assetKey
          break
        }
      const name = o.name,
        parent = o.parent.name
      if (material !== o.material) colors[parent + '|' + name] = o.material.color?.getHexString()
      const mask = o.geometry.getAttribute('powderMask')
      if (mask) {
        const { color, uv3 } = o.geometry.attributes
        let white = 0
        for (let i = 0; i < o.geometry.drawRange.count; ++i) {
          const expected = color.getX(i) > 0.7 && color.getY(i) > 0.7 && color.getZ(i) > 0.7
          if (mask.getX(i) !== Number(expected)) throw Error('Incorrect powder mask on ' + name)
          white += mask.getX(i)
        }
        masks.push(
          white > 0 &&
            white < o.geometry.drawRange.count &&
            !!uv3 &&
            !!material.aoMap &&
            o.material.aoMap === material.aoMap &&
            o.material.customProgramCacheKey().endsWith('/powder-mask'),
        )
      }
      if (/^FLEX_DECK_(TOP_SURROUND|FRONT_RETURN|SIDE_RETURN)/.test(name)) continue
      if (
        /^col[123]$|^ejector|^rack$|^adapter$|^lid$/.test(asset) ||
        /FLEX_DECK_|CHASSIS|CADDY|CLIP_MESH|UNDERFRAME|_HINGE_/.test(name) ||
        /^[A-D][1-4]/.test(o.userData.slot)
      ) {
        protectedParts.push(name)
        if (
          material !== o.material ||
          geometry !== o.geometry ||
          visible !== o.visible ||
          color !== o.material.color?.getHex()
        )
          changed.push(name)
      }
      if (visible && !o.visible) seals.push(parent)
      if (name.includes('FRONT_LEGEND') && o.material.map?.image instanceof HTMLCanvasElement)
        plates.push(asset)
    }
    return {
      masks,
      protected: protectedParts.length,
      changed,
      seals,
      plates,
      colors,
      pose: pose.equals(camera.matrixWorld),
      assembly: state === menu.state,
      marks:
        machine.root.getObjectByName('AAW acrylic print')?.children.length +
        machine.root.getObjectByName('AAW base lettering')?.children.length,
    }
  })
  const color = (rx, hex) => Object.entries(check.colors).some(([key, val]) => rx.test(key) && val === hex)
  console.log('Protected meshes', check.protected, 'hidden seals', check.seals.length, 'plates', check.plates)
  assert.deepEqual(check.masks, [true, true, true])
  assert.ok(check.protected > 100)
  assert.deepEqual(check.changed, [])
  assert.ok(check.assembly && check.pose)
  assert.equal(check.marks, 4)
  assert.equal(
    await frame.evaluate(() => {
      const { machine } = flexDebug
      const pane = machine.root.getObjectByName('FRONT_DOOR_CLEAR_PC_LOWER')
      const logo = pane.getObjectByName('AAW monogram'),
        powered = pane.getObjectByName('AAW powered')
      const base = machine.root.getObjectByName('AAW millipore')
      function positions() {
        machine.root.updateMatrixWorld(true)
        return [logo, powered, base].map((o) => o.matrixWorld.clone())
      }
      const a = positions()
      machine.setDoor(true)
      const b = positions()
      machine.setDoor(false)
      const c = positions()
      return (
        !a[0].equals(b[0]) &&
        !a[1].equals(b[1]) &&
        a[2].equals(b[2]) &&
        a.every((m, i) => m.equals(c[i])) &&
        logo.material.alphaTest > 0 &&
        !logo.material.transparent
      )
    }),
    true,
  )
  assert.ok(color(/FLEX_DECK_TOP_SURROUND/, '98c8e9'))
  assert.equal(check.seals.length, 10)
  assert.deepEqual(check.plates.sort(), ['eight50', 'single1000'])
  for (const [rx, hex] of [
    [/HMI_REAR_CASE/, '0066d7'],
    [/R126_FRONT_PANE_EDGE_STRAPS/, 'e3e6e9'],
    [/CARRIAGE_X_LEFT_MOUNT/, '0067bd'],
    [/CARRIAGE_X_RIGHT_MOUNT/, '0067bd'],
    [/CARRIAGE_X_MESH/, '0067bd'],
    [/^body\|/, 'e3e6e9'],
    [/^jawLeft/, '0066d7'],
    [/^jawRight/, '0066d7'],
    [/R11_NARROW_FIXED_HOUSING/, '006cc8'],
  ])
    assert.ok(color(rx, hex), String(rx) + ' ' + hex)
  await page.keyboard.press('Control+z')
  await ready()
  const restored = () =>
    frame.evaluate(
      () =>
        !flexDebug.machine.root.getObjectByName('AAW acrylic print') &&
        !flexDebug.machine.root.getObjectByName('AAW base lettering') &&
        baseline.originals.every(
          ({ o, material, geometry, visible, color }) =>
            o.material === material &&
            o.geometry === geometry &&
            visible === o.visible &&
            color === o.material.color?.getHex(),
        ),
    )
  assert.equal(await restored(), true)
  await page.keyboard.press('Control+Shift+z')
  await ready()
  assert.equal(await el('[data-appearance=aaw]').getAttribute('aria-pressed'), 'true')
  for (let i = 0; i < 3; i++) {
    await finish('flex')
    assert.equal(await restored(), true)
    await finish('aaw')
  }
  assert.equal(downloads.length, before)
  await click('[data-step=summary]')
  assert.match(await el('.sr-body').innerText(), /AAW/)
  await frame.evaluate(() => {
    const fill = CanvasRenderingContext2D.prototype.fillText
    window.sheetText = []
    CanvasRenderingContext2D.prototype.fillText = function (value, ...args) {
      if (this.canvas.width === 1440 && String(value).includes('AAW')) window.sheetText.push(value)
      return fill.call(this, value, ...args)
    }
  })
  await click('[data-photo=sheet]')
  await el('.sr-preview img').waitFor()
  assert.ok(await frame.evaluate(() => window.sheetText.length >= 2))
  await page.keyboard.press('Escape')
  await el('dialog.sr-preview').waitFor({ state: 'detached' })
  await el('.sr-files button').first().click()
  const [file] = await Promise.all([page.waitForEvent('download'), el('.sr-files button').last().click()])
  const saved = JSON.parse(await readFile(await file.path(), 'utf8'))
  assert.deepEqual(saved.appearance, { id: 'aaw' })
  await click('[data-step=appearance]')
  await finish('flex')
  await load('load')
  assert.equal(await el('[data-appearance=aaw]').getAttribute('aria-pressed'), 'true')
  // A layout with a newer ID keeps the hardware but cannot select arbitrary resources.
  await frame.evaluate(() => {
    const key = 'flex-simulator.10.1.0.layout'
    const data = JSON.parse(localStorage.getItem(key))
    data.appearance = { id: 'future-variant' }
    localStorage.setItem(key, JSON.stringify(data))
  })
  await load('load')
  assert.equal(await el('[data-appearance=flex]').getAttribute('aria-pressed'), 'true')
  assert.equal(await frame.evaluate(() => flexDebug.menu.state.left.part), 'single1000')
  await finish('aaw')
  await load('empty')
  await click('[data-step=tools]')
  for (const [slot, part] of [
    ['left', 'single50'],
    ['right', 'eight1000'],
  ]) {
    await click('[data-slot=' + slot + ']')
    await click('[data-part=' + part + ']')
    await ready()
    assert.equal(
      await frame.evaluate((part) => {
        let found = false
        flexDebug.machine.root.getObjectByName(part)?.traverse((o) => {
          if (o.name.includes('FRONT_LEGEND') && o.material.map.image instanceof HTMLCanvasElement)
            found = true
        })
        return found
      }, part),
      true,
      part,
    )
  }
  await click('[data-step=appearance]')
  await load('full')
  assert.match(await el('.sr-body').innerText(), /96/)
  // Compare installed panels across both finishes. The thermal module uses the same
  // original silver paint on its shell, which must remain separate from its Caddy.
  const panels = () => frame.evaluate(() => {
    const read = (node, material) => {
      let paint
      flexDebug.machine.root.getObjectByName(node)?.traverse(o => {
        if (o.isMesh && o.material.name === material) paint = o.material
      })
      if (!paint) throw Error('Missing surface ' + node)
      return [paint.uuid, paint.color.getHexString(), paint.metalness, paint.roughness, paint.aoMap?.uuid]
    }
    const silver = name => read(name, 'MAT_FLEX_PAINT_SILVER')
    return {
      frame: silver('STANDARD_CHASSIS_MESH'),
      temperature: silver('CADDY_DECK_FRAME_MESH'),
      shaker: silver('CADDY_TOP_FRAME_MESH'),
      cycler: silver('CADDY_U_FRAME_MESH'),
      reader: read('CADDY_SPAN_MESH', 'R124_HARDWARE_DECK'),
      shell: silver('GEN2_CONTINUOUS_U_SHELL'),
      insert: read('STANDARD_CENTER_INSERT_MESH', 'MAT_FLEX_BRUSHED_METAL_INSERT'),
    }
  })
  const installed = await panels()
  for (const name of ['frame', 'temperature', 'shaker', 'cycler', 'reader'])
    assert.deepEqual(installed[name].slice(1, 4), ['b6bcbe', 0.62, 0.38], name)
  assert.equal(installed.shell[1], 'bec1c3')
  assert.equal(installed.insert[3], 0.93)
  assert.ok(installed.frame[4] && installed.temperature[4])
  await finish('flex')
  assert.deepEqual(await panels(), installed)
  for (const [width, height] of [
    [390, 844],
    [320, 650],
    [844, 390],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height })
    await ready()
    await el('.sr-finishes img').evaluateAll((images) => Promise.all(images.map((img) => img.decode())))
    assert.ok(
      await el('.sr-panel').evaluate(
        (node) =>
          node.scrollWidth <= node.clientWidth + 1 &&
          [...node.querySelectorAll('button')].every((b) => b.scrollWidth <= b.clientWidth + 1),
      ),
      width + 'px overflow',
    )
    if (process.env.FLEX_UI_SHOTS)
      await el('.sr-panel').screenshot({ path: process.env.FLEX_UI_SHOTS + '/finish-' + width + '.png' })
  }
  assert.deepEqual(errors, [])
  console.log('Finish toggles, undo, deck, installation, storage, responsive cards and model reuse passed.')
} finally {
  await browser.close()
  await server.close()
}
