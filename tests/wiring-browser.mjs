import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const output = process.env.WIRING_CAPTURE_DIR
if (output) mkdirSync(output, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5383, strictPort: true, open: false, hmr: false, watch: null },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1600, height: 960 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' || /GL_INVALID|INVALID_OPERATION|Program Info Log/.test(m.text()))
      errors.push(m.text().slice(0, 400))
  })
  async function settle() {
    await page.waitForFunction(() => !window.flexDebug.menu.busy && !window.flexDebug.menu.switching)
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
  }
  async function key(k) {
    await page.keyboard.press(k)
    await settle()
  }
  async function click(title) {
    const region = await page.evaluate(
      (t) => window.flexDebug.hud.regions().find((b) => b.title === t),
      title,
    )
    assert.ok(region, '找不到 ' + title)
    await page.mouse.click(region.x, region.y)
    await settle()
  }
  async function boot() {
    await page.locator('#load').waitFor({ state: 'hidden', timeout: 90000 })
    await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
    await settle()
  }
  async function worktop() {
    await key('5')
    await click('查看三维台面')
    assert.equal(await page.evaluate(() => flexDebug.view.index), 4)
    assert.equal(await page.evaluate(() => flexDebug.menu.settingsPage), null)
  }
  // Use the application's file chooser, validation and ordinary assembly transaction.
  async function fixture(positions) {
    const lab = await page.evaluate(() => flexDebug.menu.environment === 'lab')
    if (lab) await key('e')
    await key('c')
    const chooser = page.waitForEvent('filechooser')
    await click('导入')
    await (
      await chooser
    ).setFiles({
      name: 'layout.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ format: 'flex-static/1', software: '10.1.0', positions })),
    })
    await page.waitForFunction((parts) => {
      const { state } = window.flexDebug
      return (
        Object.keys(state).length === Object.keys(parts).length &&
        Object.entries(parts).every(([slot, part]) => state[slot]?.part === part)
      )
    }, positions)
    await settle()
    await key('c')
    if (lab) await key('e')
    await worktop()
    await key('h')
  }
  // Verify merged geometry and real camera draws. Counting the plan alone would
  // miss a clipped bank, missing hub, duplicated LED or invisible meshes.
  async function probe(room, showroomPreference = true) {
    const result = await page.evaluate(async () => {
      const { scene, menu, state, view, graphics, camera, renderer, machine } = window.flexDebug
      const groups = scene.children.filter((obj) => obj.name === 'Workbench power')
      if (groups.length !== 1) throw Error('Expected exactly one power group')
      const group = groups[0]
      const hub = group.getObjectByName('Stacker power and data hub')
      const mesh = (key) => group.getObjectByName('Cable assembly · ' + key)
      const geometry = (key) => mesh(key)?.geometry.attributes.position
      // Each power brick has one small indicator and each tower lead has a red
      // mark at either end. Identify distinct centres independently of tessellation.
      function centres(key) {
        const points = geometry(key)
        const bins = []
        for (let i = 0; i < (points?.count ?? 0); i++) {
          const p = group.position.clone().fromBufferAttribute(points, i)
          let bin = bins.find((b) => b.first.distanceTo(p) < 8)
          if (!bin) {
            bin = { first: p, sum: p.clone().setScalar(0), n: 0 }
            bins.push(bin)
          }
          bin.sum.add(p)
          bin.n++
        }
        return bins.map((b) => b.sum.divideScalar(b.n))
      }
      const marks = centres('red')
      const physicalPorts = []
      if (hub) {
        for (let port = 1; port <= 4; port++) {
          const anchor = hub.getObjectByName('S' + port + '_POWER_DATA_PORT_ANCHOR')
          const point = anchor.position.clone().applyMatrix4(hub.matrix)
          // Plug mark is offset from the socket centre along the plug body.
          point.x += 11
          point.y += 7.2
          if (marks.some((p) => p.distanceTo(point) < 1)) physicalPorts.push(port)
        }
      }
      const draws = new Set()
      const restore = []
      group.traverse((node) => {
        if (!node.isMesh) return
        const before = node.onAfterRender
        node.onAfterRender = function (...args) {
          if (args[2] === camera) draws.add(node.parent === hub ? 'hub' : node.name)
          return before.apply(this, args)
        }
        restore.push(() => {
          node.onAfterRender = before
        })
      })
      try {
        const start = window.flexDebug.frames
        view.controls.dispatchEvent({ type: 'change' })
        for (let i = 0; i < 120 && window.flexDebug.frames === start; i++)
          await new Promise(requestAnimationFrame)
        if (window.flexDebug.frames === start) throw Error('Scene did not redraw')
      } finally {
        restore.forEach((fn) => fn())
      }
      return {
        chosen: graphics.getSettings().peripherals,
        effective: graphics.getEffectiveSettings().peripherals,
        visible: group.visible,
        room: menu.environment,
        plan: group.userData.wiring,
        towers: Object.keys(state)
          .filter((s) => state[s].part.startsWith('stacker'))
          .sort(),
        expected: Object.keys(state)
          .filter((s) => ['shaker', 'temperature', 'cycler'].includes(state[s].part))
          .sort(),
        lights: centres('led').map((p) => p.toArray()),
        marks: marks.length,
        physicalPorts,
        hubs: group.children.filter((obj) => obj.name === 'Stacker power and data hub').length,
        pendant: !!group.getObjectByName('Emergency Stop Pendant'),
        installed: [...machine.installed.keys()].sort(),
        ids: Object.values(state)
          .map((e) => e.id)
          .sort(),
        draws: [...draws],
        gl: renderer.getContext().getError(),
      }
    })
    const { plan, towers, expected, draws } = result
    const enabled = room === 'lab' || showroomPreference
    assert.equal(result.room, room)
    assert.deepEqual(
      [result.chosen, result.effective, result.visible],
      [showroomPreference, enabled, enabled],
    )
    assert.equal(result.gl, 0)
    assert.deepEqual(result.installed, result.ids)
    assert.deepEqual(plan.powered.map((p) => p.slot).sort(), expected)
    assert.deepEqual(plan.stacks.map((p) => p.slot).sort(), towers)
    assert.deepEqual(
      result.physicalPorts,
      towers.map((s) => 'ABCD'.indexOf(s[0]) + 1),
    )
    assert.equal(result.hubs, Number(towers.length > 0))
    assert.equal(result.pendant, room === 'lab' && towers.length > 0)
    assert.equal(result.marks, towers.length * 2)
    assert.equal(result.lights.length, expected.length)
    if (enabled) {
      assert.ok(draws.includes('Cable assembly · ac'))
      assert.equal(draws.includes('hub'), towers.length > 0)
      assert.equal(draws.includes('Cable assembly · red'), towers.length > 0)
      assert.equal(draws.includes('Cable assembly · ribs'), expected.length > 0)
    } else assert.deepEqual(draws, [])
    return result
  }
  async function photograph(name, pose) {
    if (!output) return
    await page.evaluate((p) => {
      const {
        view: { controls },
        camera,
      } = window.flexDebug
      controls.target.fromArray(p)
      camera.position.fromArray(p, 3)
      camera.zoom = p[6]
      camera.updateProjectionMatrix()
      controls.update()
      controls.dispatchEvent({ type: 'change' })
    }, pose)
    await page.mouse.move(1, 1)
    await settle()
    await page.screenshot({ path: join(output, name + '.png') })
  }
  const snapshot = () =>
    page.evaluate(() => {
      const { scene, machine, menu, state } = window.flexDebug
      return {
        root: machine.root.uuid,
        state,
        stock: menu.stock,
        visible: scene.getObjectByName('Workbench items').children.map((child) => child.userData.benchId),
        bin: scene.getObjectByName('External receptacle').visible,
        zones: scene.getObjectByName('Workbench markings').visible,
        undo: menu.canUndo,
        redo: menu.canRedo,
      }
    })
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await boot()
  await key('w')
  await click('满台示例')
  await click('确认载入')
  const demo = await snapshot()
  assert.equal(demo.stock.length, 23)
  assert.equal(demo.bin, true)
  assert.equal(demo.zones, true)
  const original = await probe('show')
  await key('g')
  await click('图形 · 场景细节')
  await click('外接配件与线缆')
  await click('画质预设 流畅')
  await click('画质预设 自动')
  await click('保存设置')
  await key('Escape')
  assert.deepEqual(await snapshot(), demo)
  assert.deepEqual((await probe('show', false)).plan, original.plan)
  await key('b')
  assert.equal((await snapshot()).zones, false)
  await key('b')
  await key('Control+z')
  assert.deepEqual((await snapshot()).stock, [])
  await key('Control+Shift+z')
  assert.deepEqual(await snapshot(), demo)
  await key('m')
  const full = await snapshot()
  assert.equal(Object.keys(full.state).length, 22)
  assert.deepEqual(full.stock, demo.stock)
  const showroom = await probe('show', false)
  await key('e')
  await worktop()
  const mixed = await probe('lab', false)
  assert.equal(mixed.plan.readers.length, 1)
  assert.deepEqual(mixed.plan, showroom.plan)
  assert.equal((await snapshot()).visible.length, 5)
  // The last graphics tab opened was Scene details. Neither this tab
  // nor the previously selected switch can remain interactive in the lab.
  await key('g')
  const labels = await page.evaluate(() => flexDebug.hud.regions().map((r) => r.title))
  assert.ok(labels.includes('图形 · 画面'))
  assert.ok(!labels.includes('图形 · 场景细节'))
  assert.ok(!labels.includes('外接配件与线缆'))
  await key('Escape')
  await key('1')
  await key('e')
  assert.deepEqual((await probe('show', false)).plan, showroom.plan)
  await key('c')
  await click('保存')
  await click('恢复空载')
  assert.deepEqual((await snapshot()).state, {})
  await click('读取')
  await key('c')
  await key('e')
  await worktop()
  const restored = await snapshot()
  assert.equal(restored.stock.length, 23)
  assert.deepEqual((await probe('lab', false)).plan, mixed.plan)
  await key('g')
  await click('画质预设 流畅')
  await click('画质预设 自动')
  await key('Escape')
  assert.deepEqual(await snapshot(), restored)
  assert.deepEqual((await probe('lab', false)).plan, mixed.plan)
  await key('Control+z')
  assert.deepEqual((await snapshot()).state, {})
  await probe('lab', false)
  await key('Control+Shift+z')
  assert.deepEqual((await snapshot()).state, restored.state)
  await page.reload()
  await boot()
  await worktop()
  await probe('show', false)
  await key('g')
  await click('还原默认')
  await key('Escape')
  await probe('show')

  // Visual stress fixtures only. They do not represent validated hardware configurations.
  const left = { A1: 'temperature', B1: 'shaker', C1: 'temperature', D1: 'shaker' }
  const rows = [...'ABCD']
  for (const room of ['show', 'lab']) {
    if (room === 'lab') await key('e')
    for (let mask = 0; mask < 16; mask++) {
      const letters = rows.filter((_, index) => mask & (1 << index))
      const towers = Object.fromEntries(letters.map((r) => [r + '3', 'stacker']))
      await fixture({ ...left, ...towers })
      const observed = await probe(room)
      assert.equal(observed.towers.length, letters.length)
      await key('b')
      const name = room + '-' + String(mask).padStart(2, '0') + '-' + (letters.join('') || 'none')
      await photograph(name, [0.68, -0.042, -0.471, 1.95, 1.34, -1.164, 1.12])
    }
    await fixture({ ...left, A3: 'shaker', B3: 'temperature', C3: 'shaker', D3: 'temperature' })
    assert.equal((await probe(room)).lights.length, 8)
    await key('b')
    await photograph(
      room + '-supplies',
      room === 'lab'
        ? [-1.15, -0.1, -0.72, -1.55, 0.77, -1.392, 0.92]
        : [0.005, -0.078, -0.86, 0.43, 0.37, -1.75, 1.1],
    )
    console.log(room, '16 tower layouts and 8-supply fixture passed')
  }
  assert.deepEqual(errors, [])
  console.log('Lab wiring, showroom visibility, hidden edits, persistence and WebGL passed')
} finally {
  await browser?.close()
  await server.close()
}
