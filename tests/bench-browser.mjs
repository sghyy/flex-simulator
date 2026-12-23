import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5367, strictPort: true, open: false, hmr: false },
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
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (entry) => {
    if (entry.type() === 'error' || /GL_INVALID/.test(entry.text())) errors.push(entry.text())
  })
  await page.goto(server.resolvedUrls.local[0] + '?direct-scene')
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 90000 })
  await page.evaluate(() => flexDebug.preferences.setGeneral({ language: 'zh-CN' }))
  async function settle() {
    await page.waitForFunction(() => !window.flexDebug.menu.busy && !window.flexDebug.menu.switching)
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    )
  }
  async function key(value) {
    await page.keyboard.press(value)
    await settle()
  }
  async function click(title) {
    const buttons = await page.evaluate(() => window.flexDebug.hud.regions())
    const button = buttons.find((b) => b.title === title)
    assert.ok(button, '找不到按钮 ' + title + '，当前可选 ' + buttons.map((b) => b.title).join('、'))
    await page.mouse.click(button.x, button.y)
    await settle()
  }
  // Project a local centre through the live camera, then send ordinary pointer
  // events. With markings off, only a ray hit on the loose piece can select it.
  async function pick(spot, height = 0) {
    const point = await page.evaluate(
      async ({ spot, height }) => {
        const { spots } = await import('/src/bench/layout.ts')
        const { benchOrigin } = await import('/src/world/worktop.ts')
        const { camera, menu, renderer } = window.flexDebug
        const place = spots(menu.environment).find((p) => p.id === spot)
        const world = benchOrigin.clone()
        world.x += place.x / 1000
        world.y += height
        world.z += place.z / 1000
        const ndc = world.project(camera)
        const rect = renderer.domElement.getBoundingClientRect()
        return [rect.left + ((ndc.x + 1) * rect.width) / 2, rect.top + ((1 - ndc.y) * rect.height) / 2]
      },
      { spot, height },
    )
    await page.mouse.click(...point)
    await settle()
  }
  const tray = () => page.evaluate(() => window.flexDebug.menu.tray)
  const root = await page.evaluate(() => window.flexDebug.machine.root.uuid)
  async function snapshot() {
    const result = await page.evaluate(async () => {
      const { spotAt } = await import('/src/bench/layout.ts')
      const { menu, scene, machine, state, renderer } = window.flexDebug
      const visible = scene.getObjectByName('Workbench items').children.map((group) => {
        const { x, z } = group.position
        const spot = spotAt(menu.environment, x * 1000, z * 1000)
        return [spot?.id, group.userData.benchId, group.name]
      })
      return {
        root: machine.root.uuid,
        room: menu.environment,
        state,
        stock: menu.stock,
        visible,
        installed: [...machine.installed.keys()].sort(),
        gl: renderer.getContext().getError(),
      }
    })
    const { state, stock, visible, room } = result
    assert.equal(result.root, root)
    assert.equal(result.gl, 0)
    assert.deepEqual(
      result.installed,
      Object.values(state)
        .map((i) => i.id)
        .sort(),
    )
    const bySpot = {}
    for (const [place, id, part] of visible) {
      assert.ok(place && !bySpot[place], '工作台模型越界或位置重复')
      assert.ok(!result.installed.includes(id), '同一物件同时出现在工作台和设备内')
      const entry = stock.find((e) => e.item.id === id)
      assert.equal(entry?.item.part, part)
      bySpot[place] = id
    }
    assert.equal(new Set(Object.values(bySpot)).size, visible.length)
    return { state, stock, room, bySpot }
  }

  async function checkPower(full, lab) {
    const result = await page.evaluate(() => {
      const groups = window.flexDebug.scene.children.filter((child) => child.name === 'Workbench power')
      const has = (name) => !!groups[0]?.getObjectByName(name)
      return {
        count: groups.length,
        ac: has('Cable assembly · ac'),
        supplies: has('Cable assembly · ribs'),
        hub: has('Stacker power and data hub'),
        pendant: has('Emergency Stop Pendant'),
        suppliesOnDeck: groups[0]?.userData.wiring.powered.length,
      }
    })
    assert.deepEqual(result, {
      count: 1,
      ac: true,
      supplies: full,
      hub: full,
      pendant: full && lab,
      suppliesOnDeck: full ? 2 : 0,
    })
  }

  await settle()
  const empty = await snapshot()
  const view = () =>
    page.evaluate(() => {
      const { view, camera, scene } = flexDebug
      return {
        index: view.index,
        pose: camera.matrixWorld.toArray(),
        markings: scene.getObjectByName('Workbench markings').visible,
      }
    })
  const titles = () => page.evaluate(() => flexDebug.hud.regions().map((r) => r.title))
  const start = await view()
  assert.ok(!(await titles()).includes('工作台'))
  await key('5')
  assert.equal(await page.evaluate(() => flexDebug.menu.settingsPage), 'workbench')
  assert.ok((await titles()).includes('查看三维台面'))
  assert.deepEqual(await view(), start)
  await key('5')
  assert.equal(await page.evaluate(() => flexDebug.menu.settingsPage), null)
  assert.ok(!(await titles()).includes('查看三维台面'))
  assert.deepEqual(await view(), start)
  await key('6')
  const front = await view()
  assert.equal(front.index, 5)
  await key('5')
  assert.deepEqual(await view(), front)
  await click('查看三维台面')
  const overhead = await view()
  assert.equal(overhead.index, 4)
  assert.equal(overhead.markings, true)
  assert.notDeepEqual(overhead.pose, front.pose)
  await click('台面清单')
  assert.equal((await tray()).mode, 'list')
  await key('Escape')
  assert.equal(await tray(), null)
  assert.deepEqual(await snapshot(), empty)
  await pick('p1')
  assert.equal((await tray()).mode, 'library')
  await click('带盖空盒')
  const supplied = await snapshot()
  const box = supplied.stock[0].item
  assert.equal(box.part, 'covered')
  assert.deepEqual(supplied.bySpot, { p1: box.id })
  assert.deepEqual(supplied.state, empty.state)
  await key('b')
  assert.equal(await page.evaluate(() => window.flexDebug.menu.zones), false)
  await pick('p1', 0.06)
  assert.equal((await tray()).id, box.id)
  await click('装入 A2')
  assert.equal((await tray()).target, 'A2')
  await key('Escape')
  assert.deepEqual(await snapshot(), supplied)
  await key('b')
  await pick('p1', 0.06)
  await click('装入 A2')
  await click('确认装入')
  const installed = await snapshot()
  assert.deepEqual(installed.state.A2, box)
  assert.deepEqual(installed.bySpot, {})
  assert.deepEqual(installed.stock, [])
  await key('Control+z')
  assert.deepEqual(await snapshot(), supplied)
  await key('Control+Shift+z')
  assert.deepEqual(await snapshot(), installed)
  await pick('p1')
  await click('从甲板取回')
  await click('取回 A2')
  assert.deepEqual(await snapshot(), supplied)
  await key('Control+z')
  assert.deepEqual(await snapshot(), installed)

  // A candidate that finishes after cancellation must not create a ghost object.
  await page.evaluate(() => {
    const d = window.flexDebug
    const prepare = d.bench.prepare
    d.bench.prepare = async (...args) => {
      d.bench.prepare = prepare
      const candidate = await prepare(...args)
      return new Promise((resolve) => {
        d.releaseCandidate = () => resolve(candidate)
      })
    }
    d.actions.stockChange({ kind: 'supply', spot: 'p1', part: 'rack' })
  })
  await page.waitForFunction(() => !!window.flexDebug.releaseCandidate)
  await page.keyboard.press('Escape')
  await page.evaluate(() => {
    window.flexDebug.releaseCandidate()
    delete window.flexDebug.releaseCandidate
  })
  await settle()
  assert.deepEqual(await snapshot(), installed)

  // Fail just one candidate model, leaving other asset requests intact.
  await page.evaluate(() => {
    const { machine, actions } = window.flexDebug
    const piece = machine.piece
    machine.piece = async () => {
      machine.piece = piece
      throw new Error('模拟工作台资源加载失败')
    }
    actions.stockChange({ kind: 'supply', spot: 'p1', part: 'rack' })
  })
  await settle()
  assert.match(await page.locator('#hint').textContent(), /模拟工作台资源加载失败/)
  assert.deepEqual(await snapshot(), installed)

  await key('i')
  assert.equal((await tray()).mode, 'list')
  await click('满台示例')
  assert.equal((await tray()).mode, 'sample')
  assert.deepEqual(await snapshot(), installed)
  await click('确认载入')
  const demo = await snapshot()
  const pins = Object.fromEntries(demo.stock.filter((e) => e.pin).map((e) => [e.pin, e.item.id]))
  const queue = demo.stock.filter((e) => !e.pin).map((e) => e.item.id)
  assert.equal(
    queue.length,
    20,
    '载入示例后未显示 20 件交接物品，' + (await page.locator('#hint').textContent()),
  )
  assert.equal(Object.keys(pins).length, 3)
  assert.equal(Object.keys(demo.state).length, 21)
  assert.equal(demo.room, 'show')
  await checkPower(true, false)
  assert.deepEqual(demo.bySpot, { p1: pins.p1, a: queue[0] })
  await key('Control+z')
  assert.deepEqual(await snapshot(), installed)
  await key('Control+Shift+z')
  assert.deepEqual(await snapshot(), demo)
  await key('e')
  assert.deepEqual(await snapshot(), {
    ...demo,
    room: 'lab',
    bySpot: { ...pins, a: queue[0], b: queue[1] },
  })
  await checkPower(true, true)
  await key('i')
  for (let i = 0; i < 4; i++) await click('下一页')
  await click('优先交接 20')
  const priority = await snapshot()
  assert.deepEqual(priority.bySpot, { ...pins, a: queue.at(-1), b: queue[0] })
  await key('e')
  assert.deepEqual(await snapshot(), {
    ...priority,
    room: 'show',
    bySpot: { p1: pins.p1, a: queue.at(-1) },
  })
  await key('Control+z')
  assert.deepEqual(await snapshot(), demo)
  await key('Control+Shift+z')
  await key('e')
  assert.deepEqual(await snapshot(), priority)
  await pick('a', 0.02)
  await click('选择甲板位 D2')
  await click('确认装入')
  const moved = await snapshot()
  assert.equal(moved.state.D2.id, queue.at(-1))
  assert.equal(moved.stock.length, 22)
  assert.deepEqual(moved.bySpot, { ...pins, a: queue[0], b: queue[1] })
  await key('e')
  await key('c')
  await click('保存')
  await click('恢复空载')
  await checkPower(false, false)
  await click('读取')
  await key('c')
  await key('e')
  const restored = await snapshot()
  const summary = (s) => ({
    state: Object.fromEntries(Object.entries(s.state).map(([slot, p]) => [slot, p.part])),
    stock: s.stock.map(({ item, pin, number }) => [item.part, pin, number]),
  })
  assert.deepEqual(summary(restored), summary(moved))
  await checkPower(true, true)
  await key('i')
  await click('选择交接 A')
  await settle()
  await page.waitForTimeout(500)
  const frames = await page.evaluate(() => window.flexDebug.frames)
  await page.waitForTimeout(420)
  assert.equal(await page.evaluate(() => window.flexDebug.frames), frames)
  assert.deepEqual(errors, [])
  console.log(
    '工作台实测通过，覆盖地图开关、台前与三维台面、清单、取件、实体点选、预览与取消、装入、异常回滚、外设显隐、双环境交接和撤销重做',
  )
} finally {
  await browser?.close()
  await server.close()
}
