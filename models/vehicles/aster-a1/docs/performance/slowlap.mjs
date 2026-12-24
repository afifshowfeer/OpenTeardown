/**
 * A recording of the lap to watch slowed down (perf revamp phase 5): the same lap as lap.mjs (the car carried along every road
 * at `--speed` m/s, the chase camera, streaming as it comes), with every frame Chrome draws kept as it is drawn (its screencast),
 * and every terrain level switch in view logged with its time. Writes to `--out`:
 *
 *   frames/00000.jpg ...   the frames, as drawn
 *   events.json            each frame's time, and each switch: when, which chunk, from and to which level, whether the chunk
 *                          had blended all the way first (a switch that had not can show; builds without the blend: all can),
 *                          and whether it came in the first 2 s on a road (after the jump there, not from driving)
 *   index.html             a player: open it (from the folder, through any static server) to watch at 1/4 speed or any other,
 *                          frame by frame, or jump from switch to switch
 *
 *   node slowlap.mjs --out <folder> [--port 5297] [--roads hill_climb,forest_trail] [--speed 30] [--network fast4g] [--phone]
 *
 * The screencast keeps up with the page, but on a slow machine it skips frames: `events.json` has every frame's own time, and
 * the player shows them at those times.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openChrome, roadsOf, sleep } from '../revamp/chrome.mjs'

const args = process.argv.slice(2)
const opt = (name, or) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
const port = opt('--port', '5297')
const speed = Number(opt('--speed', 30))
const out = resolve(opt('--out', 'slowlap'))
mkdirSync(join(out, 'frames'), { recursive: true })

const { send, js, open, close, log, on } = await openChrome({ phone: args.includes('--phone'), chip: 'fast', size: [960, 540, 1], network: opt('--network') })

// Every switch of a chunk in view, with the page's clock (performance.now) and how far the chunk had blended.
const WATCH = `(() => {
  const { terrain: T, island } = globalThis.__terrain, cam = globalThis.__three.camera
  const events = globalThis.__lapEvents = [], last = new Map(), lastK = new Map()
  const visible = (c) => {
    const { batch, node } = c.drawn
    const id = batch >= 2 ? T.instances.get(node) : T.slots[batch].find((s) => s.node === node)?.instance
    return id !== undefined && T.batches[batch].getVisibleAt(id)
  }
  const tick = () => {
    const p = island.worldToLocal(cam.position.clone()), x = p.x, y = -p.z
    for (const c of T.chunks) {
      if (!c.drawn) continue
      const was = last.get(c), wasK = lastK.get(c)
      last.set(c, c.drawn.batch); lastK.set(c, c.k)
      if (was === undefined || was === c.drawn.batch || !visible(c)) continue
      const [x0, y0, x1, y1] = c.chunk.bounds
      const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1))
      const k = c.k === undefined ? null : c.drawn.batch > was ? wasK ?? 0 : c.k
      events.push({ t: performance.timeOrigin + performance.now(), chunk: c.chunk.id, from: was, to: c.drawn.batch, away: Math.round(d * 10) / 10, blended: k === null ? false : k >= 0.98 })
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  return 'watching'
})()`

const PLAYER = `<!doctype html><meta charset="utf-8"><title>Lap, slowed</title>
<style>body{background:#111;color:#ddd;font:14px system-ui;margin:12px}img{display:block;max-width:100%}button,select{margin-right:6px}</style>
<img id="f"><p><button id="play">play</button><select id="rate"><option>0.1</option><option selected>0.25</option><option>0.5</option><option>1</option></select>
<button id="back">frame back</button><button id="fwd">frame on</button><button id="next">next switch</button><button id="nextShown">next unblended switch</button>
<span id="at"></span></p><p id="ev"></p>
<script type="module">
const { frames, switches } = await (await fetch('events.json')).json()
const img = document.getElementById('f'), at = document.getElementById('at'), ev = document.getElementById('ev')
let i = 0, playing = false, t = 0, wall = 0
const show = (k) => { i = Math.max(0, Math.min(frames.length - 1, k)); t = frames[i].t; img.src = 'frames/' + frames[i].file
  at.textContent = (t / 1000).toFixed(2) + ' s, frame ' + i + ' of ' + frames.length
  ev.textContent = switches.filter((e) => Math.abs(e.t - t) < 120).map((e) => e.chunk + ' ' + e.from + '>' + e.to + ' at ' + e.away + ' m' + (e.blended ? '' : ' NOT BLENDED')).join(' | ') }
const seek = (ms) => { let k = frames.findIndex((f) => f.t >= ms); show(k < 0 ? frames.length - 1 : Math.max(0, k - 6)) }
const loop = (now) => { if (!playing) return; t += (now - wall) * Number(document.getElementById('rate').value); wall = now
  while (i < frames.length - 1 && frames[i + 1].t <= t) i++; show(i); t = Math.max(t, frames[i].t); if (i < frames.length - 1) requestAnimationFrame(loop) }
document.getElementById('play').onclick = () => { playing = !playing; wall = performance.now(); if (playing) requestAnimationFrame(loop) }
document.getElementById('back').onclick = () => show(i - 1)
document.getElementById('fwd').onclick = () => show(i + 1)
document.getElementById('next').onclick = () => { const e = switches.find((e) => e.t > t + 200); if (e) seek(e.t) }
document.getElementById('nextShown').onclick = () => { const e = switches.find((e) => e.t > t + 200 && !e.blended); if (e) seek(e.t) }
show(0)
</script>`

const frames = []
let n = 0
try {
  let roads = await roadsOf(port)
  if (opt('--roads')) roads = roads.filter((r) => opt('--roads').split(',').includes(r.name))
  await open(`http://localhost:${port}/?testdrive=yard`)
  await js(`(() => { const s = document.createElement('style'); s.textContent = 'body *:not(:has(canvas)):not(canvas){visibility:hidden!important}'; document.head.append(s) })()`)
  await js(`__testDrive.getState().pickCamera('chase')`)
  await sleep(2000)
  console.log(await js(WATCH))
  on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = `${String(n++).padStart(5, '0')}.jpg`
    writeFileSync(join(out, 'frames', file), Buffer.from(data, 'base64'))
    frames.push({ file, t: metadata.timestamp * 1000 })
    send('Page.screencastFrameAck', { sessionId })
  })
  await send('Page.enable')
  await send('Page.startScreencast', { format: 'jpeg', quality: 75, everyNthFrame: 1 })
  const starts = []
  for (const road of roads) {
    starts.push(await js('performance.timeOrigin + performance.now()'))
    const pts = road.points.map((p) => [p[0], p[1]])
    await js(`new Promise((done) => {
      const T = globalThis.__testDrive; T.setState({ paused: true })
      const pts = ${JSON.stringify(pts)}; const s = [0]
      for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
      const L = s.at(-1); let at = 0, i = 0, last = performance.now()
      const step = () => {
        const now = performance.now(); const dt = now - last; last = now
        at += Math.min(0.1, dt / 1000) * ${speed}
        if (at >= L) return done()
        while (i < pts.length - 2 && s[i + 1] < at) i++
        const k = (at - s[i]) / (s[i + 1] - s[i]); const a = pts[i], b = pts[i + 1]
        T.sim().reset(a[0] + k * (b[0] - a[0]), a[1] + k * (b[1] - a[1]), Math.atan2(b[1] - a[1], b[0] - a[0]))
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step) })`)
    console.log(road.name, 'recorded,', n, 'frames so far')
  }
  await send('Page.stopScreencast')
  await sleep(500)
  const events = JSON.parse(await js('JSON.stringify(globalThis.__lapEvents)'))
  const t0 = frames[0]?.t ?? 0
  for (const f of frames) f.t = Math.round(f.t - t0)
  // A switch in the first 2 s on a road follows the jump there (the whole view changes at once), not the driving.
  for (const e of events) {
    e.jump = starts.some((s) => e.t >= s && e.t - s < 2000)
    e.t = Math.round(e.t - t0)
  }
  writeFileSync(join(out, 'events.json'), JSON.stringify({ speed, frames, switches: events }))
  writeFileSync(join(out, 'index.html'), PLAYER)
  const driving = events.filter((e) => !e.jump)
  console.log(`${frames.length} frames over ${(frames.at(-1)?.t / 1000).toFixed(0)} s (${(frames.length / Math.max(1, frames.at(-1)?.t / 1000)).toFixed(0)} a second); ` +
    `${events.length} switches in view, ${events.filter((e) => !e.blended).length} not blended all the way; ` +
    `driving (after 2 s on a road): ${driving.length} switches, ${driving.filter((e) => !e.blended).length} not blended`)
  if (log.length) console.log('errors on the page:', log.slice(0, 3))
} catch (e) {
  console.error(e)
} finally {
  close()
  await sleep(300)
  process.exit()
}
