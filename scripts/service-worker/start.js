// Inlined only into web builds. Give a first installation a bounded head
// start so the module, cover and first model downloads all enter the cache.
async function connect(sw) {
  // The release URL triggers an update even when a browser throttles its
  // periodic checks. The registration scope remains the project directory.
  const registration = await sw.register('./sw.js?v=' + release, { updateViaCache: 'none' })
  function promote(worker) {
    if (!worker) return
    const activate = () => {
      if (worker.state === 'installed') worker.postMessage({ activate: release })
    }
    activate()
    worker.addEventListener('statechange', activate)
  }
  promote(registration.waiting || registration.installing)
  registration.addEventListener('updatefound', () => promote(registration.installing))
  if (!sw.controller)
    await new Promise(resolve => sw.addEventListener('controllerchange', resolve, { once: true }))
}
try {
  const sw = navigator.serviceWorker
  if (sw) {
    const connected = connect(sw).catch(() => {})
    if (!sw.controller)
      await Promise.race([connected, new Promise(resolve => setTimeout(resolve, 1500))])
  }
} catch {
  // Some privacy settings block the navigator.serviceWorker getter itself.
}
document.documentElement.style.setProperty('--flex-cover', 'url("' + cover + '")')
import(entry).catch(() => {
  document.getElementById('status').textContent = document.documentElement.lang === 'zh-CN'
    ? '加载失败，请重新加载' : 'Unable to load. Please reload.'
  document.getElementById('retry').hidden = false
})
