// The build prefixes this file with RELEASE and FILES. Keep one cache per
// scope, so unchanged objects survive a release without being copied.
const scope = self.registration.scope
const cacheName = 'flex-static-v1:' + scope
const current = new Set(FILES.map(path => new URL(path, scope).href))

async function prune() {
  const cache = await caches.open(cacheName)
  for (const request of await cache.keys()) {
    if (!current.has(request.url)) await cache.delete(request)
  }
}

// Normally an update waits for the previous version's tabs to close. A
// navigation that already has the matching HTML can switch immediately if
// it is the only tab here. Never reload or hijack a running simulation.
self.addEventListener('message', event => {
  if (event.data?.activate !== RELEASE || !event.source?.id) return
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (tabs.every(tab => !tab.url.startsWith(scope) || tab.id === event.source.id))
      await self.skipWaiting()
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await prune().catch(() => {}) // Storage may be blocked or unavailable.
    await self.clients.claim()
  })())
})

function immutable(url) {
  if (!url.startsWith(scope)) return false
  // A newer HTML may already be served while this worker is still active.
  // Accept only the same fingerprinted, local build paths during handover.
  const path = url.slice(scope.length)
  return current.has(url) ||
    /^(?:models\/local|cards)\/[\w.-]+\.[a-f0-9]{20}\.(?:glb|hdr|bin|png|webp)$/.test(path) ||
    /^assets\/[\w-]+-[\w-]{8,}\.(?:js|webp)$/.test(path)
}

async function load(request, save) {
  let cache
  try {
    cache = await caches.open(cacheName)
    const hit = await cache.match(request)
    if (hit) return hit
  } catch {
    // A denied Cache Storage permission must not prevent loading.
  }
  const response = await fetch(request)
  const type = response.headers.get('Content-Type') || ''
  if (cache && response.status === 200 && response.type === 'basic' && !response.redirected &&
      !/text\/html/i.test(type) && !/no-store/i.test(response.headers.get('Cache-Control') || '')) {
    // Persist a clone without holding the first frame behind the disk write.
    save(cache.put(request, response.clone()).catch(() => {}))
  }
  return response
}

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || request.headers.has('Range') ||
      request.headers.has('Authorization') || request.cache === 'no-store') return
  if (request.mode === 'navigate') {
    // Ask for a conditional check even within the Pages ten-minute TTL.
    // Never pin an outdated entry document in Cache Storage.
    if (request.url.split(/[?#]/)[0] === scope || request.url.split(/[?#]/)[0] === scope + 'index.html')
      event.respondWith(fetch(request, { cache: 'no-cache' }))
    return
  }
  if (!immutable(request.url)) return
  let write
  const response = load(request, promise => { write = promise })
  event.respondWith(response)
  event.waitUntil(response.then(() => write, () => {}))
})
