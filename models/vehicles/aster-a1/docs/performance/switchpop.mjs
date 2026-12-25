/**
 * How much a terrain level switch shows (perf revamp phase 5): with the page's clock held (capture.mjs --still), a picture; then
 * the chunk in view that is nearest to switching (drawn at a level, just past that level's band) is put on its coarser level,
 * as the next metre of driving would, and a second picture. The share of pixels that changed is what the switch shows; with
 * the land blending between levels it should be next to none.
 *
 *   node switchpop.mjs [--port 5297] [--views hill_climb@420,forest_trail@560] [--out <folder>] [--window 0,8]
 *
 * `--window`: how far past its band's edge a chunk may be, m (the default suits the blended land, which switches a few metres
 * past it; a build from before switched right at the edge: --window -6,4).
 *
 * Works on builds from before the blend too (same terrain fields), so the two can be compared.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { addressOf, openChrome, roadsOf, sleep } from '../revamp/chrome.mjs'

const args = process.argv.slice(2)
const opt = (name, or) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
const port = opt('--port', '5297')
const views = opt('--views', 'hill_climb@420,hill_climb@640,switchbacks@150,ridge_descent@520,forest_trail@560,forest_trail@900,town_link@60,long_straight@620').split(',')
const out = opt('--out') ? resolve(opt('--out')) : null
const [lo, hi] = opt('--window', '0,8').split(',').map(Number)
if (out) mkdirSync(out, { recursive: true })

/** In the page: picks the chunk to switch (level 0 or 1 first, the nearest to its band's edge), switches it; returns what it did. */
const SWITCH = `(() => {
  const { terrain: T, island } = globalThis.__terrain
  const p = island.worldToLocal(globalThis.__three.camera.position.clone()), x = p.x, y = -p.z
  const seen = (c) => {
    const { batch, node } = c.drawn
    const id = batch >= 2 ? T.instances.get(node) : T.slots[batch].find((s) => s.node === node)?.instance
    return id !== undefined && T.batches[batch].getVisibleAt(id)
  }
  let best = null
  for (const c of T.chunks) {
    if (!c.drawn || !seen(c)) continue
    const L = c.drawn.batch
    if (L > 3 || c.batchOf[L] !== L || c.batchOf[L + 1] === L) continue
    const [x0, y0, x1, y1] = c.chunk.bounds
    const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1))
    const past = d - T.bands[L]
    if (past < ${lo} || past > ${hi}) continue
    const score = L * 100 + Math.abs(past)
    if (!best || score < best.score) best = { c, L, d, score }
  }
  if (!best) return JSON.stringify(null)
  const { c, L, d } = best
  const t = T.target(c, L + 1)
  T.hide(c.drawn)
  if (t.batch >= 2) T.batches[t.batch].setVisibleAt(T.instances.get(t.node), true)
  // (a build from before phase 5 takes the batch and node, a later one what target() gave)
  else if (T.showDynamic.length === 1) T.showDynamic(t)
  else T.showDynamic(t.batch, t.node)
  c.drawn = t
  return JSON.stringify({ chunk: c.chunk.id, from: L, to: t.batch, away: Math.round(d * 10) / 10, band: T.bands[L] })
})()`

const DIFF = (a, b) => `(async () => {
  const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = 'data:image/png;base64,' + src })
  const [p, q] = await Promise.all([load(${JSON.stringify(a)}), load(${JSON.stringify(b)})])
  const c = new OffscreenCanvas(p.width, p.height), g = c.getContext('2d')
  g.drawImage(p, 0, 0); const A = g.getImageData(0, 0, p.width, p.height).data
  g.drawImage(q, 0, 0); const B = g.getImageData(0, 0, p.width, p.height).data
  let n = 0, worst = 0
  for (let i = 0; i < A.length; i += 4) {
    const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]))
    if (d > 2) n++
    worst = Math.max(worst, d)
  }
  return JSON.stringify({ share: n / (p.width * p.height), worst })
})()`

const roads = await roadsOf(port)
const rows = []
for (const view of views) {
  const { send, js, open, close } = await openChrome({ still: true })
  try {
    await open(`http://localhost:${port}/?testdrive=${addressOf(roads, view)}`, view)
    await js(`(() => { const s = document.createElement('style'); s.textContent = 'body *:not(:has(canvas)):not(canvas){visibility:hidden!important}'; document.head.append(s) })()`)
    await js('__still.run = 300')
    for (let i = 0; i < 200 && (await js('__still.run')) > 0; i++) await sleep(100)
    // The car stands still from here on: nothing but the switch changes.
    await js('globalThis.__testDrive.setState({ paused: true })')
    await sleep(1500)
    const before = (await send('Page.captureScreenshot', { format: 'png' })).result.data
    const did = JSON.parse(await js(SWITCH))
    await sleep(800)
    const after = (await send('Page.captureScreenshot', { format: 'png' })).result.data
    // The same picture again with nothing changed: how much two frames differ by themselves.
    await sleep(800)
    const again = (await send('Page.captureScreenshot', { format: 'png' })).result.data
    const d = JSON.parse(await js(DIFF(before, after)))
    const noise = JSON.parse(await js(DIFF(after, again)))
    if (out) {
      writeFileSync(join(out, `${view.replace(/[@]/g, '_')}-before.png`), Buffer.from(before, 'base64'))
      writeFileSync(join(out, `${view.replace(/[@]/g, '_')}-after.png`), Buffer.from(after, 'base64'))
    }
    rows.push({ view, did, ...d, noise: noise.share })
    console.log(view.padEnd(22), did ? `${did.chunk} level ${did.from} -> ${did.to} at ${did.away} m (band ${did.band} m):` : 'no chunk near a band edge:',
      `${(100 * d.share).toFixed(3)} % of pixels changed (largest ${d.worst}); by itself ${(100 * noise.share).toFixed(3)} %`)
  } catch (e) {
    console.log(view, 'failed:', e.message.split('\n')[0])
  } finally {
    await close()
  }
}
const done = rows.filter((r) => r.did)
console.log(`MEAN over ${done.length} switches: ${(100 * done.reduce((s, r) => s + r.share, 0) / Math.max(1, done.length)).toFixed(3)} % of pixels changed`)
