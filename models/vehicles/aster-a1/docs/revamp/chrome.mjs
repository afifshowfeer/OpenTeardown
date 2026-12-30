/** Drives an installed Chrome through its debugging port, for capture.mjs and compare.mjs. No packages needed. */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * A new Chrome with one page: `send` a protocol command, run `js`, `open` a test-drive address and wait for the island.
 * `chip`: on a laptop with two graphics chips, 'fast' or 'weak' (the one built into the processor, which browsers on Windows
 * use unless told otherwise). `uncapped`: frames as fast as they come, not 60 a second, so a frame's time is what it costs
 * (the world's frame pacer is turned off for it: `pace=off` goes on every address opened).
 * `size`: the window, CSS pixels and pixel ratio. `network`: 'fast4g' slows the network as Chrome's "Fast 4G" preset
 * (9 Mbit/s down, 1.5 Mbit/s up, 165 ms, each scaled as Chrome scales its presets; provisional), 'slow4g' as its "Slow 4G"
 * (1.6 Mbit/s down, 750 kbit/s up, 562.5 ms), and turns off the cache.
 */
export const NETWORKS = {
  fast4g: { offline: false, latency: 60 * 2.75, downloadThroughput: (9e6 / 8) * 0.9, uploadThroughput: (1.5e6 / 8) * 0.9 },
  slow4g: { offline: false, latency: 150 * 3.75, downloadThroughput: (1.6e6 / 8) * 0.9, uploadThroughput: (750e3 / 8) * 0.9 },
}
/**
 * For pictures that must match to the pixel (capture.mjs --still): the page's clock stands still while it loads, runs
 * `__still.run` frames of exactly 1/60 s when asked, then stands still again; Math.random is seeded. Animation (wind,
 * sea, grass) is then at the same instant in both builds.
 */
const STILL = `(() => {
  const S = window.__still = { t: 0, run: 0, frames: 0 }
  let lastReal = -1
  performance.now = () => S.t
  const d0 = 1767225600000
  Date.now = () => d0 + Math.round(S.t)
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (f) => raf((real) => {
    if (real !== lastReal) { lastReal = real; if (S.run > 0) { S.t += 1000 / 60; S.run--; S.frames++ } }
    f(S.t)
  })
  let seed = 1
  Math.random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 }
})()`
export async function openChrome({ phone = false, chip = 'fast', uncapped = false, size, network, still = false } = {}) {
  const chromePath = [
    process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome',
  ].find((p) => p && existsSync(p))
  if (!chromePath) throw new Error('Chrome not found: set CHROME to its path')
  const port = 9400 + Math.floor(Math.random() * 400)
  // A fresh profile for each run, removed again on close (they are about 100 MB each and were once left to fill the disk).
  const profile = mkdtempSync(join(tmpdir(), 'capture-'))
  const removeProfile = () => { try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* still locked */ } }
  process.once('exit', removeProfile)
  const chrome = spawn(chromePath, [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--ignore-gpu-blocklist', chip === 'weak' ? '--force_low_power_gpu' : '--force_high_performance_gpu',
    ...(uncapped ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), 'about:blank',
  ], { stdio: 'ignore' })
  let target
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(300)
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page') } catch { /* not up yet */ }
  }
  if (!target) throw new Error('Chrome did not start')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => { ws.onopen = r })
  let id = 0
  const waiting = new Map()
  /** The page's errors, shown when a view does not load. */
  const log = []
  /** Listeners for the browser's events, by method (`on`). */
  const listeners = new Map()
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data)
    if (d.method) listeners.get(d.method)?.(d.params)
    if (d.method === 'Runtime.exceptionThrown') log.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text)
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') log.push(d.params.args.map((a) => a.description ?? a.value).join(' '))
    waiting.get(d.id)?.(d)
    waiting.delete(d.id)
  }
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
  const js = async (expression) => {
    const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  await send('Runtime.enable')
  if (still) {
    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', { source: STILL })
  }
  // `phone: 'weak'` (perf revamp phase 7b): a lower-end phone, 720 x 1600 at 2x, the processor slowed 6 times; with the
  // weak chip (the laptop's built-in one) for its graphics budget.
  await send('Emulation.setDeviceMetricsOverride', phone === 'weak'
    ? { width: 800, height: 360, deviceScaleFactor: 2, mobile: true }
    : phone
    ? { width: 844, height: 390, deviceScaleFactor: 3, mobile: true }
    : { width: size?.[0] ?? 1280, height: size?.[1] ?? 720, deviceScaleFactor: size?.[2] ?? 1, mobile: false })
  if (network) {
    if (!NETWORKS[network]) throw new Error(`network: one of ${Object.keys(NETWORKS).join(', ')}`)
    await send('Network.enable')
    await send('Network.setCacheDisabled', { cacheDisabled: true })
    // The service worker's own fetches are not slowed, and it answers world files from its cache: with it, a slowed run
    // measured a fast one from the second page load on (perf revamp phase 5).
    await send('Network.setBypassServiceWorker', { bypass: true })
    await send('Network.emulateNetworkConditions', NETWORKS[network])
  }
  if (phone) {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    await send('Emulation.setCPUThrottlingRate', { rate: phone === 'weak' ? 6 : 4 })
  }
  const close = async () => {
    send('Browser.close')
    await new Promise((r) => { if (chrome.exitCode !== null) r(); else { chrome.once('exit', r); setTimeout(r, 5000) } })
    removeProfile()
  }
  const open = async (url, name = url) => {
    // Added as it is, so the rest of the address is not encoded again.
    if (uncapped && /^https?:/.test(url) && !/[?&]pace=/.test(url)) url += `${url.includes('?') ? '&' : '?'}pace=off`
    await send('Page.navigate', { url })
    await sleep(1500)
    let ready = false
    // Over "Slow 4G" with the cache off the island's first load takes minutes on Full: wait up to about 10.
    const tries = network === 'slow4g' ? 900 : 200
    for (let i = 0; i < tries && !ready; i++) {
      await sleep(700)
      ready = (await js(`globalThis.__testDrive?.getState().world?.state`)) === 'ready'
    }
    if (ready) return
    const world = await js('JSON.stringify(globalThis.__testDrive?.getState().world ?? null)').catch(() => null)
    await close()
    throw new Error(`${name}: the island did not load (is its dev server running?): ${world}\n${log.join('\n')}`)
  }
  /** Calls `fn` with the params of each `method` event the browser sends (one listener a method). */
  const on = (method, fn) => listeners.set(method, fn)
  return { send, js, open, close, log, on }
}

/** The roads of the island served on `site`, and `road@metres` turned into an address there, facing along the road. */
export async function roadsOf(site) {
  // A built site has a hash in the file's name, which its sw.js lists; the dev server has neither.
  const listed = (await (await fetch(`http://localhost:${site}/sw.js`)).text()).match(/worlds\/aster-a1\/roads\.[0-9a-f]{8}\.json/)
  const r = (await (await fetch(`http://localhost:${site}/${listed?.[0] ?? 'worlds/aster-a1/roads.json'}`)).json()).roads
  return Array.isArray(r) ? r : Object.entries(r).map(([name, v]) => ({ name, ...v }))
}
export function addressOf(network, query) {
  const [, name, s] = /^(\w+)@(\d+)(?:&.*)?$/.exec(query) ?? []
  if (!name) return query
  const { points } = network.find((r) => r.name === name)
  const i = Math.min(Number(s), points.length - 4)
  const [a, b] = [points[i], points[i + 3]]
  return `at&at=${a[0]},${a[1]},${((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI).toFixed(1)}${query.includes('&') ? query.slice(query.indexOf('&')) : ''}`
}
