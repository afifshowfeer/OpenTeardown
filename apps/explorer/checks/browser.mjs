import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Drives an installed Chrome or Edge through its debugging port, for the checks in this folder. No packages needed. */

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The browser CHROME names, else the first of these that is installed. */
const BROWSERS = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/microsoft-edge', '/usr/bin/chromium', '/usr/bin/chromium-browser',
]

/** The screens the checks use, CSS pixels. */
const SCREENS = {
  computer: { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false },
  phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
  turned: { width: 844, height: 390, deviceScaleFactor: 2, mobile: true },
}

/** Runs before the page's own scripts: counts the draw calls, and keeps the longest time between two pictures (ms). */
const WATCH = `(() => {
  const seen = window.__seen = { draws: 0, worst: 0, last: 0 }
  const count = (on, name) => { const was = on[name]; if (was) on[name] = function (...a) { seen.draws++; return was.apply(this, a) } }
  const gl = WebGL2RenderingContext.prototype, extension = gl.getExtension, known = new WeakSet()
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) count(gl, name)
  gl.getExtension = function (name) {
    const e = extension.call(this, name)
    if (e && !known.has(e)) { known.add(e); count(e, 'multiDrawElementsWEBGL'); count(e, 'multiDrawArraysWEBGL') }
    return e
  }
  const frame = (t) => { if (seen.last) seen.worst = Math.max(seen.worst, t - seen.last); seen.last = t; requestAnimationFrame(frame) }
  requestAnimationFrame(frame)
})()`

/** A key by its place on the keyboard: what it types, and its number. */
function keyOf(code) {
  const named = { Space: [' ', 32], Escape: ['Escape', 27], Tab: ['Tab', 9], ShiftLeft: ['Shift', 16] }[code]
  const [key, number] = named ?? [code.at(-1).toLowerCase(), code.at(-1).charCodeAt(0)]
  return { key, code, windowsVirtualKeyCode: number }
}

/** What is still open when the checks are stopped halfway. */
const running = new Map()
process.on('exit', () => running.forEach((tidy, browser) => { browser.kill(); tidy() }))

/** A new browser with a profile of its own, at `site`, on one of the `SCREENS`; `switches`: more of them for this one. */
export async function openPage(site, screen = 'computer', switches = []) {
  const path = BROWSERS.find((p) => p && existsSync(p))
  if (!path) throw new Error('No Chrome or Edge found: set CHROME to the path of one.')
  const profile = mkdtempSync(join(tmpdir(), 'openteardown-check-'))
  const browser = spawn(path, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--mute-audio', '--ignore-gpu-blocklist', '--force_high_performance_gpu', ...(process.env.CHROME_ARGS?.split(' ') ?? []), ...switches, 'about:blank',
  ], { stdio: 'ignore' })
  const tidy = () => { try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }) } catch { /* a file is still locked */ } }
  running.set(browser, tidy)

  // The browser writes the port it chose into its profile.
  let target
  for (let i = 0; i < 100 && !target; i++) {
    await sleep(200)
    try {
      const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page')
    } catch { /* not up yet */ }
  }
  if (!target) throw new Error(`${path} did not start`)
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => { socket.onopen = r })
  const waiting = new Map(), listeners = new Map()
  let id = 0
  socket.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (m.method) return listeners.get(m.method)?.(m.params)
    const w = waiting.get(m.id)
    waiting.delete(m.id)
    if (m.error) w?.no(new Error(`${w.method}: ${m.error.message}`))
    else w?.ok(m.result)
  }
  const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, { ok, no, method }); socket.send(JSON.stringify({ id, method, params })) })

  /** What the page complained of. */
  const errors = []
  listeners.set('Runtime.exceptionThrown', ({ exceptionDetails: e }) => errors.push(e.exception?.description ?? e.text))
  listeners.set('Runtime.consoleAPICalled', ({ type, args }) => { if (type === 'error') errors.push(args.map((a) => a.description ?? a.value).join(' ')) })
  listeners.set('Log.entryAdded', ({ entry }) => { if (entry.level === 'error') errors.push(`${entry.text} ${entry.url ?? ''}`) })
  for (const domain of ['Page', 'Runtime', 'Log', 'Network']) await send(`${domain}.enable`)
  await send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH })
  const { mobile } = SCREENS[screen]
  await send('Emulation.setDeviceMetricsOverride', SCREENS[screen])
  if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })

  const js = async (expression) => {
    const { result, exceptionDetails: e } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (e) throw new Error(e.exception?.description ?? e.text)
    return result.value
  }
  /** Waits until `expression` holds; `what` says what was waited for, if it never does. */
  const until = async (expression, what, seconds = 60) => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(100)) {
      try { if (await js(expression)) return } catch { /* the page is on its way to another address */ }
    }
    throw new Error(`${what}: not within ${seconds} s`)
  }
  const go = (address) => send('Page.navigate', { url: site + address })
  /** Until the model is on the screen and nothing is being drawn any more. */
  const settled = async (seconds = 90) => {
    await until(`!!document.querySelector('.slide canvas') && !document.querySelector('.loading, .slide.coming') && __seen.draws > 20
      && performance.getEntriesByType('resource').some((r) => /model[^/]*[.]glb/.test(r.name) && r.responseEnd > 0)`, 'the model on the screen', seconds)
    let before = -1, still = 0
    for (const end = Date.now() + seconds * 1000; still < 4; await sleep(400)) {
      const now = await js('__seen.draws')
      still = now === before ? still + 1 : 0
      before = now
      if (Date.now() > end) throw new Error(`the page still draws after ${seconds} s, though nobody touches it`)
    }
  }
  /** Presses what `selector` names, with a finger or the mouse, in its middle: so nothing may lie over it. `words`: how its text begins. */
  const press = async (selector, words = '') => {
    const at = await js(`(() => {
      const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => !e.closest('[inert]') && e.offsetParent && e.innerText.trim().startsWith(${JSON.stringify(words)}))
      if (!e) return null
      e.scrollIntoView({ block: 'nearest' })
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, top = document.elementFromPoint(x, y)
      return { x, y, over: e.contains(top) || top?.contains(e) ? null : top?.className ?? 'nothing' } })()`)
    if (!at) throw new Error(`there is no ${selector} ${words}`)
    if (at.over) throw new Error(`${selector} ${words} lies under ${at.over}`)
    if (mobile) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] })
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 })
    await sleep(200)
  }
  const hold = (code) => send('Input.dispatchKeyEvent', { type: 'keyDown', ...keyOf(code) })
  const release = (code) => send('Input.dispatchKeyEvent', { type: 'keyUp', ...keyOf(code) })
  const key = async (code) => { await hold(code); await release(code); await sleep(200) }

  /** Files whose address matches `pattern` do not come, until `pattern` is null. */
  let refused = null
  listeners.set('Fetch.requestPaused', ({ requestId, request }) => {
    if (refused?.test(request.url)) return send('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' }).catch(() => {})
    send('Fetch.continueRequest', { requestId }).catch(() => {})
  })
  const refuse = async (pattern) => {
    refused = pattern
    // The service worker would ask for the files by itself, out of sight of this.
    await send('Network.setBypassServiceWorker', { bypass: true })
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  }

  /** The page as it looks, a data URL; kept in `file` when one is named. */
  const picture = async (file) => {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    if (file) writeFileSync(file, Buffer.from(data, 'base64'))
    return `data:image/png;base64,${data}`
  }
  /** The 3D view alone, without the words and buttons over it. */
  const view = async () => {
    await js(`void document.head.append(Object.assign(document.createElement('style'), { id: 'view-alone', textContent: '* { visibility: hidden !important } .slide canvas { visibility: visible !important }' }))`)
    const url = await picture()
    await js(`document.getElementById('view-alone').remove()`)
    return url
  }
  /** What share of the 3D view, 0 to 1, looks clearly different in two pictures. */
  const difference = (a, b) => js(`(async () => {
    const box = document.querySelector('.slide canvas').getBoundingClientRect(), k = devicePixelRatio
    const [w, h] = [Math.round(box.width * k), Math.round(box.height * k)]
    const [p, q] = await Promise.all([${JSON.stringify(a)}, ${JSON.stringify(b)}].map(async (url) => {
      const image = new Image()
      image.src = url
      await image.decode()
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true })
      c.drawImage(image, -box.x * k, -box.y * k)
      return c.getImageData(0, 0, w, h).data
    }))
    let n = 0
    for (let i = 0; i < p.length; i += 4) if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 24) n++
    return n / (p.length / 4) })()`)

  /** What share of the view's middle has an edge in it: next to nothing if no model is drawn there. */
  const detail = async () => js(`(async () => {
    const box = document.querySelector('.slide canvas').getBoundingClientRect(), k = devicePixelRatio
    const [w, h] = [Math.round(box.width * k / 2), Math.round(box.height * k / 2)]
    const image = new Image()
    image.src = ${JSON.stringify(await picture())}
    await image.decode()
    const c = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true })
    c.drawImage(image, -box.x * k - w / 2, -box.y * k - h / 2)
    const p = c.getImageData(0, 0, w, h).data
    let n = 0
    for (let i = 0; i < p.length - 8; i += 4) if (Math.abs(p[i] - p[i + 8]) + Math.abs(p[i + 1] - p[i + 9]) + Math.abs(p[i + 2] - p[i + 10]) > 24) n++
    return n / (p.length / 4) })()`)
  /** The controls that a thumb would miss (they react on less than 44 px) or that lie under something else. Marks that let a finger through are none. */
  const cramped = () => js(`(() => {
    const CONTROLS = 'button, a[href], input, select, summary, [role=slider]'
    const owner = (x, y) => { const at = document.elementFromPoint(x, y); return at?.closest(CONTROLS) ?? at?.closest('label')?.control ?? at }
    const name = (e) => (e?.getAttribute('aria-label') || e?.innerText || e?.className || e?.tagName || 'nothing').toString().trim().split('\\n')[0].slice(0, 40)
    return [...document.querySelectorAll(CONTROLS)].flatMap((e) => {
      if (e.closest('[inert]') || e.disabled || getComputedStyle(e).pointerEvents === 'none' || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return []
      e.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2
      if (r.width < 2 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return []
      const mine = (x, y) => { const o = owner(x, y); return o === e || e.contains(o) }
      if (!mine(x, y)) return [name(e) + ' lies under ' + name(owner(x, y))]
      const run = (dx, dy) => { let n = 1; while (n < 44 && mine(x + dx * n, y + dy * n)) n++; return n - 1 }
      const [w, h] = [run(-1, 0) + run(1, 0) + 1, run(0, -1) + run(0, 1) + 1]
      return Math.min(w, h) < 44 ? [name(e) + ' reacts on ' + w + ' x ' + h + ' px'] : []
    }) })()`)

  const close = async () => {
    send('Browser.close').catch(() => {})
    await new Promise((r) => { browser.once('exit', r); setTimeout(r, 5000) })
    running.delete(browser)
    tidy()
  }
  return { js, until, go, settled, press, hold, release, key, refuse, picture, view, difference, detail, cramped, errors, close }
}
