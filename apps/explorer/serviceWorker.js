/* OpenTeardown's service worker: lets the site install as an app and open offline.
 *
 * Built by pwa.ts, which fills in VERSION (a hash of the build) and the build's files in three lists:
 *   - NEEDED: what the site needs to open (the page, scripts, styles, the first model, its decoders, icons): stored on install;
 *   - LATER: the other models and the sounds: stored when used, or one by one once the page has been open for a while;
 *   - USED: what only some visitors need (textures in two sizes, pictures, the test drive's island): stored when used.
 * The build prints what each list comes to.
 * A file in assets/ or worlds/ has a hash of its contents in its name and never changes, so all versions share one cache of
 * them: an update downloads only the files it adds, and those it no longer lists are deleted. The page and the few other files
 * have a cache per version. Files are answered from the cache first, pages from the network first.
 * A new version waits until the page says so (its "Update" button) or the last of the site's windows is closed: a page is never
 * switched mid-drive, and a worker is not replaced while a page is loading, which can leave the page's requests without an answer.
 */
const VERSION = '__VERSION__'
const NEEDED = __NEEDED__
const LATER = __LATER__
const USED = __USED__
const LISTED = new Set([...NEEDED, ...LATER, ...USED])

const PAGE_CACHE = `ot-page-${VERSION}`
const FILE_CACHE = 'ot-files'

/** How long a page may take to come before the stored one is shown, ms. */
const PATIENCE = 3000
/** How long an install waits before it asks again for a file that did not come, ms. */
const WAITS = [1000, 5000]

const SCOPE = self.registration.scope
/** A file's name in the lists, from its address; undefined outside the site. */
const nameOf = (url) => (url.startsWith(SCOPE) ? url.slice(SCOPE.length).split(/[?#]/)[0] : undefined)
const isHashed = (name) => /^(assets|worlds)\//.test(name)
const cacheOf = (name) => caches.open(isHashed(name) ? FILE_CACHE : PAGE_CACHE)
const stored = async (name) => (await cacheOf(name)).match(name)

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    // All get their chance: what is stored stays, so when one fails, the next visit has only that one left to fetch.
    const done = await Promise.allSettled(NEEDED.map((name) => store(name, () => download(name, WAITS))))
    const failed = done.find((d) => d.status === 'rejected')
    if (failed) throw failed.reason
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('ot-') && key !== PAGE_CACHE && key !== FILE_CACHE) await caches.delete(key)
    }
    // Only here: later on, a file this version does not list may be one the next version has stored already.
    const files = await caches.open(FILE_CACHE)
    const old = (await files.keys()).filter(({ url }) => !LISTED.has(nameOf(url)))
    await Promise.all(old.map(({ url }) => files.delete(url)))
    await self.clients.claim()
  })())
})

/** What the page sends (src/install.ts). Pages of the first releases know only 'skipWaiting'. */
self.addEventListener('message', (event) => {
  const { data } = event
  if (data === 'skipWaiting') self.skipWaiting()
  else if (data?.script) event.ports[0].postMessage(NEEDED.includes(nameOf(data.script)))
  else if (data?.loaded) event.waitUntil(storeMore(data))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const name = nameOf(request.url)
  if (request.method !== 'GET' || request.headers.has('range') || name === undefined) return
  if (request.mode === 'navigate') event.respondWith(page(request, name))
  else if (isHashed(name) || LISTED.has(name)) event.respondWith(file(event, name))
})

/** A page: from the network, so a visitor online gets the newest; the stored one if that fails or keeps the visitor waiting. */
async function page(request, name) {
  const online = fetch(request).catch(() => undefined)
  const first = await Promise.race([online, new Promise((done) => setTimeout(done, PATIENCE))])
  if (first && first.status < 500) return first
  return (await storedPage(name).catch(() => undefined)) ?? (await online) ?? Response.error()
}

/** The start page stands in for every page: the app reads the address itself. In a folder it has to be told where its files are. */
async function storedPage(name) {
  const start = await stored('./')
  if (!start || !name.includes('/')) return start
  const html = (await start.text()).replace('<head>', `<head><base href="${new URL(SCOPE).pathname}">`)
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
}

/** A file: the stored copy, or the server's, of which a copy is stored on the side: a slow or full disk never costs the visitor the file. */
async function file(event, name) {
  const hit = await stored(name).catch(() => undefined)
  if (hit) return hit
  let response = await fetch(event.request)
  // The host has browsers keep whatever it says about a name with a hash, "not found" too (around a release, say): asked again past
  // the browser's own cache.
  if (!response.ok && isHashed(name)) response = await fetch(name, { cache: 'reload' }).catch(() => response)
  if (response.ok && response.type === 'basic') {
    const copy = response.clone()
    event.waitUntil(cacheOf(name).then((cache) => cache.put(name, copy)).catch(() => {}))
  }
  return response
}

/** Stores a file unless it is there. The first releases kept such files in caches of their own: a copy from there will do. */
async function store(name, get) {
  if (await stored(name)) return
  const response = (isHashed(name) && await caches.match(name)) || await get()
  if (response.ok) await (await cacheOf(name)).put(name, response)
}

/**
 * Downloads a file; if it does not come, again after each of the `waits`. The first time the browser's own copy will do, if the
 * name has a hash: the page has often just loaded it.
 */
async function download(name, waits = [0], cache = isHashed(name) ? 'force-cache' : 'no-cache') {
  const response = await fetch(name, { cache, mode: 'same-origin' }).catch(() => undefined)
  if (response?.ok) return response
  if (!waits.length) throw new Error(`${name}: ${response?.status ?? 'no answer'}`)
  await new Promise((done) => setTimeout(done, waits[0]))
  return download(name, waits.slice(1), 'reload')
}

/** Stores what the page has `loaded` and is not stored yet (all of it on a first visit, when there was no worker), and with `rest` the LATER list too. */
async function storeMore({ loaded, rest }) {
  const names = loaded.map(nameOf)
  const inWorld = (name) => name?.startsWith('worlds/')
  // The needed files are there already, unless something has deleted one.
  const list = [...NEEDED, ...names.filter((name) => LISTED.has(name) && !inWorld(name)), ...(rest ? LATER : [])]
  const jobs = list.map((name) => () => store(name, () => download(name)))
  // The island is too big to download twice, so only what the browser still has of it; all of its list, because the page does not
  // know which files the physics worker has fetched.
  if ((await Promise.all(names.filter(inWorld).map(stored))).includes(undefined)) {
    jobs.push(...USED.filter(inWorld).map((name) => () => store(name, () => fetch(name, { cache: 'only-if-cached', mode: 'same-origin' }))))
  }
  for (const job of jobs) {
    try {
      await job()
    } catch (error) {
      // A file that does not come is stored once it is used. On a full disk there is no point in going on.
      if (error.name === 'QuotaExceededError') return
    }
  }
}
