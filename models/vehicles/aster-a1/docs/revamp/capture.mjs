/**
 * Takes the same pictures and draw counts of the test drive's island every time, to compare before and after
 * (WORLD_REVAMP.md, section 3). No packages needed: it drives an installed Chrome through its debugging port.
 *
 *   npx vite --config apps/explorer/vite.config.ts --port 5199 --strictPort      (in another terminal)
 *   node models/vehicles/aster-a1/docs/revamp/capture.mjs <out folder> [--phone] [--only rocks,forest] [--query real]
 *     [--lap]          (instead of the usual views: every road, a picture each 150 m)
 *     [--port 5198]      (another dev server, e.g. one started with WORLD_EXPORT=<trial export folder>)
 *
 * Writes <view>.jpg and stats.json. `--phone` is an 844 x 390 touch screen at 3x with the processor slowed 4 times:
 * it shows main-thread cost (physics, draw calls), NOT a phone's graphics chip. Only a real phone shows that.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const args = process.argv.slice(2)
const phone = args.includes('--phone')
const onlyAt = args.indexOf('--only')
const only = onlyAt >= 0 ? args[onlyAt + 1].split(',') : null
/** Added to every address, e.g. `--query real` (the car's real parts instead of the cheap copy). */
const extra = args.includes('--query') ? `&${args[args.indexOf('--query') + 1]}` : ''
const site = args.includes('--port') ? args[args.indexOf('--port') + 1] : '5199'
if (!args[0] || args[0].startsWith('--')) throw new Error('usage: capture.mjs <out folder> [--phone] [--only a,b]')
const out = resolve(args[0])
mkdirSync(out, { recursive: true })

/** Name and query: spots are SPOTS in testDriveStore.ts; cam = yaw, pitch (degrees), distance (m). */
let network
const VIEWS = [
  ['rocks', 'rocks&cam=200,12,7'], ['rocks2', 'rocks&cam=0,20,9&nocar'], ['potholes', 'potholes&cam=0,20,9&nocar'],
  ['forest', 'forest&cam=0,12,8&nocar'], ['centre', 'centre&cam=60,10,10&nocar'], ['beach', 'beach&cam=0,8,10&nocar'],
  ['summit', 'summit&cam=0,8,12&nocar'], ['car', 'yard&cam=200,8,4'], ['town', 'town'], ['straight', 'straight'], ['yard', 'yard'],
  // On the roads, from behind the car: road and metres along it (phase 4).
  ['meadow', 'hill_climb@70'], ['climb', 'hill_climb@420'], ['heath', 'hill_climb@640'], ['hairpins', 'switchbacks@150'],
  ['descent', 'ridge_descent@520'], ['trail', 'forest_trail@560'], ['glade', 'forest_trail@900'], ['fields', 'town_link@60'],
  ['grass', 'at&at=60,-130,40&cam=215,9,6'], ['lane', 'pothole_lane@190'], ['dunes', 'long_straight@620'], ['copse', 'straight_link_E@150'],
].filter(([n]) => !only || only.includes(n))

if (args.includes('--lap')) {
  // Every road, a picture each 150 m.
  VIEWS.length = 0
  for (const r of await roads()) for (let s = 30; s < r.length; s += 150) VIEWS.push([`${r.name}-${s}`, `${r.name}@${s}`])
  if (only) VIEWS.splice(0, VIEWS.length, ...VIEWS.filter(([n]) => only.some((o) => n.startsWith(o))))
}
async function roads() {
  if (!network) {
    const r = (await (await fetch(`http://localhost:${site}/worlds/aster-a1/roads.json`)).json()).roads
    network = Array.isArray(r) ? r : Object.entries(r).map(([name, v]) => ({ name, ...v }))
  }
  return network
}
/** `road@metres` as an address: there, facing along the road. */
async function address(query) {
  const [, name, s] = /^(\w+)@(\d+)$/.exec(query) ?? []
  if (!name) return query
  const { points } = (await roads()).find((r) => r.name === name)
  const i = Math.min(Number(s), points.length - 4)
  const [a, b] = [points[i], points[i + 3]]
  return `at&at=${a[0]},${a[1]},${((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI).toFixed(1)}`
}

const chromePath = [
  process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome',
].find((p) => p && existsSync(p))
if (!chromePath) throw new Error('Chrome not found: set CHROME to its path')
const port = 9400 + Math.floor(Math.random() * 400)
spawn(chromePath, [
  '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'capture-'))}`,
  '--no-first-run', '--ignore-gpu-blocklist', '--force_high_performance_gpu', 'about:blank',
], { stdio: 'ignore' })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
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
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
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
await send('Emulation.setDeviceMetricsOverride', phone
  ? { width: 844, height: 390, deviceScaleFactor: 3, mobile: true }
  : { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false })
if (phone) {
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await send('Emulation.setCPUThrottlingRate', { rate: 4 })
}

/** Draw calls and triangles of one full frame, shadow pass included, with and without each part. */
const COUNTS = `(() => {
  const { gl, scene, camera } = window.__three
  const draw = () => { gl.render(scene, camera); const r = gl.info.render; return { calls: r.calls, triangles: r.triangles } }
  const without = (objects) => {
    const was = objects.map((o) => o.visible)
    objects.forEach((o) => { o.visible = false })
    const r = draw()
    objects.forEach((o, i) => { o.visible = was[i] })
    return r
  }
  const island = scene.getObjectByName('Island')
  const named = (n) => island.children.filter((o) => o.name === n)
  return JSON.stringify({
    all: draw(), noTerrain: without(named('Terrain')), noScatter: without(named('Scatter')),
    noCar: without(scene.children.filter((o) => o !== island && !o.isLight && o.name !== 'Sky')),
    memory: gl.info.memory, frameMs: window.__worldStats.frameMs, dpr: window.__worldStats.dpr, level: window.__worldStats.level,
  })
})()`

const stats = {}
for (const [name, query] of VIEWS) {
  await send('Page.navigate', { url: `http://localhost:${site}/?testdrive=${await address(query)}${extra}` })
  await sleep(1500)
  let ready = false
  for (let i = 0; i < 200 && !ready; i++) {
    await sleep(700)
    ready = (await js(`globalThis.__testDrive?.getState().world?.state`)) === 'ready'
  }
  if (!ready) {
    const world = await js('JSON.stringify(globalThis.__testDrive?.getState().world ?? null)').catch(() => null)
    await send('Browser.close')
    throw new Error(`${name}: the island did not load (is the dev server on port ${site}?): ${world}\n${log.join('\n')}`)
  }
  // The picture without the controls.
  await js(`(() => { const s = document.createElement('style'); s.textContent = 'body *:not(:has(canvas)):not(canvas){visibility:hidden!important}'; document.head.append(s) })()`)
  await sleep(5000)
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 })
  writeFileSync(join(out, `${phone ? 'phone-' : ''}${name}.jpg`), Buffer.from(shot.result.data, 'base64'))
  stats[name] = JSON.parse(await js(COUNTS))
  console.log(name, JSON.stringify(stats[name]))
  // A shader that does not compile leaves its meshes out of the picture without stopping anything.
  if (log.length) console.error(`${name}: errors on the page:\n${log.splice(0).join('\n').slice(0, 3000)}`)
}
writeFileSync(join(out, phone ? 'stats-phone.json' : 'stats.json'), JSON.stringify(stats, null, 1))
await send('Browser.close')
process.exit(0)
