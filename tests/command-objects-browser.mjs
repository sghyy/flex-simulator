import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import reference from './reference/analyses.json' with { type: 'json' }
import wares from '../src/flex/data/wares.json' with { type: 'json' }
import hardware from '../src/flex/data/hardware.json' with { type: 'json' }

// Check the captured static object graph against the authored model catalog,
// without consulting the runtime's own location or slot resolver.
function expected(analysis) {
  const records = [...analysis.modules, ...analysis.labware]
  function resolveItem(item) {
    const parent = item.location.labwareId && records.find(other => other.id === item.location.labwareId)
    const support = parent && resolveItem(parent)
    const slot = support ? support.slot + '+' : item.location.slotName
    const entry = wares.find(row => row.key === item.loadName)
    if (item.model) assert.equal(item.model, 'flexStackerModuleV1')
    else assert.ok(entry, item.loadName)
    const local = entry ? entry.parents[parent?.loadName ?? 'deck'] : [0, 0, 0]
    const origin = support ? support.world : hardware.mounts[slot]
    assert.ok(slot && local && origin, item.id)
    return {
      id: item.id, slot, local, world: local.map((value, i) => origin[i] + value),
      parent: parent?.id, identity: item.model ?? item.definitionUri,
      asset: entry?.model ?? 'mod-tower', approximate: entry?.approximate,
    }
  }
  return records.map(resolveItem)
}

const out = process.env.FLEX_OBJECTS_CAPTURE
if (out) mkdirSync(out, { recursive: true })
const server = await createServer({
  server: { host: '127.0.0.1', port: 5422, strictPort: true, watch: null, hmr: false, open: false },
})
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 }, locale: 'zh-CN', reducedMotion: 'no-preference',
  })
  const errors = []
  const url = server.resolvedUrls.local[0]
  await page.route(/^https?:\/\//, route => {
    if (new URL(route.request().url()).origin === new URL(url).origin) return route.continue()
    errors.push('Unexpected remote request: ' + route.request().url())
    return route.abort()
  })
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', e => {
    if (e.type() === 'error' || /GL_INVALID/.test(e.text())) errors.push(e.text().slice(0, 200))
  })
  await page.goto(url)
  await page.locator('#load').waitFor({ state: 'hidden', timeout: 120000 })
  const idle = async () => {
    await page.waitForFunction(() => !flexDebug.menu.switching && !flexDebug.view.transitioning &&
      !flexDebug.menu.busy && !flexDebug.flex.engine.blocked)
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  }
  await page.evaluate(() => flexDebug.actions.environment('show'))
  await idle()
  const original = await page.evaluateHandle(() => {
    const { flex, machine } = flexDebug
    return { flex, machine, root: machine.root, chassis: machine.root.getObjectByName('device'), engine: flex.engine }
  })
  const report = { software: reference.software, commit: reference.commit, cases: {} }
  const groups = new Set(), assets = new Set()
  for (const name of ['wares', 'covered', 'stacker']) {
    const { analysis } = reference.cases.find(item => item.name === name)
    const plan = expected(analysis)
    assert.ok(analysis.commands.every(c => ['home', 'loadLabware', 'loadLid', 'loadModule'].includes(c.commandType)))
    await page.evaluate(() => flexDebug.actions.preset('empty'))
    await idle()
    await page.evaluate(index => flexDebug.actions.camera(index), name === 'stacker' ? 0 : 2)
    await idle()
    const result = await page.evaluate(async ({ analysis, plan, original }) => {
      const { prepareAnalysis } = await import('/src/flex/commands/analysis.ts')
      const { flex, machine, renderer } = flexDebug
      const { engine } = flex
      const sameHost = () => flexDebug.flex === original.flex && flexDebug.machine === original.machine &&
        flex.engine === original.engine && machine.root === original.root && !!original.chassis &&
        machine.root.getObjectByName('device') === original.chassis
      if (!sameHost() || Object.keys(flex.assembly).length || engine.devices.all.length || machine.installed.size)
        throw new Error('Expected the original Flex with an empty deck and no retained objects')
      const prepared = await prepareAnalysis(flexDebug.flex, analysis, 'simulate')
      if (!prepared.ready) throw new Error('Hardware preparation failed')
      const before = plan.map(({ slot }) => {
        const device = engine.devices.at(slot)
        return { device, group: machine.installed.get(device.id) }
      })
      const bindings = await prepared.run()
      machine.root.updateMatrixWorld(true)
      const mm = v => [v.x, -v.z, v.y].map(n => n * 1000)
      const gap = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
      const objects = plan.map(({ id, slot, asset, parent, local, world }, index) => {
        const device = engine.devices.byId(bindings[id])
        const group = machine.installed.get(device?.id)
        const model = group?.children.find(child => child.name === asset)
        if (!device || !model) throw new Error('Missing ' + asset + ' at ' + slot)
        for (let ancestor = model; ancestor; ancestor = ancestor.parent)
          if (!ancestor.visible) throw new Error('Hidden ' + asset + ' at ' + slot)
        const holder = parent ? machine.installed.get(bindings[parent]) : machine.anchors.get(slot)
        const mount = device.assemblyParent
        const localError = gap(local, mm(group.position))
        const worldError = gap(world, mm(machine.root.worldToLocal(group.getWorldPosition(group.position.clone()))))
        const materials = new Set()
        let meshCount = 0
        model.traverseVisible(node => {
          if (!node.isMesh || !node.geometry.attributes.position?.count) return
          for (const material of [node.material].flat()) {
            if (!material?.isMaterial || !material.visible || !(material.opacity > 0)) continue
            if (material.map && !material.map.image) throw new Error('Unloaded material on ' + node.name)
            materials.add(material.name || material.type)
          }
          meshCount++
        })
        return {
          id, slot: device.mount, asset: model.name, instance: device.id, group: group.uuid, model: model.uuid,
          identity: device.labware?.uri ?? device.model,
          sameInstance: device === before[index].device && group === before[index].group &&
            flex.assembly[slot]?.id === device.id && group.userData.instance === device.id && group.userData.slot === slot,
          parent: typeof mount === 'string' ? mount : mount.id, seated: group.parent === holder,
          maxErrorMm: Math.max(localError, worldError, gap(local, engine.devices.spatial.localMm(device)),
            gap(world, engine.devices.spatial.worldMm(device))),
          meshCount, materials: [...materials],
        }
      })
      return {
        sameHost: sameHost(), chassis: original.chassis.uuid, status: prepared.session.status,
        released: !engine.reserved, healthy: !engine.displayError && !renderer.getContext().isContextLost(),
        count: machine.installed.size, objects, bindings,
        commands: prepared.session.history.map(c => [c.sourceId, c.request.commandType, c.status]),
      }
    }, { analysis, plan, original })
    await idle()
    report.cases[name] = { ...result, expected: plan }
    if (out) {
      // Orbit with normal showroom controls to reveal the external tower.
      if (name === 'stacker') {
        await page.mouse.move(1040, 480)
        await page.mouse.down()
        await page.mouse.move(680, 480, { steps: 9 })
        await page.mouse.up()
      }
      await page.waitForFunction(() => !flexDebug.view.controls.moving && !flexDebug.menu.message)
      await idle()
      writeFileSync(resolve(out, 'objects.json'), JSON.stringify(report, null, 2))
      await page.screenshot({ path: resolve(out, name + '.jpg'), quality: 95 })
    }
    assert.equal(result.status, 'completed')
    assert.ok(result.sameHost && result.released && result.healthy)
    assert.equal(result.count, plan.length)
    assert.deepEqual(result.commands, analysis.commands.map(c => [c.id, c.commandType, c.status]))
    assert.equal(new Set(Object.values(result.bindings)).size, plan.length)
    for (const [i, row] of result.objects.entries()) {
      const ref = plan[i]
      assert.equal(row.id, ref.id)
      assert.equal(row.slot, ref.slot)
      assert.equal(row.identity, ref.identity)
      assert.equal(row.instance, result.bindings[ref.id])
      assert.equal(row.parent, ref.parent ? result.bindings[ref.parent] : ref.slot)
      assert.equal(row.asset, ref.asset)
      assert.ok(row.sameInstance && row.seated && row.maxErrorMm < 1e-5, ref.slot)
      assert.ok(row.meshCount > 0 && row.materials.length > 0, ref.asset)
      assert.ok(!groups.has(row.group) && !assets.has(row.model), 'Reused an installed GLB instance')
      groups.add(row.group)
      assets.add(row.model)
    }
    console.log('PASS', name, result.count, 'objects;', Math.max(...result.objects.map(o => o.maxErrorMm)), 'mm max mesh error')
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
