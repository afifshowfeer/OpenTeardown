/**
 * Two versions of the island measured in turn, on the emulated phone: frame time, the main thread's busy time, and
 * (--profile) where the main thread's time goes, function by function.
 *
 *   node compare.mjs <old port> <new port> [--views yard,hill_climb@640] [--rounds 4] [--seconds 6] [--profile] [--full]
 *     [--glide 14]   (the car slides along its view at that many m/s, so the streaming and the plants' lists are measured too)
 *
 * Serve the old one from a checkout of its own (WORLD_REVAMP.md, section 3). The figures only mean something against each
 * other, on a PC with nothing else running.
 */
import { addressOf, openChrome, roadsOf, sleep } from './chrome.mjs'

const args = process.argv.slice(2)
const opt = (name, or) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
const ports = args.filter((a) => /^\d{4,5}$/.test(a)).slice(0, 2)
const views = opt('--views', 'yard,hill_climb@640').split(',')
const rounds = Number(opt('--rounds', 4))
const seconds = Number(opt('--seconds', 6))
const glide = Number(opt('--glide', 0))
const phone = !args.includes('--full')

/** Frame times over `ms` from the page's own animation frames, and the busy time World.tsx measures. */
const FRAMES = (ms) => `new Promise((done) => { const t = []; let last = performance.now(); const end = last + ${ms}
  const f = (now) => { const n = performance.now(); t.push(n - last); last = n; n < end ? requestAnimationFrame(f)
    : done(JSON.stringify({ mean: t.reduce((a, b) => a + b, 0) / t.length, p95: t.sort((a, b) => a - b)[Math.floor(t.length * 0.95)],
      busy: window.__worldStats.busyMs, update: window.__worldStats.updateMs, calls: window.__worldStats.calls, tris: window.__worldStats.triangles })) }
  requestAnimationFrame(f) })`

/** Slides the paused car forward at `glide` m/s, on the ground, until the page closes. */
const GLIDE = `(() => { const T = globalThis.__testDrive; T.setState({ paused: true }); const f = T.sim().frame; let last = performance.now()
  const go = () => { const now = performance.now(); const d = Math.min(0.1, (now - last) / 1000) * ${glide}; last = now
    const h = T.getState().car.heading; f.position[0] += Math.sin(h) * d; f.position[1] += Math.cos(h) * d
    f.position[2] = T.ground().height(f.position[0], f.position[1]) + 0.3; requestAnimationFrame(go) }
  go() })()`

const all = {}
const selfTimes = {}
for (let round = 0; round < rounds; round++) {
  for (const view of views) {
    for (const port of round % 2 ? [...ports].reverse() : ports) {
      const { send, js, open, close } = await openChrome({ phone })
      await open(`http://localhost:${port}/?testdrive=${addressOf(await roadsOf(port), view)}`, view)
      await sleep(6000)
      if (glide) await js(GLIDE)
      const key = `${view} ${port}`
      const r = JSON.parse(await js(FRAMES(seconds * 1000)))
      ;(all[key] ??= []).push(r)
      console.log(key, JSON.stringify(r))
      if (args.includes('--profile')) {
        await send('Profiler.enable')
        await send('Profiler.setSamplingInterval', { interval: 250 })
        await send('Profiler.start')
        const frames = JSON.parse(await js(FRAMES(seconds * 1000)))
        const { profile } = (await send('Profiler.stop')).result
        const count = (seconds * 1000) / frames.mean
        const us = new Map()
        profile.samples.forEach((s, i) => us.set(s, (us.get(s) ?? 0) + profile.timeDeltas[i]))
        const into = (selfTimes[key] ??= {})
        for (const n of profile.nodes) {
          const { functionName, url, lineNumber } = n.callFrame
          const file = url.split('/').pop().split('?')[0]
          const name = `${functionName || '(anonymous)'} ${file}:${lineNumber + 1}`
          into[name] = (into[name] ?? 0) + (us.get(n.id) ?? 0) / 1000 / count / rounds
        }
      }
      await close()
    }
  }
}
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor((a.length - 1) / 2)]
console.log('\nmedian of', rounds)
for (const [key, list] of Object.entries(all)) {
  console.log(key.padEnd(28), ['mean', 'p95', 'busy', 'update'].map((k) => `${k} ${median(list.map((r) => r[k])).toFixed(1)}`).join('  '))
}
if (args.includes('--profile')) {
  for (const view of views) {
    const [a, b] = ports.map((p) => selfTimes[`${view} ${p}`] ?? {})
    const strip = (n) => n.replace(/:\d+$/, '')
    const sum = (o) => Object.entries(o).reduce((m, [k, v]) => { const n = strip(k); m[n] = (m[n] ?? 0) + v; return m }, {})
    const [x, y] = [sum(a), sum(b)]
    console.log(`\n${view}: ms a frame in each function itself, old, new, difference`)
    for (const n of [...new Set([...Object.keys(x), ...Object.keys(y)])]
      .sort((p, q) => Math.abs((y[q] ?? 0) - (x[q] ?? 0)) - Math.abs((y[p] ?? 0) - (x[p] ?? 0))).slice(0, 25)) {
      console.log(`${(x[n] ?? 0).toFixed(2).padStart(7)} ${(y[n] ?? 0).toFixed(2).padStart(7)} ${((y[n] ?? 0) - (x[n] ?? 0)).toFixed(2).padStart(7)}  ${n}`)
    }
  }
}
process.exit(0)
