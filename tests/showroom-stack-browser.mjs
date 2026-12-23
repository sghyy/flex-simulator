// Actual showroom input and model loading, without GPU benchmarking.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { uiOnly } from './support/ui-only.mjs'

const server = await createServer({ server:{host:'127.0.0.1',port:4832,watch:null,hmr:false,open:false} })
await server.listen()
const browser = await chromium.launch({channel:process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  const page = await browser.newPage({viewport:{width:1200,height:760},hasTouch:true,reducedMotion:'reduce'})
  page.setDefaultTimeout(120000)
  await uiOnly(page)
  const errors = []
  page.on('pageerror',err=>{ errors.push(err.message); console.error(err.message) })
  page.on('response',r=>{ if(r.status()>=400)errors.push(r.url()) })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('[data-mode=show]').click()
  await page.locator('#session').waitFor()
  const frame = page.frames()[1]
  const el = selector=>frame.locator(selector)
  const click = selector=>el(selector).click({timeout:45000})
  const ready = ()=>frame.waitForFunction(()=>!flexDebug.menu.busy)
  const stack = ()=>frame.evaluate(()=>Object.entries(flexDebug.menu.state)
    .filter(([key])=>key.startsWith('C1')).sort(([a],[b])=>a.length-b.length).map(([,item])=>item.part))
  const selected = async key=>{
    await ready()
    const info = await frame.evaluate(()=>[flexDebug.menu.selected,flexDebug.menu.message])
    assert.equal(info[0],key,JSON.stringify(info))
    assert.equal(await el('[data-layer][aria-pressed=true]').getAttribute('data-layer'),key)
    assert.ok(await el('.sr-body').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
  }
  const parts=['temperature','opentrons_96_well_aluminum_block','opentrons_96_wellplate_200ul_pcr_full_skirt','opentrons_tough_universal_lid']
  await el("[data-configure]").waitFor()
  await click('[data-configure]')
  await click('[data-step=deck]')
  await click('[data-slot=C1]')
  for(const [i,part] of parts.entries()) {
    if(i===1) {
      await page.setViewportSize({width:390,height:844})
      await frame.waitForFunction(()=>innerWidth===390)
      assert.equal(await el('[data-part=opentrons_96_pcr_adapter]').count(),0)
      assert.equal(await el('[data-part=opentrons_96_deep_well_temp_mod_adapter]').count(),1)
    }
    await el('[data-part="'+part+'"]').tap()
    await selected('C1'+'+'.repeat(Math.min(3,i+1)))
    assert.deepEqual(await stack(),parts.slice(0,i+1))
    if (i===1 || i===2) {
      const end=await el('.sr-body').evaluate(body=>body.getBoundingClientRect().bottom)
      assert.ok(await el('[data-part]').first().evaluate(card=>card.getBoundingClientRect().bottom)<=end+1)
    }
    console.log('Installed',part)
    if (process.env.FLEX_UI_SHOTS) await el('.sr-panel').screenshot({path:process.env.FLEX_UI_SHOTS+'/stack-'+i+'.png'})
  }
  assert.equal(await el('[data-layer]').count(),4)
  assert.equal(await el('[data-slot=C1] .sr-depth').innerText(),'4')
  await click('[data-step=summary]')
  assert.match(await el('.sr-body').innerText(),/C1 · Layer 4/)
  await el('.sr-files button').first().click()
  await click('[data-step=deck]')
  await click('[data-slot=C1]')
  await click('[data-layer="C1+"]')
  await click('[data-part=opentrons_96_deep_well_temp_mod_adapter]')
  await el('dialog[open] .foot button').first().click()
  assert.deepEqual(await stack(),parts)
  await click('[data-remove]')
  await click('dialog[open] .primary')
  await ready()
  assert.deepEqual(await stack(),parts.slice(0,1))
  await page.keyboard.press('Control+z')
  await ready()
  assert.deepEqual(await stack(),parts)
  await page.keyboard.press('Control+Shift+z')
  await ready()
  assert.deepEqual(await stack(),parts.slice(0,1))
  await el('.sr-panel header select').selectOption('load')
  await ready()
  assert.deepEqual(await stack(),parts)
  await click('[data-layer="C1+++"]')
  await click('[data-remove]')
  await ready()
  assert.deepEqual(await stack(),parts.slice(0,3))
  assert.deepEqual(errors,[])
  console.log('Layer controls, compatibility, confirmation, undo/redo, saved layout and top removal passed')
} finally {
  await browser.close()
  await server.close()
}
