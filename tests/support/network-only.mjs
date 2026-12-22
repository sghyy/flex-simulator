// Opt-in for network and HUD checks on hosts with software WebGL. Keep
// resource loading, GLB parsing, materials, HUD canvases and events intact.
// Never use this mode for image comparisons or rendering benchmarks.
export async function networkOnly(page) {
  if (process.env.FLEX_NETWORK_ONLY !== '1') return
  console.log('Network-only test: skipping WebGL draws')
  await page.addInitScript(() => {
    for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'])
      WebGL2RenderingContext.prototype[method] = () => {}
  })
}
