/* OpenTeardown's service worker: lets the site install as an app and open offline.
 *
 * Built by pwa.ts, which fills in VERSION (a hash of the build) and SHELL (every file of the build except the
 * worlds). Strategies:
 *   - the shell (HTML, scripts, styles, the model, the Draco decoder, icons): pre-cached on install, then served
 *     from the cache (hashed names: a new build brings new names);
 *   - pages (navigations): the network first, the cached index.html when offline;
 *   - worlds/ (the test drive's island, ~40 MB, unhashed names): cached the first time they are fetched, served from
 *     the cache at once and refreshed in the background, so the island opens offline after one visit.
 * A new version waits until the page says so (its "Update" button), so a page is never switched mid-drive.
 */
const VERSION = '__VERSION__'
const SHELL = __SHELL__
const SHELL_CACHE = `ot-shell-${VERSION}`
const WORLD_CACHE = 'ot-worlds-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('ot-shell-') && key !== SHELL_CACHE) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || request.headers.has('range')) return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  const scope = new URL(self.registration.scope)
  const path = url.pathname.slice(scope.pathname.length)

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.match('index.html', { ignoreSearch: true })) ??
      (await caches.match(scope.href)) ?? Response.error()))
    return
  }
  if (path.startsWith('worlds/')) {
    event.respondWith(staleWhileRevalidate(event, request))
    return
  }
  event.respondWith(cacheFirst(request))
})

async function cacheFirst(request) {
  const hit = await caches.match(request, { ignoreSearch: true })
  if (hit) return hit
  const response = await fetch(request)
  if (response.ok && response.type === 'basic') {
    const copy = response.clone()
    caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy))
  }
  return response
}

/**
 * World files already checked against the network since this worker started: a terrain page asked for again (driving the
 * same road twice, or its decoded copy let go) comes from the cache alone, instead of being downloaded again in the
 * background while the pages the car needs next wait (perf revamp phase 5).
 */
const checked = new Set()

async function staleWhileRevalidate(event, request) {
  const cache = await caches.open(WORLD_CACHE)
  const hit = await cache.match(request, { ignoreSearch: true })
  const key = request.url.split('?')[0]
  if (hit && checked.has(key)) return hit
  checked.add(key)
  const fresh = fetch(request).then((response) => {
    if (response.ok && response.type === 'basic') return cache.put(request, response.clone()).then(() => response)
    return response
  })
  fresh.catch(() => checked.delete(key))
  if (hit) {
    event.waitUntil(fresh.catch(() => {}))
    return hit
  }
  return fresh
}
