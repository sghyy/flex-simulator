import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_STEREO_CAPTURE
if (out) await mkdir(out, { recursive: true })
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, open: false } })
const title = 'VR 双目预览'
const results = []

// Read the composited screenshot. The on-demand WebGL buffer need not survive presentation.
async function eyes(page, png) {
  const stats = await page.evaluate(async src => {
    const image = new Image()
    image.src = src
    await image.decode()
    const w = image.width / 2, h = image.height
    const canvas = document.createElement('canvas')
    canvas.width = w * 2
    canvas.height = h
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0)
    const {data} = ctx.getImageData(0, 0, w * 2, h)
    const luma = i => (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
    let count = 0, changed = 0, difference = 0
    const lo = [255, 255], hi = [0, 0]
    // Exclude any preview labels, edge masking and the central seam.
    for (let y = Math.floor(h / 5); y < 4 * h / 5; y += 2) {
      for (let x = Math.floor(w / 5); x < 4 * w / 5; x += 2) {
        const i = (y * w * 2 + x) * 4
        const pair = [luma(i), luma(i + w * 4)]
        for (let j = 0; j < 2; j++) {
          lo[j] = Math.min(lo[j], pair[j])
          hi[j] = Math.max(hi[j], pair[j])
        }
        const delta = Math.abs(pair[0] - pair[1])
        if (delta > 8) changed++
        difference += delta
        count++
      }
    }
    return {width:w*2, height:h, contrast:hi.map((v,i) => v - lo[i]), fraction:changed/count, mean:difference/count}
  }, 'data:image/png;base64,' + png.toString('base64'))
  assert.ok(stats.contrast.every(v => v > 50), 'Both eyes must contain a scene')
  assert.ok(stats.fraction > 0.01, 'Left and right images must differ inside the scene')
  return stats
}

let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL ?? 'chrome' })
  for (const touch of [false, true]) {
    const page = await browser.newPage({
      locale:'zh-CN', hasTouch:touch, viewport:touch ? {width:844,height:390} : {width:1440,height:900},
    })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', e => { if (/GL_INVALID|WebGL: INVALID/.test(e.text())) errors.push(e.text()) })
    // Phones reach the original fixed preview via the fallback when permission is denied.
    if (touch) await page.addInitScript(() => {
      Object.defineProperty(DeviceOrientationEvent, 'requestPermission', { value: async () => 'denied' })
    })
    await page.goto(server.resolvedUrls.local[0])
    await page.locator('#load').waitFor({state:'hidden',timeout:150000})
    const settle = async () => {
      await page.waitForFunction(() => !flexDebug.menu.switching && !flexDebug.view.transitioning && !flexDebug.playback.loading)
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    }
    const shot = name => page.screenshot(out ? {path:join(out, name+'.png')} : {})
    const keys = () => page.evaluate(() => flexDebug.hud.regions().map(b => b.title))
    const press = (x,y) => touch ? page.touchscreen.tap(x,y) : page.mouse.click(x,y)
    const click = async name => {
      const b = await page.evaluate(t => flexDebug.hud.regions().find(b => b.title === t), name)
      assert.ok(b, name+' missing in '+(await keys()).join(' / '))
      await press(b.x,b.y)
      await settle()
    }
    const state = () => page.evaluate(() => {
      const {machine:m,camera,menu:s,playback:p,renderer} = flexDebug
      const c = p.current?.clock
      return {room:s.environment, camera:camera.matrixWorld.toArray(), projection:camera.projectionMatrix.toArray(),
        index:s.index, selected:s.selected, captured:s.captured, stereo:!!s.stereo, director:p.controlsVisible,
        id:p.current?.id, time:c?.time, playing:c?.playing, speed:c?.speed, machine:m.root.uuid, state:s.state,
        screen:m.screen.pressKey, parts:[...m.installed].map(([slot,part])=>[slot,part.uuid]), scissor:renderer.getScissorTest()}
    })
    if (touch) {
      await click('实验室')
    } else {
      await click('配置')
      await page.keyboard.press('j')
      assert.ok(!(await state()).stereo && (await state()).selected)
      await page.keyboard.press('Escape')
      await settle()
    }
    const name = touch ? 'mobile-lab' : 'desktop-show'
    const before = await state()
    assert.equal(before.room, touch ? 'lab' : 'show')
    await shot(name+'-before')
    if (touch) {
      await click('手机 VR')
      await click('双目预览')
    } else await click(title)
    assert.equal((await state()).stereo,true)
    assert.ok(!(await keys()).includes('设置'))
    for (const key of ['e','c','v','3']) await page.keyboard.press(key)
    await settle()
    assert.deepEqual(await state(),{...before,stereo:true})
    const metrics = await eyes(page,await shot(name))
    if (touch) await press(40,170)
    else await page.keyboard.press('Escape')
    await settle()
    assert.deepEqual(await state(),before)
    assert.ok((await keys()).includes(touch ? '手机 VR' : title))
    await shot(name+'-restored')
    results.push({name,...metrics})

    if (!touch) {
      await click('协议库')
      await click('Flex · Motion Showcase')
      await click('临时预览')
      await page.keyboard.press('j')
      assert.equal((await state()).stereo,false)
      await click('隐藏播放控制')
      const paused = await state()
      assert.equal(paused.playing,false)
      await page.keyboard.press('j')
      await settle()
      assert.equal((await state()).stereo,true)
      await page.keyboard.press('Space')
      await page.keyboard.press('ArrowRight')
      await shot('desktop-replay')
      await page.keyboard.press('j')
      await settle()
      assert.deepEqual(await state(),paused)
      // Do not race the early manual confirmation at the start of this recording.
      await page.evaluate(() => flexDebug.playback.toggle())
      await page.waitForFunction(() => {
        const { clock } = flexDebug.playback.current
        return !clock.playing && clock.cue.pause
      })
      await page.evaluate(() => {
        flexDebug.playback.current.clock.setSpeed(0.25)
        flexDebug.playback.toggle()
      })
      await page.keyboard.press('j')
      await settle()
      const running = await state()
      assert.ok(running.stereo && running.playing && !running.director)
      await page.waitForFunction(t => flexDebug.playback.current.clock.time > t, running.time)
      await press(40,170)
      await settle()
      const restored = await state()
      assert.ok(!restored.stereo && restored.playing && !restored.director && restored.time > running.time)
      assert.equal(restored.speed,0.25)
      await click('显示播放控制')
      await click('退出回放')
    }
    assert.deepEqual(errors,[])
    await page.close()
  }
  if (out) await writeFile(join(out,'stereo.json'), JSON.stringify(results,null,2)+'\n')
  console.log('PASS stereo rendering, toolbar, keyboard, touch, replay and restoration', results)
} finally {
  await browser?.close()
  await server.close()
}
