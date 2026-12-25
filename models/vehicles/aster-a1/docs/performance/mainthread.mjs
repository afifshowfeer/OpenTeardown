/**
 * How busy the page's main thread is while the car is driven (perf revamp phase 6): the scripted driver
 * (`__testDrive.autodrive`, src/sim/autodrive.ts) drives each road in turn with the physics running, in the chase camera,
 * and for `--seconds` on each (after `--settle` seconds to load what is there) Chrome's own counters give the main
 * thread's busy time (all its tasks), the scripts' share of it, and every frame's time is kept. With `--profile <file>`
 * the whole run is also sampled (Chrome's CPU profile, written to the file) and the functions taking the most time on
 * the main thread are listed, by function and by source file.
 *
 *   npx vite build --config apps/explorer/vite.config.ts && npx vite preview --config apps/explorer/vite.config.ts --port 5196
 *   node mainthread.mjs [--port 5196] [--desktop] [--chip weak|fast] [--level light|medium|full|auto]
 *        [--roads forest_trail,long_straight] [--kmh 50] [--seconds 30] [--settle 4] [--profile run.cpuprofile] [--top 30] [--main]
 *        [--weak-phone] [--auto]
 *
 * `--weak-phone`: a lower-end phone (chrome.mjs: 720 x 1600 at 2x, the processor slowed 6 times). `--auto` prints, per road,
 * where Auto's governor stands and why (quality.ts).
 *
 * By default a phone is emulated (844 x 390 at 3x, touch, the processor slowed 4 times) with the 60 a second cap on, so
 * the busy share is the part of each frame's 16.7 ms the main thread works: the figure phase 6 is judged by.
 */
import { writeFileSync } from 'node:fs'
import { openChrome, roadsOf, sleep } from '../revamp/chrome.mjs'

const args = process.argv.slice(2)
const opt = (name, or) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
const port = opt('--port', '5196')
const level = opt('--level', 'auto')
const kmh = Number(opt('--kmh', 50))
const seconds = Number(opt('--seconds', 30))
const settle = Number(opt('--settle', 4))
const phone = args.includes('--desktop') ? false : args.includes('--weak-phone') ? 'weak' : true
const profileTo = opt('--profile')
const top = Number(opt('--top', 30))
const ROADS = (opt('--roads', 'forest_trail,long_straight,hill_climb,town_link')).split(',')
/** `--main`: the physics on the page (`?physics=main`), as before phase 6. */
const query = `testdrive=yard${args.includes('--main') ? '&physics=main' : ''}`

const { send, js, open, close, log } = await openChrome({ phone, chip: opt('--chip', 'weak'), uncapped: false, size: [1536, 730, 1.25] })
const metrics = async () => Object.fromEntries((await send('Performance.getMetrics')).result.metrics.map((m) => [m.name, m.value]))
const stat = (t) => {
  const s = [...t].sort((a, b) => a - b)
  return { n: s.length, mean: s.reduce((a, b) => a + b, 0) / Math.max(1, s.length), p99: s[Math.floor(s.length * 0.99)] ?? 0, worst: s.at(-1) ?? 0 }
}
const pct = (x) => `${(100 * x).toFixed(1)} %`
try {
  const all = await roadsOf(port)
  await open(`http://localhost:${port}/?${query}`)
  if (level !== 'auto') {
    await js(`localStorage['openteardown-graphics'] = JSON.stringify({ state: { graphics: '${level}' }, version: 1 })`)
    await open(`http://localhost:${port}/?${query}`)
  }
  for (let i = 0; i < 100 && !(await js('!!globalThis.__testDrive?.sim?.()')); i++) await sleep(300)
  await js(`__testDrive.getState().pickCamera('chase')`)
  await send('Performance.enable', { timeDomain: 'timeTicks' })
  await sleep(2000)
  if (profileTo) {
    await send('Profiler.enable')
    await send('Profiler.setSamplingInterval', { interval: 250 })
    await send('Profiler.start')
  }
  // Every frame's time, kept in the page; `__frames.on` false stops it.
  await js(`(() => { const f = globalThis.__frames = { t: [], on: true, last: performance.now() }
    const tick = () => { const now = performance.now(); if (f.on) f.t.push(now - f.last); f.last = now; requestAnimationFrame(tick) }
    requestAnimationFrame(tick) })()`)
  const totals = { busy: 0, script: 0, wall: 0, frames: [], physics: [] }
  for (const name of ROADS) {
    const road = all.find((r) => r.name === name)
    if (!road) { console.log(`no road ${name}`); continue }
    const xs = road.points.map((p) => p[0]), ys = road.points.map((p) => p[1])
    await js(`__testDrive.autodrive(${JSON.stringify(xs)}, ${JSON.stringify(ys)}, ${kmh}).then((w) => { globalThis.__where = w })`)
    await sleep(settle * 1000)
    await js('globalThis.__frames.t.length = 0; globalThis.__phys = []; globalThis.__physTimer = setInterval(() => __phys.push(__testDrive.physicsMs()), 250)')
    const a = await metrics()
    await sleep(seconds * 1000)
    const b = await metrics()
    const frames = await js('globalThis.__frames.t.slice()')
    const phys = await js('clearInterval(globalThis.__physTimer), globalThis.__phys')
    const where = await js('globalThis.__where?.()')
    const wall = b.Timestamp - a.Timestamp, busy = b.TaskDuration - a.TaskDuration, script = b.ScriptDuration - a.ScriptDuration
    totals.busy += busy; totals.script += script; totals.wall += wall; totals.frames.push(...frames); totals.physics.push(...phys)
    const f = stat(frames), p = stat(phys)
    console.log(`${name.padEnd(16)} main thread busy ${pct(busy / wall).padStart(7)} (${((1000 * busy) / Math.max(1, frames.length)).toFixed(2)} ms a frame), ` +
      `scripts ${pct(script / wall).padStart(7)}; frames ${f.mean.toFixed(1)} ms mean, p99 ${f.p99.toFixed(1)}, worst ${f.worst.toFixed(0)} (${f.n}); ` +
      `physics ${p.mean.toFixed(2)} ms a frame;${args.includes('--auto') ? ` ${await js('window.__worldStats?.auto ?? window.__worldStats?.rung')};` : ''} at ${where ? `${Math.round(where.s)} of ${Math.round(where.length)} m, ${where.off.toFixed(1)} m off the line` : '?'}`)
  }
  await js('__testDrive.autodrive(null); globalThis.__frames.on = false')
  const f = stat(totals.frames), p = stat(totals.physics)
  console.log(`${'ALL'.padEnd(16)} main thread busy ${pct(totals.busy / totals.wall).padStart(7)} (${((1000 * totals.busy) / Math.max(1, f.n)).toFixed(2)} ms a frame), ` +
    `scripts ${pct(totals.script / totals.wall).padStart(7)}; frames ${f.mean.toFixed(1)} ms mean, p99 ${f.p99.toFixed(1)}, worst ${f.worst.toFixed(0)}; physics ${p.mean.toFixed(2)} ms a frame`)
  const trip = await js(`__testDrive.sim().roundTripMs ?? null`)
  console.log(phone === 'weak' ? 'weak phone' : '', 'physics', trip !== null ? `in the worker (inputs to answer ${trip.toFixed(1)} ms)` : 'on the page', '| graphics level', await js('window.__worldStats?.level'), phone ? `(phone emulation, processor slowed ${phone === 'weak' ? 6 : 4} times)` : '', `${kmh} km/h`)
  if (profileTo) {
    const { profile } = (await send('Profiler.stop')).result
    writeFileSync(profileTo, JSON.stringify(profile))
    // Self time by function and by file (sample counts times the interval each stands for).
    const byId = new Map(profile.nodes.map((n) => [n.id, n]))
    const self = new Map()
    for (let i = 0; i < profile.samples.length; i++) {
      const dt = profile.timeDeltas[i + 1] ?? 0
      self.set(profile.samples[i], (self.get(profile.samples[i]) ?? 0) + dt)
    }
    const fn = new Map(), file = new Map()
    let total = 0
    for (const [id, us] of self) {
      const c = byId.get(id).callFrame
      if (c.functionName === '(idle)') continue
      total += us
      const where = c.url ? c.url.replace(/^.*\//, '').replace(/\?.*$/, '') : `(${c.functionName || 'program'})`
      const key = `${c.functionName || '(anonymous)'}  ${where}:${c.lineNumber + 1}`
      fn.set(key, (fn.get(key) ?? 0) + us)
      file.set(where, (file.get(where) ?? 0) + us)
    }
    // Time with each function anywhere on the stack (each sample counted once per function), for the big callers.
    const parent = new Map()
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
    const keyOf = (c) => `${c.functionName || '(anonymous)'}  ${c.url ? c.url.replace(/^.*\//, '').replace(/\?.*$/, '') : ''}:${c.lineNumber + 1}`
    const incl = new Map()
    for (const [id, us] of self) {
      if (byId.get(id).callFrame.functionName === '(idle)') continue
      const seen = new Set()
      for (let n = id; n !== undefined; n = parent.get(n)) {
        const k = keyOf(byId.get(n).callFrame)
        if (seen.has(k)) continue
        seen.add(k)
        incl.set(k, (incl.get(k) ?? 0) + us)
      }
    }
    const list = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, us]) => `  ${(us / 1000).toFixed(0).padStart(7)} ms ${pct(us / total).padStart(7)}  ${k}`).join('\n')
    console.log(`\nCPU PROFILE (${(total / 1e6).toFixed(1)} s working sampled, idle left out; written to ${profileTo})\nby file:\n${list(file, 15)}\nby function:\n${list(fn, top)}\nwith what they call:\n${list(incl, top)}`)
  }
  if (log.length) console.log('errors on the page:', log.slice(0, 3))
} catch (e) { console.error(e) } finally { close(); await sleep(300); process.exit() }
