import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const server = await createServer({
  server: { host: '127.0.0.1', port: 5197, open: false, hmr: false, watch: null },
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1280, height: 800 },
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
  const settle = async () => {
    await page.waitForFunction(() => !window.flexDebug.menu.busy)
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(0)))),
    )
  }
  const click = async (title) => {
    const target = await page.evaluate(
      (label) => window.flexDebug.hud.regions().find((r) => r.title === label),
      title,
    )
    assert.ok(target, '找不到按钮 ' + title)
    await page.mouse.click(target.x, target.y)
    await settle()
  }
  const getState = () => page.evaluate(() => window.flexDebug.state)
  const titles = () => page.evaluate(() => flexDebug.hud.regions().map((r) => r.title))
  const checkMainTools = async () => {
    const available = await titles()
    assert.ok(available.includes('设置'))
    for (const label of ['工作台', '查看三维台面', '台前', '台面清单']) {
      assert.ok(!available.includes(label), label + ' 不应常驻主视图')
    }
  }
  const inspect = () =>
    page.evaluate(() => {
      const d = window.flexDebug
      return {
        root: d.machine.root.uuid,
        state: d.state,
        open: d.menu.open,
        slot: d.menu.selected,
        camera: d.camera.matrixWorld.toArray(),
        screen: d.machine.screen.canvas.toDataURL(),
        rooms: d.scene.children.filter((n) => ['Laboratory', 'Gallery'].includes(n.name)).length,
      }
    })
  async function switchTo(name, id) {
    await click(name)
    await page.waitForFunction(
      (value) => window.flexDebug.studio.active === value && !window.flexDebug.menu.switching,
      id,
    )
    await settle()
    assert.equal(await page.evaluate(() => window.flexDebug.renderer.getContext().getError()), 0)
  }
  const original = await page.evaluate(() => window.flexDebug.machine.root.uuid)
  assert.deepEqual(Object.keys(await getState()), ['A3'])
  await page.evaluate(() => flexDebug.actions.preset('showcase'))
  await settle()
  const initial = await getState()
  await checkMainTools()
  await page.mouse.move(400, 320)
  const distance = () =>
    page.evaluate(() => {
      const d = window.flexDebug
      return d.camera.position.distanceTo(d.view.controls.target)
    })
  const far = await distance()
  await page.mouse.wheel(0, -240)
  await page.waitForFunction((start) => {
    const d = window.flexDebug
    return d.camera.position.distanceTo(d.view.controls.target) < start
  }, far)
  const close = await distance()
  await page.mouse.wheel(0, 240)
  await page.waitForFunction((start) => {
    const d = window.flexDebug
    return d.camera.position.distanceTo(d.view.controls.target) > start
  }, close)
  await settle()
  assert.deepEqual(await getState(), initial)
  assert.equal(await page.evaluate(() => window.flexDebug.renderer.getContext().getError()), 0)
  await click('整机')
  await page.mouse.move(400, 320)
  await page.mouse.down()
  await page.mouse.move(481, 354, { steps: 3 })
  await page.mouse.up()
  await settle()
  assert.ok(Math.abs(await page.evaluate(() => window.flexDebug.camera.position.x + 0.828)) > 0.01)
  await click('整机')
  await page.mouse.click(870, 346)
  await settle()
  assert.equal(await page.evaluate(() => window.flexDebug.view.index), 3)
  const display = () => page.evaluate(() => window.flexDebug.machine.screen.canvas.toDataURL())
  const home = await display()
  await page.mouse.click(660, 180)
  await settle()
  const mounts = await display()
  assert.equal(mounts, home, 'Showroom display is read-only')
  await click('甲板')
  await page.mouse.click(400, 285)
  await settle()
  assert.equal(await page.evaluate(() => window.flexDebug.menu.selected), 'B1')
  await click('移动到空位')
  await click('选择C2')
  assert.match(await page.locator('#hint').textContent(), /占用/)
  assert.deepEqual(await getState(), initial)
  await click('选择A3')
  assert.equal((await getState()).A3.id, initial.B1.id)
  await click('移除部件')
  await click('取消变更')
  assert.equal((await getState()).A3.id, initial.B1.id)
  await click('移除部件')
  await click('确认变更')
  assert.ok(!(await getState()).A3)
  await click('恢复空载')
  assert.deepEqual(await getState(), {})
  assert.notEqual(await display(), mounts)
  await click('选择左安装位')
  await click('单通道 50 µL')
  await click('确认变更')
  assert.equal((await getState()).left.part, 'single50')
  await click('八通道 1000 µL')
  await click('确认变更')
  assert.equal((await getState()).left.part, 'eight1000')
  await click('移动到空位')
  await click('选择右安装位')
  assert.equal((await getState()).right.part, 'eight1000')
  assert.ok(!(await getState()).left)
  await click('选择C3')
  await click('带盖空盒')
  await click('确认变更')
  assert.equal((await getState()).C3.part, 'covered')
  await click('展示配置')
  await click('打开舱门')
  const before = await inspect()
  assert.equal(before.rooms, 1)
  await switchTo('实验室', 'lab')
  await checkMainTools()
  const lab = await inspect()
  assert.deepEqual(lab, { ...before, slot: null, camera: lab.camera, screen: lab.screen })
  assert.notDeepEqual(lab.camera, before.camera)
  await page.keyboard.press('e')
  await page.waitForFunction(() => window.flexDebug.studio.active === 'show')
  await settle()
  assert.deepEqual(await inspect(), { ...before, slot: null })
  await click('配置')
  await click('合上舱门')
  await click('关闭配置')
  await click('整机')
  assert.equal(await display(), mounts)
  assert.equal(await page.evaluate(() => window.flexDebug.machine.root.uuid), original)
  assert.equal(
    await page.evaluate(() => window.flexDebug.scene.children.filter((o) => o.name === 'Flex').length),
    1,
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await settle()
  await checkMainTools()
  await click('配置')
  await click('关闭配置')
  await page.setViewportSize({ width: 1440, height: 900 })
  await settle()
  await click('配置')
  await click('恢复空载')
  await click('选择D2')
  await click('金属适配器')
  await click('确认变更')
  await click('层位 D2+')
  await click('标准 · 200 µL')
  await click('确认变更')
  await click('层位 D2++')
  await click('枪头盒盖')
  await click('确认变更')
  const triple = await getState()
  await click('保存')
  await click('层位 D2')
  await click('移动到空位')
  await click('选择C2')
  assert.equal((await getState())['C2++'].id, triple['D2++'].id)
  await click('撤销')
  assert.deepEqual(await getState(), triple)
  await click('重做')
  assert.equal((await getState())['C2++'].id, triple['D2++'].id)
  await click('读取')
  assert.equal((await getState())['D2+'].part, 'plain-200ul')
  await click('选择A3')
  await click('分类 固定件')
  await click('扩展板')
  await click('确认变更')
  const picked = await page.evaluate(() => {
    const d = flexDebug
    const cam = d.camera.clone()
    cam.clearViewOffset()
    cam.position.set(0.556, 0.194, -0.364)
    cam.lookAt(0.556, 0.0145, -0.364)
    cam.updateMatrixWorld()
    return d.machine.pick(0, 0, cam, true)?.slot
  })
  assert.equal(picked, 'A4')
  await click('选择A4')
  await click('下一页')
  await click('滤芯 · 1000 µL')
  await click('确认变更')
  assert.equal((await getState()).A4.part, 'filter-1000ul')
  await click('定位选中位置')
  await click('选择A3')
  await click('移除部件')
  await click('确认变更')
  assert.ok(!(await getState()).A4)
  await click('选择右安装位')
  await click('96 通道 200 µL')
  await click('确认变更')
  assert.equal((await getState()).left.part, 'head200')
  assert.ok(!(await getState()).right)
  await click('满配展示')
  const populated = await getState()
  assert.equal(Object.keys(populated).length, 22)
  assert.equal(populated.roof.part, 'hepa')
  assert.equal(await page.evaluate(() => flexDebug.machine.installed.size), 22)
  await switchTo('实验室', 'lab')
  assert.deepEqual(await getState(), populated)
  await switchTo('展厅', 'show')
  await click('配置')
  await click('真空与扩展')
  assert.equal((await getState()).A3.part, 'vacuumShort')
  await click('读板与堆栈')
  assert.equal((await getState()).B3.part, 'stackerMagnetic')
  await click('恢复空载')
  assert.equal(await page.evaluate(() => flexDebug.machine.installed.size), 0)
  await click('关闭配置')
  // Hold a staged load over one user cancellation. A late compile must
  // neither install the candidate nor replace the active scene.
  await page.evaluate(() => {
    const d = window.flexDebug
    const compile = d.renderer.compileAsync
    d.renderer.compileAsync = function (candidate, camera, scene) {
      if (candidate === scene) return compile.call(this, candidate, camera, scene)
      d.renderer.compileAsync = compile
      return new Promise((resolve) => {
        d.resume = () => resolve(candidate)
      })
    }
  })
  await page.keyboard.press('m')
  await page.waitForFunction(() => !!window.flexDebug.resume)
  assert.equal(await page.evaluate(() => flexDebug.machine.installed.size), 0)
  await page.evaluate(() => {
    flexDebug.actions.cancel()
    flexDebug.resume()
  })
  await settle()
  assert.equal(await page.evaluate(() => flexDebug.machine.installed.size), 0)
  assert.deepEqual(await getState(), {})
  await page.keyboard.press('m')
  await settle()
  assert.equal(Object.keys(await getState()).length, 22)
  assert.equal(await page.evaluate(() => flexDebug.menu.selected), null)
  // The worktop and floor prop follow the room. Showing a plan cannot change the assembly.
  const bench = () =>
    page.evaluate(() => {
      const d = window.flexDebug
      const plan = d.scene.getObjectByName('Workbench markings')
      const bin = d.scene.getObjectByName('External receptacle')
      const top = d.scene.getObjectByName('Baked worktop')
      top.geometry.computeBoundingBox()
      return {
        visible: plan.visible,
        panels: plan.children.length,
        bin: bin.visible,
        floor: Math.round(bin.position.y * 1000),
        front: Math.round(top.localToWorld(top.geometry.boundingBox.max.clone()).z * 1000),
        camera: d.view.index,
      }
    })
  async function viewWorktop(shortcut = false) {
    const previous = await bench()
    const pose = await page.evaluate(() => flexDebug.camera.matrixWorld.toArray())
    if (shortcut) {
      await page.keyboard.press('5')
      await settle()
    } else {
      await click('设置')
      await click('工作台')
    }
    // The map may reframe the viewport for the panel. The physical camera
    // and the 3D markings must only move on explicit entry to the 3D tool.
    assert.equal(await page.evaluate(() => flexDebug.menu.settingsPage), 'workbench')
    assert.deepEqual(await bench(), previous)
    assert.deepEqual(await page.evaluate(() => flexDebug.camera.matrixWorld.toArray()), pose)
    await click('查看三维台面')
    assert.equal(await page.evaluate(() => flexDebug.menu.settingsPage), null)
    const available = await titles()
    for (const label of ['台前', '台面清单', '隐藏分区']) assert.ok(available.includes(label), label)
  }
  await page.evaluate(() => window.flexDebug.actions.preset('optics'))
  await settle()
  const assembled = await getState()
  await switchTo('展厅', 'show')
  await viewWorktop()
  const shown = { visible: true, panels: 1, bin: true, floor: -1122, front: 100, camera: 4 }
  assert.deepEqual(await bench(), shown)
  await click('台前')
  assert.deepEqual(await bench(), { ...shown, camera: 5, visible: false })
  await viewWorktop(true)
  await click('隐藏分区')
  assert.deepEqual(await bench(), { ...shown, visible: false })
  await page.keyboard.press('b')
  await switchTo('实验室', 'lab')
  assert.deepEqual(await bench(), { ...shown, floor: -1053, camera: 0, visible: false })
  await viewWorktop()
  assert.deepEqual(await bench(), { ...shown, floor: -1053 })
  await switchTo('展厅', 'show')
  assert.deepEqual(await bench(), shown)
  await page.keyboard.press('1')
  await settle()
  assert.deepEqual(await bench(), { ...shown, visible: false, camera: 0 })
  assert.deepEqual(await getState(), assembled)
  assert.equal(await page.evaluate(() => window.flexDebug.machine.root.uuid), original)
  await viewWorktop(true)
  await page.evaluate(() => window.flexDebug.actions.preset('empty'))
  await settle()
  assert.deepEqual(await bench(), { ...shown, bin: false })
  await page.evaluate(() => window.flexDebug.actions.history('undo'))
  await settle()
  assert.deepEqual(await bench(), shown)
  assert.deepEqual(await getState(), assembled)
  await page.waitForTimeout(2800)
  const frames = await page.evaluate(() => window.flexDebug.frames)
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => window.flexDebug.frames), frames)
  assert.deepEqual(errors, [])
  console.log(
    '通过浏览器检查，包含双场景切换、滚轮缩放、旋转、机位、屏幕、配置、冲突、恢复、窄屏、组合移位、撤销重做、持久化、扩展板、双安装位、预编译时取消、满配、工作台二维地图、三维分区、台沿与收集桶和静止停绘',
  )
} finally {
  await browser?.close()
  await server.close()
}
