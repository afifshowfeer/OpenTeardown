/**
 * The service worker (serviceWorker.js), run on its own with stand-ins for the browser's caches, the network and the clock:
 * what it stores and when, what it answers with, and that neither a full disk nor a weak network costs the visitor anything.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { workerScript, type OfflineCopy } from '../pwa.ts'

const SITE = 'https://site.test/app/'
const COPY: OfflineCopy = {
  needed: ['./', 'assets/index-1.js', 'assets/car-1.glb', 'draco/draco_decoder.wasm'],
  later: ['assets/truck-1.glb', 'assets/horn-1.wav'],
  used: ['assets/leather-1.ktx2', 'assets/leather-2.ktx2', 'worlds/isle/world.11111111.json', 'worlds/isle/height.22222222.bin'],
}

/** The browser's caches, as far as the worker uses them. `put`, when set, is what storing runs into. */
class Caches {
  all = new Map<string, Map<string, Response>>()
  put: (() => Promise<void>) | null = null
  async open(key: string) {
    const files = this.all.get(key) ?? new Map<string, Response>()
    this.all.set(key, files)
    return {
      match: async (name: string) => files.get(new URL(name, SITE).href)?.clone(),
      put: async (name: string, response: Response) => {
        await this.put?.()
        files.set(new URL(name, SITE).href, response)
      },
      keys: async () => [...files.keys()].map((url) => ({ url })),
      delete: async (name: string) => files.delete(new URL(name, SITE).href),
    }
  }
  keys = async () => [...this.all.keys()]
  delete = async (key: string) => this.all.delete(key)
  async match(name: string) {
    for (const files of this.all.values()) if (files.has(new URL(name, SITE).href)) return files.get(new URL(name, SITE).href)!.clone()
  }
  /** The names stored under one key, or under all. */
  names = (key?: string) => [...this.all].filter(([k]) => !key || k === key).flatMap(([, files]) => [...files.keys()].map((url) => url.slice(SITE.length))).sort()
}

const answer = (body: string, status = 200) => Object.defineProperty(new Response(body, { status }), 'type', { value: 'basic' })
const fullDisk = async () => { throw new DOMException('no room', 'QuotaExceededError') }

/** The worker of one version. `server` answers its requests; what it asked for is in `asked`, and how long it chose to wait in `waits`. */
function start({ version = 'v1', copy = COPY, caches = new Caches(), server = (name: string): Response | Promise<Response> => answer(name), clock = (done: () => void) => done() } = {}) {
  const listeners: Record<string, (event: object) => void> = {}
  const asked: { name: string; cache?: string }[] = []
  const waits: number[] = []
  const did = { claimed: false, tookOver: false }
  runInNewContext(workerScript(version, copy), {
    self: {
      registration: { scope: SITE },
      clients: { claim: async () => { did.claimed = true } },
      skipWaiting: async () => { did.tookOver = true },
      addEventListener: (type: string, listener: (event: object) => void) => { listeners[type] = listener },
    },
    caches, URL, Response,
    fetch: async (request: string | { url: string }, init?: { cache?: string }) => {
      const name = new URL(typeof request === 'string' ? request : request.url, SITE).href.slice(SITE.length)
      asked.push({ name, cache: init?.cache })
      return server(name)
    },
    setTimeout: (done: () => void, ms: number) => {
      waits.push(ms)
      clock(done)
    },
  })
  /** Sends the worker an event: its answer, and `rest`, the work it goes on with. */
  const send = (type: string, data: object = {}) => {
    const work: Promise<unknown>[] = []
    let response: Promise<Response> | undefined
    listeners[type]({ ...data, waitUntil: (p: Promise<unknown>) => work.push(p), respondWith: (p: Promise<Response>) => { response = p } })
    return { response, rest: async () => { await response; for (const p of work) await p } }
  }
  const get = (name: string, more: object = {}) => send('fetch', { request: { url: SITE + name, method: 'GET', mode: 'cors', headers: new Headers(), ...more } })
  return { caches, asked, waits, did, send, get, visit: (name: string) => get(name, { mode: 'navigate' }) }
}

test('service worker: installing stores what the site needs to open, and only that', async () => {
  const sw = start()
  await sw.send('install').rest()
  assert.deepEqual(sw.caches.names(), [...COPY.needed].map((n) => n.replace('./', '')).sort())
  // A name with a hash may come out of the browser's own cache, where the page has just put it. The others are checked with the server.
  assert.deepEqual(Object.fromEntries(sw.asked.map((a) => [a.name, a.cache])),
    { '': 'no-cache', 'assets/index-1.js': 'force-cache', 'assets/car-1.glb': 'force-cache', 'draco/draco_decoder.wasm': 'no-cache' })
})

test('service worker: a file that fails once does not undo the install', async () => {
  let failures = 1
  const sw = start({ server: (name) => (name === 'assets/car-1.glb' && failures-- > 0 ? answer('gone', 503) : answer(name)) })
  await sw.send('install').rest()
  assert.deepEqual(sw.waits, [1000])
  // Asked for again from the server itself: what failed may be a stored failure.
  assert.deepEqual(sw.asked.filter((a) => a.name === 'assets/car-1.glb').map((a) => a.cache), ['force-cache', 'reload'])
  assert.ok(sw.caches.names().includes('assets/car-1.glb'))
})

test('service worker: after a failed install, the next one fetches only what is missing', async () => {
  const first = start({ server: (name) => { if (name === 'assets/car-1.glb') throw new TypeError('no network'); return answer(name) } })
  await assert.rejects(first.send('install').rest(), /car-1\.glb: no answer/)
  assert.equal(first.caches.names().length, 3)
  const next = start({ caches: first.caches })
  await next.send('install').rest()
  assert.deepEqual(next.asked.map((a) => a.name), ['assets/car-1.glb'])
})

test('service worker: an update downloads the files it adds, and deletes those it no longer lists once it is in charge', async () => {
  const caches = new Caches()
  // What the first releases left behind: files with a hash beside the page, and an island whose files keep their names.
  const old = await caches.open('ot-shell-old')
  for (const name of ['./', 'assets/car-1.glb', 'assets/index-0.js']) await old.put(name, answer(`old ${name}`))
  await (await caches.open('ot-worlds-v1')).put('worlds/isle/height.bin', answer('old land'))
  const v1 = start({ caches })
  await v1.send('install').rest()
  assert.deepEqual(v1.asked.map((a) => a.name).sort(), ['', 'assets/index-1.js', 'draco/draco_decoder.wasm'])
  await v1.send('activate').rest()
  assert.equal(v1.did.claimed, true)
  assert.deepEqual([...caches.all.keys()].sort(), ['ot-files', 'ot-page-v1'])
  await v1.get('worlds/isle/height.22222222.bin').rest()
  await v1.get('worlds/isle/world.11111111.json').rest()

  const copy = { ...COPY, needed: ['./', 'assets/index-2.js', 'assets/car-1.glb', 'draco/draco_decoder.wasm'],
    used: ['worlds/isle/world.33333333.json', 'worlds/isle/height.22222222.bin'] }
  const v2 = start({ version: 'v2', copy, caches })
  await v2.send('install').rest()
  assert.deepEqual(v2.asked.map((a) => a.name).sort(), ['', 'assets/index-2.js', 'draco/draco_decoder.wasm'])
  // Until it is in charge the old version has all it needs.
  assert.ok(caches.names('ot-files').includes('assets/index-1.js') && caches.all.has('ot-page-v1'))
  await v2.send('activate').rest()
  assert.deepEqual(caches.names('ot-files'), ['assets/car-1.glb', 'assets/index-2.js', 'worlds/isle/height.22222222.bin'])
  assert.deepEqual([...caches.all.keys()].sort(), ['ot-files', 'ot-page-v2'])
})

test('service worker: a stored file is answered without the network, whatever follows its name', async () => {
  const sw = start()
  await sw.get('assets/truck-1.glb').rest()
  assert.equal(await (await sw.get('assets/truck-1.glb?v=2').response)!.text(), 'assets/truck-1.glb')
  assert.equal(sw.asked.length, 1)
})

test('service worker: a full, slow or broken disk does not cost the visitor the file', async () => {
  const caches = new Caches()
  for (const trouble of [fullDisk, () => new Promise<void>(() => {})]) {
    caches.put = trouble
    const got = start({ caches }).get('worlds/isle/height.22222222.bin')
    assert.equal(await (await got.response)!.text(), 'worlds/isle/height.22222222.bin')
  }
  caches.put = fullDisk
  await start({ caches }).get('worlds/isle/height.22222222.bin').rest()
  caches.open = async () => { throw new Error('storage is broken') }
  assert.equal((await start({ caches }).get('worlds/isle/height.22222222.bin').response)!.status, 200)
})

test('service worker: a failed answer is asked for again past the browser\'s cache, then handed on and not stored', async () => {
  const sw = start({ server: () => answer('gone', 404) })
  const got = sw.get('worlds/isle/height.22222222.bin')
  assert.equal((await got.response)!.status, 404)
  await got.rest()
  assert.deepEqual(sw.asked.map((a) => a.cache), [undefined, 'reload'])
  assert.deepEqual(sw.caches.names(), [])
  // What the browser has kept as missing is there after all.
  let kept = true
  const healed = start({ server: (name) => (kept ? ((kept = false), answer('gone', 404)) : answer(name)) })
  const second = healed.get('worlds/isle/height.22222222.bin')
  assert.equal((await second.response)!.status, 200)
  await second.rest()
  assert.deepEqual(healed.caches.names(), ['worlds/isle/height.22222222.bin'])
})

test('service worker: what is not the site or not a plain request is left to the browser', () => {
  const sw = start()
  assert.equal(sw.send('fetch', { request: { url: 'https://site.test/other/x.js', method: 'GET', mode: 'cors', headers: new Headers() } }).response, undefined)
  assert.equal(sw.get('assets/index-1.js', { method: 'HEAD' }).response, undefined)
  assert.equal(sw.get('assets/horn-1.wav', { headers: new Headers({ range: 'bytes=0-1' }) }).response, undefined)
  assert.equal(sw.get('robots.txt').response, undefined)
})

test('service worker: pages come from the network, and from the store without one', async () => {
  const caches = new Caches()
  const online = start({ caches, server: (name) => answer(`<html><head><title>${name}</title></head></html>`), clock: () => {} })
  await online.send('install').rest()
  assert.match(await (await online.visit('?model=truck').response)!.text(), /model=truck/)
  for (const server of [() => { throw new TypeError('no network') }, () => answer('sorry', 503)]) {
    const offline = start({ caches, server, clock: () => {} })
    assert.equal(await (await offline.visit('?model=truck').response)!.text(), '<html><head><title></title></head></html>')
    // In a folder, the start page is told where its scripts are.
    const deep = (await offline.visit('car/brakes/').response)!
    assert.equal(await deep.text(), '<html><head><base href="/app/"><title></title></head></html>')
    assert.match(deep.headers.get('content-type')!, /text\/html/)
  }
  // A page that does not exist is not an error of the network.
  assert.equal((await start({ caches, server: () => answer('no such page', 404), clock: () => {} }).visit('nothing').response)!.status, 404)
})

test('service worker: a page that takes over three seconds is answered from the store; if there is none, the visitor waits for it', async () => {
  const caches = new Caches()
  await start({ caches, server: () => answer('stored') }).send('install').rest()
  const slow = start({ caches, server: () => new Promise<Response>(() => {}) })
  assert.equal(await (await slow.visit('').response)!.text(), 'stored')
  assert.deepEqual(slow.waits, [3000])
  let arrive = (_: Response) => {}
  const empty = start({ server: () => new Promise<Response>((done) => { arrive = done }) }).visit('')
  setTimeout(() => arrive(answer('at last')), 20)
  assert.equal(await (await empty.response)!.text(), 'at last')
  assert.equal((await start({ server: () => { throw new TypeError('no network') } }).visit('').response)!.type, 'error')
})

test('service worker: a new version says whether the page is of its version, and takes over only at the page\'s word', async () => {
  const sw = start()
  const answers: boolean[] = []
  for (const script of ['assets/index-1.js', 'assets/index-0.js']) {
    await sw.send('message', { data: { script: SITE + script }, ports: [{ postMessage: (same: boolean) => answers.push(same) }] }).rest()
  }
  assert.deepEqual(answers, [true, false])
  await sw.send('install').rest()
  // Not by itself, of its own version or not: the page may still be loading through the old worker.
  assert.equal(sw.did.tookOver, false)
  // The Update button, also that of a page from the first releases.
  sw.send('message', { data: 'skipWaiting' })
  assert.equal(sw.did.tookOver, true)
})

test('service worker: stores what the page loaded before it was there, then the other models and the sounds', async () => {
  const sw = start({ server: (name) => (name === 'worlds/isle/world.11111111.json' ? answer('gone', 404) : answer(name)) })
  await sw.send('install').rest()
  sw.asked.length = 0
  await sw.send('message', { data: { loaded: [`${SITE}assets/leather-2.ktx2`, `${SITE}assets/index-1.js`, 'https://elsewhere.test/x.js'], rest: false } }).rest()
  assert.deepEqual(sw.asked, [{ name: 'assets/leather-2.ktx2', cache: 'force-cache' }])
  await sw.send('message', { data: { loaded: [], rest: true } }).rest()
  assert.deepEqual(sw.asked.slice(1).map((a) => a.name), COPY.later)
  // The island: all the browser still has of it, and nothing downloaded for it.
  sw.asked.length = 0
  await sw.send('message', { data: { loaded: [`${SITE}worlds/isle/world.11111111.json`], rest: true } }).rest()
  assert.deepEqual(sw.asked, COPY.used.slice(2).map((name) => ({ name, cache: 'only-if-cached' })))
  assert.ok(sw.caches.names().includes('worlds/isle/height.22222222.bin'))
  assert.ok(!sw.caches.names().includes('worlds/isle/world.11111111.json'), 'a failure out of the browser\'s cache is not stored')
  // On a later visit the page's island files are stored: no reason to look for the rest.
  sw.asked.length = 0
  await sw.send('message', { data: { loaded: [`${SITE}worlds/isle/height.22222222.bin`], rest: true } }).rest()
  assert.deepEqual(sw.asked, [])
})

test('service worker: a file the site needs that has gone from the store comes back', async () => {
  const caches = new Caches()
  await start({ caches }).send('install').rest()
  await (await caches.open('ot-files')).delete('assets/car-1.glb')
  const sw = start({ caches })
  await sw.send('message', { data: { loaded: [], rest: false } }).rest()
  assert.deepEqual(sw.asked.map((a) => a.name), ['assets/car-1.glb'])
})

test('service worker: a file that does not come is passed over, a full disk ends the storing', async () => {
  const gone = start({ server: (name) => (name === 'assets/truck-1.glb' ? answer('gone', 404) : answer(name)) })
  await gone.send('message', { data: { loaded: [], rest: true } }).rest()
  assert.ok(gone.caches.names().includes('assets/horn-1.wav'))
  const full = start()
  full.caches.put = fullDisk
  await full.send('message', { data: { loaded: [], rest: true } }).rest()
  assert.equal(full.asked.length, 1)
})
