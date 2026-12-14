import assert from 'node:assert/strict'

// Screen coordinates are 1024×600 LCD pixels. The actual glass can be
// off-centre or oblique. Use the browser pointer and verify the ray before
// dispatching it, so a bad approach cannot silently click through the device.
export async function screenPosition(page, x, y) {
  return page.evaluate(
    ([u, v]) => {
      const { camera, machine, renderer, hud } = flexDebug
      camera.updateMatrixWorld()
      const point = machine.screenPoint(u, v).project(camera)
      const { width, height } = renderer.domElement.getBoundingClientRect()
      const x = Math.round(((point.x + 1) * width) / 2)
      const y = Math.round(((1 - point.y) * height) / 2)
      if (x < 0 || x >= width || y < 0 || y >= height || hud.hit(x, y)) return null
      const hit = machine.pick((2 * x) / width - 1, 1 - (2 * y) / height, camera, false)
      if (!hit?.screen || Math.hypot(hit.x - u, hit.y - v) > 8) return null
      return { x, y }
    },
    [x, y],
  )
}

export async function approachScreen(page) {
  const settled = () => page.waitForFunction(() => !flexDebug.view.transitioning)
  await settled()
  if (await page.evaluate(() => flexDebug.guide.reach().readable)) return
  const centre = await screenPosition(page, 512, 300)
  if (centre) {
    await page.mouse.click(centre.x, centre.y)
  } else {
    const prompt = await page.evaluate(() =>
      flexDebug.hud.regions().find((r) => r.title === '靠近触摸屏继续'),
    )
    if (prompt) await page.mouse.click(prompt.x, prompt.y)
    else {
      assert.equal(await page.evaluate(() => !!flexDebug.menu.installation), false, 'Glass out of view')
      await page.keyboard.press('4')
    }
  }
  await settled()
  assert.equal(
    await page.evaluate(() => flexDebug.guide.reach().readable),
    true,
    'Unusable screen after approach',
  )
}

export async function screenTap(page, x, y) {
  await approachScreen(page)
  const hit = await screenPosition(page, x, y)
  assert.ok(hit, 'Cannot reach glass at LCD pixel ' + x + ', ' + y)
  await page.mouse.click(hit.x, hit.y)
}
