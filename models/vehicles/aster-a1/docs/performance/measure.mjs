/**
 * What a frame costs on each of a laptop's two graphics chips, with the 60 a second cap off (PERFORMANCE.md, section 2).
 *
 *   npx vite build --config apps/explorer/vite.config.ts && npx vite preview --config apps/explorer/vite.config.ts --port 5197
 *   node measure.mjs [--chip weak|fast] [--level full|medium|light|auto] [--views yard,town] [--parts] [--port 5197] [--phone]
 *                    [--seconds 3] [--size 1536,730,1.25] [--dpr 1] [--glide 14] [--capped] [--night] [--camera bonnet]
 *                    [--network fast4g]   (Chrome's "Fast 4G", docs/revamp/chrome.mjs)
 *
 * --against 5198 measures another build served there in turn with this one, twice over (WORLD_REVAMP.md, section 3, says how to serve one).
 * --parts leaves out one part of the scene at a time and says what each one costs. --dpr holds the sharpness still (it
 * otherwise follows the frame time). --glide slides the car along its view at that many m/s, so what streams in is counted too;
 * --capped keeps the 60 a second cap, to see how evenly the frames come. `gpu` is the graphics chip's own time, from its timers.
 * CHROME=<path to msedge.exe> measures Edge. One Chrome for all the views; nothing else should be using the graphics chip.
 */
import { addressOf, openChrome, roadsOf, sleep } from '../revamp/chrome.mjs'

const args = process.argv.slice(2)
const opt = (name, or) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
const port = opt('--port', '5197')
const other = opt('--against', null)
const chip = opt('--chip', 'weak')
const level = opt('--level', 'auto')
const seconds = Number(opt('--seconds', 3))
const views = opt('--views', 'yard,town,forest,rocks,straight,hill_climb@640').split(',')
const size = opt('--size', '1536,730,1.25').split(',').map(Number)
const dpr = opt('--dpr', null)

/** The graphics chip's own time for each whole frame (EXT_disjoint_timer_query_webgl2), in window.__gpu. */
const TIMER = `(() => { const { gl } = __three; const c = gl.getContext(); const e = c.getExtension('EXT_disjoint_timer_query_webgl2'); window.__gpu = []
  if (!e || window.__timed === gl) return !!e; window.__timed = gl; const waiting = []; const render = gl.render
  // Only what is drawn between the start and the end of the render call: the idle time between frames is not in it.
  gl.render = function (...a) { if (waiting.length > 7) return render.apply(this, a)
    const q = c.createQuery(); c.beginQuery(e.TIME_ELAPSED_EXT, q); render.apply(this, a); c.endQuery(e.TIME_ELAPSED_EXT); waiting.push(q) }
  const f = () => { while (waiting.length && c.getQueryParameter(waiting[0], c.QUERY_RESULT_AVAILABLE)) { const q = waiting.shift(); __gpu.push(c.getQueryParameter(q, c.QUERY_RESULT) / 1e6); c.deleteQuery(q) }
    requestAnimationFrame(f) }
  f(); return true })()`
/** Slides the paused car forward, on the ground, until the page closes. */
const GLIDE = (speed) => `(() => { const T = globalThis.__testDrive; T.setState({ paused: true }); const f = T.sim().frame; let last = performance.now()
  const go = () => { const now = performance.now(); const d = Math.min(0.1, (now - last) / 1000) * ${speed}; last = now
    const h = T.getState().car.heading; f.position[0] += Math.sin(h) * d; f.position[1] += Math.cos(h) * d
    f.position[2] = T.ground().height(f.position[0], f.position[1]) + 0.3; requestAnimationFrame(go) }
  go() })()`

/** Frames counted by the world's own clock: mean, 95th percentile and worst, ms. */
const FRAMES = (ms) => `new Promise((done) => { const t = []; let last = performance.now(); const end = last + ${ms}; if (window.__gpu) __gpu.length = 0
  const f = () => { const n = performance.now(); t.push(n - last); last = n
    if (n < end) return requestAnimationFrame(f)
    t.sort((a, b) => a - b); const w = window.__worldStats
    const g = (window.__gpu ?? []).sort((a, b) => a - b)
    done({ gpu: g[g.length >> 1] ?? 0, gpu95: g[Math.floor(g.length * 0.95)] ?? 0, over20: t.filter((x) => x > 20).length / t.length, mean: t.reduce((a, b) => a + b, 0) / t.length, p95: t[Math.floor(t.length * 0.95)], worst: t.at(-1), busy: w.busyMs, calls: w.calls,
      tris: w.triangles, dpr: w.dpr, level: w.level, pixels: w.pixels }) }
  requestAnimationFrame(f) })`
const show = (r) => `${r.mean.toFixed(1).padStart(6)} ms (${(1000 / r.mean).toFixed(0)} a second)  p95 ${r.p95.toFixed(1)}  worst ${r.worst.toFixed(0)}  gpu ${r.gpu.toFixed(1)} (p95 ${r.gpu95.toFixed(1)})  processor ${r.busy}  ${r.calls} draws  ${(r.tris / 1e6).toFixed(2)} M  ${r.pixels.join('x')} ${r.level}`

/** Each part and what takes it out of the picture. The world shows some again on every frame, so they go to a layer no camera sees. */
const hide = (test) => `S.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && (${test})) o.layers.set(9) })`
const inside = (name) => hide(`(() => { let p = o; while (p && p.name !== '${name}') p = p.parent; return !!p })()`)
const PARTS = {
  grass: inside('Grass'), trees: inside('Scatter'), land: inside('Terrain'), sights: inside('Sights'), stones: inside('Stones'), sky: hide(`o.name === 'Sky'`),
  shadows: `gl.shadowMap.autoUpdate = false`,
  ...(args.includes('--trees') ? {
    'far pictures': hide(`/^Scatter:impostor/.test(o.name)`), 'middle trees': hide(`/_mid:/.test(o.name) && !/shadow/.test(o.name)`),
    'near trees': hide(`/^Scatter_(fir|broadleaf|fir_young|broadleaf_b):/.test(o.name)`),
    'near plants': hide(`/^Scatter_(fern|gorse|bush|hedge|flowers):/.test(o.name)`),
    'rocks, trunks': hide(`/^Scatter_(rock|outcrop|stump|fallen|drift|wall|beach)/.test(o.name)`),
  } : {}),
}

const { send, js, open, close, log } = await openChrome({ phone: args.includes('--phone'), chip, uncapped: !args.includes('--capped'), size, network: opt('--network', undefined) })
try {
  if (args.includes('--phone')) await send('Emulation.setCPUThrottlingRate', { rate: Number(opt('--slow', 4)) })
  const network = await roadsOf(port)
  const set = new Set()
  const settle = async (at) => {
    // Each server keeps its own settings.
    if (level === 'auto' || set.has(at)) return
    set.add(at)
    await open(`http://localhost:${at}/?testdrive=yard`)
    await js(`localStorage['openteardown-graphics'] = JSON.stringify({ state: { graphics: '${level}' }, version: 1 })`)
  }
  for (const view of views) for (const port of other ? [other, opt('--port', '5197'), opt('--port', '5197'), other] : [opt('--port', '5197')]) {
    await settle(port)
    await open(`http://localhost:${port}/?testdrive=${addressOf(network, view)}`, view)
    if (!set.has('named')) {
      set.add('named')
      console.log(await js(`(() => { const g = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' }); return g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL) })()`))
    }
    await sleep(2500)
    if (dpr) { await js(`__three.gl.setPixelRatio(${dpr}); __three.gl.setPixelRatio = () => {}`); await sleep(500) }
    if (args.includes('--night')) await js(`__testDrive.setState({ night: true })`)
    if (opt('--camera')) await js(`__testDrive.getState().pickCamera('${opt('--camera')}')`)
    await js(TIMER)
    if (opt('--glide')) await js(GLIDE(Number(opt('--glide'))))
    await sleep(800)
    const whole = await js(FRAMES(seconds * 1000))
    console.log((other ? `${view} ${port}` : view).padEnd(22), show(whole))
    if (!args.includes('--parts')) continue
    for (const [part, off] of Object.entries(PARTS)) {
      await js(`(() => { const { gl, scene: S } = __three; window.__back = []; S.traverse((o) => __back.push([o, o.layers.mask])); ${off} })()`)
      await sleep(250)
      const without = await js(FRAMES(1200))
      await js(`(() => { __three.gl.shadowMap.autoUpdate = true; __back.forEach(([o, v]) => { o.layers.mask = v }) })()`)
      await sleep(250)
      console.log('   without', part.padEnd(10), `gpu ${without.gpu.toFixed(1).padStart(5)} ms, ${(whole.gpu - without.gpu).toFixed(1).padStart(5)} saved   processor ${(whole.busy - without.busy).toFixed(1).padStart(5)} saved`)
    }
  }
  if (log.length) console.log('errors on the page:', log.slice(0, 3))
} catch (e) { console.error(e) } finally { close(); await sleep(300); process.exit() }
