// Exercise real touch inputs, camera output and playback with synthetic mobile sensor events.
// Set FLEX_PHONE_VR_CAPTURE to save the WebGL frames and a JSON summary.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const out = process.env.FLEX_PHONE_VR_CAPTURE
const forceLdr = process.env.FLEX_PHONE_VR_LDR === '1'
if (out) await mkdir(out, { recursive: true })
const server = await createServer({ server: { host:'127.0.0.1', port:0, hmr:false, watch:null, open:false } })

function simulatedPhone(ldr) {
  if (ldr) {
    const proto = WebGL2RenderingContext.prototype
    const original = proto.getExtension
    proto.getExtension = function(name) {
      return name === 'EXT_color_buffer_float' ? null : original.call(this, name)
    }
  }
  const sensors = window.testPhone = { permission:'granted', requests:[], angle:90, listeners:new Set(), emit:true }
  Object.defineProperty(screen.orientation, 'angle', { get: () => sensors.angle })
  DeviceOrientationEvent.requestPermission = async () => {
    sensors.requests.push({permission:sensors.permission, gesture:navigator.userActivation.isActive})
    return sensors.permission
  }
  // Preserve native event dispatch, including dispatch after exit, to catch leaks.
  for (const key of ['addEventListener','removeEventListener']) {
    const original = window[key]
    window[key] = function(type, callback, ...args) {
      if (type === 'deviceorientation') {
        if (key === 'addEventListener') {
          sensors.listeners.add(callback)
          if (sensors.emit) queueMicrotask(() =>
            window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', {alpha:90,beta:0,gamma:-90})))
        }
        else sensors.listeners.delete(callback)
      }
      return original.call(this, type, callback, ...args)
    }
  }
}

// Read pixels from the composited image, even with preserveDrawingBuffer disabled.
async function sample(page, png) {
  return page.evaluate(async src => {
    const image = new Image()
    image.src = src
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 64
    const ctx = canvas.getContext('2d')
    ctx.drawImage(image, 0, 0, 128, 64)
    const corners = [0,64].map(x => Math.max(...[3,60].flatMap(dx => [3,60].flatMap(y =>
      Array.from(ctx.getImageData(x + dx, y, 1, 1).data.slice(0,3))))))
    const eyes = [0,64].map(x => {
      const {data} = ctx.getImageData(x + 12, 12, 40, 40)
      return Array.from({length:1600}, (_, i) => (data[4*i] + 2*data[4*i+1] + data[4*i+2])/4)
    })
    return {eyes,corners}
  }, 'data:image/png;base64,'+png.toString('base64'))
}
const difference = (a,b) => a.reduce((sum,v,i) => sum + Math.abs(v-b[i]), 0) / a.length

let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel:process.env.CHROME_CHANNEL ?? 'chrome' })
  const page = await browser.newPage({ locale:'zh-CN', viewport:{width:844,height:390}, isMobile:true, hasTouch:true })
  const report = {chrome:browser.version(), simulatedSensors:true, frames:[], errors:[]}
  page.on('pageerror', err => { report.errors.push(err.message); console.error(err.message) })
  page.on('console', e => {
    if (/GL_INVALID|WebGL: INVALID|Shader Error/.test(e.text())) {
      if (report.errors.length < 3) console.error(e.text())
      report.errors.push(e.text())
    }
  })
  await page.addInitScript(simulatedPhone, forceLdr)
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('#load').waitFor({state:'hidden', timeout:150000}).catch(async error => {
    console.error(await page.locator('#load').innerText(), report.errors.slice(0,3))
    throw error
  })
  report.floatBuffers = await page.evaluate(() => flexDebug.renderer.extensions.has('EXT_color_buffer_float'))
  if (forceLdr) assert.equal(report.floatBuffers, false)
  const frame = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
  const tap = async title => {
    const regions = await page.evaluate(() => flexDebug.hud.regions())
    const hit = regions.find(r => r.title === title)
    assert.ok(hit, title+' missing in '+regions.map(r=>r.title).join('/'))
    await page.touchscreen.tap(hit.x, hit.y)
    await page.waitForFunction(() => !flexDebug.menu.switching && !flexDebug.view.transitioning && !flexDebug.playback.loading)
    await frame()
  }
  const mode = async m => {
    await page.waitForFunction(v => flexDebug.menu.phoneVR.mode === v, m, {timeout:12000}).catch(async error => {
      console.error('Expected mode', m, await page.evaluate(() => {
        const {mode,failure} = flexDebug.menu.phoneVR
        return {mode,failure,listeners:testPhone.listeners.size}
      }))
      throw error
    })
    await frame()
  }
  async function orient(alpha, beta=0, gamma=-90, angle=90) {
    await page.evaluate(({alpha,beta,gamma,angle}) => {
      window.testPhone.angle = angle
      dispatchEvent(new DeviceOrientationEvent('deviceorientation', {alpha,beta,gamma}))
    }, {alpha,beta,gamma,angle})
    await frame()
  }
  async function shot(name) {
    report.frames.push(name)
    return page.screenshot(out ? {path:join(out, name+'.png')} : {})
  }
  async function direction(expected) {
    const actual = await page.evaluate(() => {
      const {x,y,z,w} = flexDebug.menu.phoneVR.orientation
      // View direction is the quaternion applied to local -Z.
      return [-2*(x*z+w*y), 2*(w*x-y*z), 2*(x*x+y*y)-1]
    })
    assert.ok(actual.every((v,i) => Math.abs(v-expected[i]) < 1e-4), 'view '+actual+' expected '+expected)
  }
  const state = () => page.evaluate(() => {
    const {camera, machine, menu, renderer} = flexDebug
    return {room:menu.environment, camera:camera.matrixWorld.toArray(), projection:camera.projectionMatrix.toArray(),
      machine:machine.root.uuid, screen:machine.screen.pressKey, stereo:menu.stereo, captured:menu.captured,
      parts:[...machine.installed].map(([slot,part]) => [slot,part.uuid]), scissor:renderer.getScissorTest(),
      listeners:testPhone.listeners.size, fullscreen:!!document.fullscreenElement}
  })
  const start = async () => {
    await tap('手机 VR')
    await mode('mono')
    assert.equal((await state()).listeners,1)
  }
  const leave = async () => {
    await tap('退出手机 VR')
    await mode('off')
    assert.equal((await state()).listeners, 0)
  }

  const front = [0,0,-1]
  await tap('实验室')
  const initial = await state()
  assert.equal(initial.room,'lab')
  await shot('phone-lab')
  await start()
  await direction(front)
  await shot('mono-front')
  await orient(270, 0, 90, 270)
  await direction(front)
  await orient(90, 0, -60)
  await direction([0,-0.5,-Math.sqrt(0.75)])
  await orient(180)
  await direction([-1,0,0])
  await tap('重新居中')
  await direction(front)

  // Simulate placing the phone into a viewer facing another direction.
  await tap('进入双眼模式')
  await mode('dual')
  await orient(90)
  await shot('countdown')
  await page.waitForFunction(() => flexDebug.menu.phoneVR.countdown === 0)
  await frame()
  await direction(front)
  const {eyes:[l,r],corners} = await sample(page, await shot('dual-front'))
  report.maxCornerIntensity = corners
  assert.ok(corners.every(v => v <= 10), 'lens mask missing')
  assert.ok([l,r].every(eye => Math.max(...eye)-Math.min(...eye)>50), 'empty eye')
  report.eyeDifference = difference(l,r)
  assert.ok(report.eyeDifference > 1, 'eyes must have parallax')
  for (const [alpha, view, label] of [[180,[-1,0,0],'left'],[270,[0,0,1],'back'],[0,[1,0,0],'right'],[90,front,'returned']]) {
    await orient(alpha)
    await direction(view)
    const {eyes:[left,right]} = await sample(page, await shot('dual-'+label))
    const change = (difference(left,l)+difference(right,r))/2
    report[label] = change
    assert.ok(label === 'returned' ? change < 4 : change > 10, label+' image difference '+change)
  }
  await orient(270,-180,60)
  await direction([0,0.5,-Math.sqrt(0.75)])
  await shot('dual-up')
  await orient(90,0,-30)
  await shot('dual-down')
  await page.touchscreen.tap(140,150)
  await mode('mono')
  await leave()
  await orient(180)
  assert.deepEqual(await state(), initial)
  await shot('restored')

  await page.evaluate(() => testPhone.permission = 'denied')
  await tap('手机 VR')
  await mode('unavailable')
  assert.equal(await page.evaluate(() => flexDebug.menu.phoneVR.failure), 'denied')
  await shot('denied')
  await tap('双目预览')
  await mode('off')
  assert.equal((await state()).stereo, true)
  await page.touchscreen.tap(200,150)
  await frame()
  assert.deepEqual(await state(), initial)

  await page.evaluate(() => { testPhone.permission = 'granted'; testPhone.emit = false })
  await tap('手机 VR')
  await mode('unavailable')
  assert.equal(await page.evaluate(() => flexDebug.menu.phoneVR.failure),'no-data')
  await leave()
  await page.evaluate(() => testPhone.emit = true)

  await tap('协议库')
  await tap('Flex · Motion Showcase')
  await tap('临时预览')
  await tap('隐藏播放控制')
  await start()
  const clock = () => page.evaluate(() => {
    const {id,clock} = flexDebug.playback.current
    return {id,time:clock.time,playing:clock.playing,speed:clock.speed}
  })
  const paused = await clock()
  assert.equal(paused.playing,false)
  await orient(270)
  await direction([0,0,1])
  assert.deepEqual(await clock(),paused)
  await leave()
  // The showcase pauses for confirmation after only 0.8s. A slow renderer may
  // already be there by the time a tap completes. Verify that explicit stop
  // first and exercise the longer, uninterrupted segment after it.
  await page.evaluate(() => flexDebug.playback.toggle())
  await start()
  await page.waitForFunction(() => {
    const {clock} = flexDebug.playback.current
    return !clock.playing && clock.cue.pause
  })
  const stop = await clock()
  await orient(180)
  assert.deepEqual(await clock(),stop)
  await leave()
  await page.evaluate(() => {
    flexDebug.playback.current.clock.setSpeed(0.25)
    flexDebug.playback.toggle()
  })
  await start()
  const running = await clock()
  await orient(180)
  await page.waitForFunction(t => flexDebug.playback.current.clock.time > t, running.time)
  await leave()
  const after = await clock()
  assert.equal(after.id,paused.id)
  assert.ok(after.playing && after.speed===0.25 && after.time > running.time)
  report.replay = {paused:paused.time, stop:stop.time, before:running.time, after:after.time, speed:after.speed}
  report.permissions = await page.evaluate(() => testPhone.requests)
  assert.ok(report.permissions.every(r => r.gesture))
  assert.deepEqual(report.errors,[])
  if (out) await writeFile(join(out,'phone-vr.json'), JSON.stringify(report,null,2)+'\n')
  console.log('PASS phone VR tracking, dual optics, restore, refusal, no data and replay',report)
} finally {
  await browser?.close()
  await server.close()
}
