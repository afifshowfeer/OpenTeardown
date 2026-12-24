/**
 * A scripted lap of every road (WORLD_REVAMP.md phase 8, step 4): the car is carried along each road's centreline in turn,
 * put down on the ground every frame (physics paused, so nothing but the drawing and the streaming is measured), in the chase
 * camera, and every frame's time is kept: mean, 99th percentile and worst, for the whole lap and for each road.
 *
 *   npx vite build --config apps/explorer/vite.config.ts && npx vite preview --config apps/explorer/vite.config.ts --port 5197
 *   node lap.mjs [--port 5197] [--phone] [--chip weak|fast] [--level full|medium|light|auto] [--speed 30] [--roads a,b]
 *        [--network fast4g] [--switches]
 *
 * --network fast4g slows the network as Chrome's "Fast 4G" (docs/revamp/chrome.mjs). --switches counts, frame by frame,
 * the terrain chunks in view drawn coarser than their band asks for (the fine level not in yet: building can be seen), and
 * the level switches of chunks in view, split into on time (outside the finer level's band) and late (inside it: seen). The
 * bands are the world's own (world.json band_m), so builds that draw past them (the blended land) are judged as before ones.
 * On a build with blended land it also counts the switches made before the chunk had blended all the way (`unblended`):
 * the only ones that can show.
 * --phone emulates a phone (844 x 390 at 3x, touch, the processor slowed 4 times). The 60 a second cap is off unless --capped.
 */
import { openChrome, roadsOf, sleep } from '../revamp/chrome.mjs'

const args = process.argv.slice(2)
const opt = (name, or) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
const port = opt('--port', '5197')
const level = opt('--level', 'auto')
const speed = Number(opt('--speed', 30))
const phone = args.includes('--phone')

const network = opt('--network')
const switches = args.includes('--switches')
const { js, open, close, log } = await openChrome({ phone, chip: opt('--chip', 'weak'), uncapped: !args.includes('--capped'), size: [1536, 730, 1.25], network })
// The level-switch counter, run in the page after every frame (reads the terrain, changes nothing).
const COUNTER = `(() => {
  const h = globalThis.__terrain; if (!h) return 'no __terrain'
  const T = h.terrain, island = h.island, cam = globalThis.__three.camera
  const out = globalThis.__switches = { frames: 0, framesCoarse: 0, chunkFramesCoarse: 0, switches: 0, late: 0, lateOver5: 0, lateOver20: 0, lateWorst: 0, worstLevelsOff: 0, blended: false, unblended: 0, unblendedDriving: 0, since: 0, on: true }
  const last = new Map(), lastK = new Map()
  const bands = T.manifest.terrain.levels.map((l) => l.band_m)
  const visible = (c) => {
    const { batch, node } = c.drawn
    const id = batch >= 2 ? T.instances.get(node) : T.slots[batch].find((s) => s.node === node)?.instance
    return id !== undefined && T.batches[batch].getVisibleAt(id)
  }
  const tick = () => {
    if (!out.on) return
    const p = island.worldToLocal(cam.position.clone()); const x = p.x, y = -p.z
    let coarse = 0
    for (const c of T.chunks) {
      if (!c.drawn) continue
      const [x0, y0, x1, y1] = c.chunk.bounds
      const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1))
      let strict = bands.findIndex((b) => b >= d); if (strict < 0) strict = 5
      const seen = visible(c)
      const was = last.get(c); last.set(c, c.drawn.batch)
      const wasK = lastK.get(c); lastK.set(c, c.k)
      if (!seen) continue
      if (strict < 5 && c.drawn.batch > c.batchOf[strict]) { coarse++; out.worstLevelsOff = Math.max(out.worstLevelsOff, c.drawn.batch - c.batchOf[strict]) }
      if (was !== undefined && was !== c.drawn.batch && c.k !== undefined) {
        // Blended all the way: going coarser, the old chunk had reached the new level; going finer, the new one starts there.
        out.blended = true
        if ((c.drawn.batch > was ? wasK ?? 0 : c.k) < 0.98) {
          out.unblended++
          // Not in the first 2 s on a road (after the jump there, the whole view changes at once).
          if (performance.now() - out.since > 2000) out.unblendedDriving++
        }
      }
      if (was !== undefined && was !== c.drawn.batch) { out.switches++; const inside = bands[Math.min(was, c.drawn.batch)] - d; if (inside >= 0) { out.late++; if (inside > 5) out.lateOver5++; if (inside > 20) out.lateOver20++; out.lateWorst = Math.max(out.lateWorst, inside) } }
    }
    out.frames++; if (coarse) { out.framesCoarse++; out.chunkFramesCoarse += coarse }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick); return 'counting'
})()`
const stat = (t) => {
  const s = [...t].sort((a, b) => a - b)
  return { n: s.length, mean: s.reduce((a, b) => a + b, 0) / Math.max(1, s.length), p99: s[Math.floor(s.length * 0.99)] ?? 0, worst: s.at(-1) ?? 0 }
}
const show = (r) => `${r.mean.toFixed(1).padStart(5)} ms mean (${(1000 / r.mean).toFixed(0)} a second)  p99 ${r.p99.toFixed(1).padStart(5)}  worst ${r.worst.toFixed(0).padStart(4)}  (${r.n} frames)`
try {
  let roads = await roadsOf(port)
  if (opt('--roads')) roads = roads.filter((r) => opt('--roads').split(',').includes(r.name))
  await open(`http://localhost:${port}/?testdrive=yard`)
  if (level !== 'auto') {
    await js(`localStorage['openteardown-graphics'] = JSON.stringify({ state: { graphics: '${level}' }, version: 1 })`)
    await open(`http://localhost:${port}/?testdrive=yard`)
  }
  await js(`__testDrive.getState().pickCamera('chase')`)
  await sleep(2000)
  if (switches) console.log('level-switch counter:', await js(COUNTER))
  const all = []
  /** Frames after the first two seconds on each road (the target in PERF_PHYSICS_REVAMP.md section 3). */
  const settled = []
  // How often the sun's cached shadow map is drawn again (perf revamp phase 7), and over how many metres of road.
  const redrawsAt = async () => Number(await js('window.__worldStats?.shadowRedraws ?? 0'))
  let redraws = 0, metres = 0
  for (const road of roads) {
    const before = await redrawsAt()
    const pts = road.points.map((p) => [p[0], p[1]])
    if (switches) await js('globalThis.__switches.since = performance.now()')
    // Along the road in the page, one step per frame at `speed` m/s of the world's clock; returns the frame times.
    const times = await js(`new Promise((done) => {
      const T = globalThis.__testDrive; T.setState({ paused: true })
      const pts = ${JSON.stringify(pts)}; const s = [0]
      for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
      const L = s.at(-1); let at = 0, i = 0, last = performance.now(); const t = []
      const step = () => {
        const now = performance.now(); const dt = now - last; last = now
        if (at > 0) t.push(dt)
        at += Math.min(0.1, dt / 1000) * ${speed}
        if (at >= L) return done(t)
        while (i < pts.length - 2 && s[i + 1] < at) i++
        const k = (at - s[i]) / (s[i + 1] - s[i]); const a = pts[i], b = pts[i + 1]
        const x = a[0] + k * (b[0] - a[0]), y = a[1] + k * (b[1] - a[1])
        T.sim().reset(x, y, Math.atan2(b[1] - a[1], b[0] - a[0]))
        requestAnimationFrame(step)
      }
      requestAnimationFrame(step) })`)
    // The first frames after a jump to a new road load what is there: kept apart from the driving.
    redraws += (await redrawsAt()) - before
    for (let i = 1; i < pts.length; i++) metres += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    const r = stat(times.slice(30))
    all.push(...times.slice(30))
    let sum = 0
    const after2 = times.filter((t) => (sum += t) > 2000)
    settled.push(...after2)
    console.log(road.name.padEnd(20), show(r), ` first second worst ${Math.max(0, ...times.slice(0, 30)).toFixed(0)} ms, after 2 s worst ${Math.max(0, ...after2).toFixed(0)} ms`)
  }
  console.log('WHOLE LAP'.padEnd(20), show(stat(all)), phone ? '(phone emulation)' : '')
  console.log('AFTER 2 S ON A ROAD'.padEnd(20), show(stat(settled)))
  console.log('graphics level', await js(`window.__worldStats?.level`), network ? `(network ${network})` : '')
  console.log(`SHADOW MAP REDRAWS  ${redraws} over ${(metres / 1000).toFixed(1)} km: one every ${(metres / Math.max(1, redraws)).toFixed(1)} m (${(redraws / (metres / speed)).toFixed(1)} a second at ${speed} m/s)`)
  if (switches) {
    const s = await js(`(() => { const s = globalThis.__switches; s.on = false; return s })()`)
    console.log(`LEVEL SWITCHES  frames ${s.frames}, with a chunk in view drawn coarser than its band ${s.framesCoarse} ` +
      `(${(100 * (1 - s.framesCoarse / Math.max(1, s.frames))).toFixed(2)} % clean; ${s.chunkFramesCoarse} chunk-frames, worst ${s.worstLevelsOff} levels off); ` +
      `switches in view ${s.switches}, late (inside the finer band) ${s.late}: over 5 m inside ${s.lateOver5}, over 20 m ${s.lateOver20}, worst ${s.lateWorst.toFixed(1)} m` +
      (s.blended ? `; not blended all the way (can show) ${s.unblended}, of them after 2 s on a road ${s.unblendedDriving}` : '; no blending (every switch can show)'))
  }
  if (log.length) console.log('errors on the page:', log.slice(0, 3))
} catch (e) { console.error(e) } finally { close(); await sleep(300); process.exit() }
