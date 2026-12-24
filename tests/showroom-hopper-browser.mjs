import { createServer } from 'vite'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { uiOnly } from './support/ui-only.mjs'

const server = await createServer({
  server: { host: '127.0.0.1', port: 4849, watch: null, hmr: false, open: false },
})
await server.listen()
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(60000)
  if(!process.env.STACK_RENDER) await uiOnly(page)
  const errors = []
  page.on('pageerror', (err) => {
    errors.push(err.message)
    console.error(err.message)
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('[data-mode=show]').click()
  await page.locator('#session').waitFor()
  const frame = page.frames()[1],
    el = (selector) => frame.locator(selector)
  const click = (selector) => el(selector).click()
  const ready = () => frame.waitForFunction(() => !flexDebug.menu.busy && !flexDebug.view.transitioning)
  const edit=async selector=>{await click(selector);await ready()}
  await edit('[data-configure]')
  await edit('[data-step=deck]')
  assert.equal(await el('.sr-grid [data-slot]:enabled').count(),16)
  await edit('[data-slot=D4]')
  assert.equal(await el('[data-part=staging]').count(),1)
  await edit('[data-part=stacker]')
  const shell = await frame.evaluate(() => {
    const { machine, state } = flexDebug
    const tower = machine.installed.get(state.D3.id)
    const finish = (o) => {
      const m = o.material
      return [m.name, m.color.getHex(), m.roughness, m.metalness, m.clearcoat, m.clearcoatRoughness,
        m.normalScale.toArray(), !!m.normalMap, !!m.roughnessMap, !!m.metalnessMap, m.specularIntensity]
    }
    let host, black, deck
    machine.root.getObjectByName('device').traverse((o) => {
      if (o.material?.name === 'MAT_FLEX_PAINT_SILVER') host = finish(o)
      if (o.material?.name === 'MAT_FLEX_PAINT_BLACK' && !o.material.map) black = finish(o)
    })
    machine.root.getObjectByName('STANDARD_CHASSIS_MESH').traverse((o) => {
      if (o.material?.name === 'MAT_FLEX_PAINT_SILVER') deck = finish(o)
    })
    const coats = (names) => names.map((name) => finish(tower.getObjectByName(name)))
    return {
      host, black, deck,
      dark: coats(['METAL_PANEL_OUTER_PANE_MESH', 'ACCESS_COVER_FACE_MESH', 'LED_PORCH_MESH',
        'TRACK_DARK_SURFACE_MESH', 'MAGNET_CARRIAGE_MESH']),
      silver: coats(['SHUTTLE_ANODIZED_PALLET_MESH', 'SHUTTLE_CORNER_GUIDE_1_MESH',
        'TRACK_LOWER_BEAM_MESH', 'LIFT_PLATEN_MESH']),
      tower: finish(tower.getObjectByName('TOWER_OUTER_SERVICE_PANEL_MESH')),
      lower: machine.root.getObjectByName('WINDOW_R_LOWER').visible,
      upper: machine.root.getObjectByName('WINDOW_R_UPPER').visible,
      covers: [...'ABCD'].filter((row) => tower.getObjectByName('mod-cover-' + row).visible),
      panel: tower.getObjectByName('METAL_PANEL_OUTER_PANE_MESH').material.transparent,
    }
  })
  assert.deepEqual(shell.tower, shell.host)
  for (const paint of shell.dark) assert.deepEqual(paint, shell.black)
  for (const paint of shell.silver) assert.deepEqual(paint, shell.deck)
  assert.equal(shell.lower, false)
  assert.equal(shell.upper, true)
  assert.deepEqual(shell.covers, ['A', 'B', 'C'])
  assert.equal(shell.panel, false)
  const inventory=()=>frame.evaluate(()=>flexDebug.state.D3?.inventory)
  assert.ok(await el('[data-hopper]').isVisible())
  await el('[data-hopper]').selectOption('filter-200ul')
  await ready()
  assert.equal((await inventory()).count,1)
  await edit('.sr-hopper button:has-text("Fill")')
  assert.equal((await inventory()).count,6)
  const snapshot=()=>frame.evaluate(()=>{
    const {state,machine}=flexDebug, g=machine.installed.get(state.D3.id)
    return {bottom:g.getObjectByName('hopper.bottom').position.toArray(),
      instances:g.getObjectByName('hopper.remaining').children.map(c=>c.count),
      open:g.getObjectByName('LOADING_DOOR_HINGE').quaternion.y}
  })
  const full=await snapshot()
  assert.ok(full.instances.includes(5*96))
  assert.ok(full.open>0.7)
  assert.ok(Math.abs(full.bottom[1]-.14)<.0001)
  if(process.env.STACK_RENDER)await page.screenshot({path:process.env.STACK_RENDER})
  await click('[data-transfer]')
  await frame.waitForFunction(()=>flexDebug.machine.installed.get(flexDebug.state.D3.id).getObjectByName('hopper.bottom').position.y<.08)
  await frame.waitForFunction(()=>document.querySelector('[data-transfer]').textContent==='Preview transfer')
  assert.equal(await el('[data-transfer]').innerText(),'Preview transfer')
  assert.deepEqual(await snapshot(),full)
  await edit('.sr-panel footer button:first-child')
  assert.equal((await inventory()).count,1)
  await edit('.sr-panel footer button:nth-child(2)')
  assert.equal((await inventory()).count,6)
  const layout = () => frame.evaluate(()=>flexDebug.state)
  const tower = (await layout()).D3
  await edit('[data-slot=D3]')
  assert.equal(await el('[data-part=stackerChute]').count(),0)
  assert.equal(await el('[data-part=temperature]').count(),1)
  const identity = () => frame.evaluate(()=>{
    const group = flexDebug.machine.installed.get(flexDebug.state.D3.id)
    return ['mod-tower','mod-side','LOADING_DOOR_HINGE','hopper.bottom','hopper.remaining',
      'mod-stackPlate','mod-stackChutePlate','mod-chute','mod-magnetic'].map(k=>group.getObjectByName(k)?.uuid)
  })
  const original = await identity()
  assert.ok(original.slice(0,6).every(Boolean))
  await edit('[data-part=magnetic]')
  const magnetic = await identity()
  assert.deepEqual(magnetic.slice(0,6),original.slice(0,6))
  assert.ok(magnetic[8])
  await edit('[data-slot=D3]')
  await edit('[data-part=chute]')
  const swapped = await identity()
  assert.deepEqual(swapped.slice(0,5),original.slice(0,5))
  assert.ok(!swapped[5] && swapped[6] && swapped[7] && !swapped[8])
  await edit('[data-part=chuteCovered]')
  assert.deepEqual(await identity(),swapped)
  await edit('.sr-panel footer button:first-child')
  assert.deepEqual(await identity(),swapped)
  assert.equal(await el('dialog[open]').count(),0)
  assert.deepEqual((await layout()).D3,{...tower,part:'stackerChute'})
  assert.match(await el('[data-slot=D4]').innerText(),/Stacker/i)
  assert.match(await el('[data-slot=D3]').innerText(),/Chute/i)
  await click('[data-part=temperature]')
  assert.match(await el('.sr-impact ul').innerText(),/D4.*[\s\S]*× 6/)
  await click('.sr-impact .foot button:first-child')
  assert.deepEqual((await layout()).D3,{...tower,part:'stackerChute'})
  await click('[data-part=temperature]')
  await edit('.sr-impact .primary')
  assert.equal((await layout()).D3.part,'temperature')
  assert.equal(await el('[data-slot=D3]').getAttribute('data-change'),'fitted')
  assert.equal(await el('[data-slot=D4]').getAttribute('data-change'),'cleared')
  assert.match(await el('.sr-note').innerText(),/D3.*D4|D4.*D3/)
  await edit('.sr-note button')
  assert.deepEqual((await layout()).D3,{...tower,part:'stackerChute'})
  await edit('[data-remove]')
  assert.deepEqual((await layout()).D3,tower)
  await edit('[data-done]')
  await edit('[data-doors]')
  await edit('[data-front-door]')
  assert.equal(await frame.evaluate(()=>flexDebug.menu.open),true)
  await edit('[data-hopper-door]')
  assert.ok((await snapshot()).open>0.7)
  await page.setViewportSize({width:390,height:844})
  await edit('[data-inspect=D4]')
  await el('[data-hopper]').selectOption('nest_96_wellplate_2ml_deep')
  await ready()
  await edit('.sr-hopper button:has-text("Fill")')
  assert.equal((await inventory()).count,15)
  assert.ok((await snapshot()).instances.includes(14))
  assert.ok(await el('.sr-hopper').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  await edit('.sr-hopper button:text-is("Empty")')
  assert.equal(await inventory(),undefined)
  assert.deepEqual(errors,[])
  console.log('Stacker inventory, demo, undo/redo, doors and mobile layout passed')
}finally{await browser.close();await server.close()}
