/**
 * Every draw call of one frame, by pass (the sun's shadow map, the picture, the corner window) and by what is drawn: what
 * phase 7 of the perf revamp (PERF_PHYSICS_REVAMP.md) counts before and after. Counts, not timings: safe beside other work.
 *
 *   node draws.mjs [--port 5197] [--phone] [--level full|medium|light|auto] [--views forest,town] [--frames 3] [--all]
 *
 * --all lists every object; otherwise objects are grouped by the first part of their name (`Scatter_fir:…` as `Scatter_fir`).
 */
import { addressOf, openChrome, roadsOf, sleep } from '../revamp/chrome.mjs'

const args = process.argv.slice(2)
const opt = (name, or) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
const port = opt('--port', '5197')
const level = opt('--level', 'auto')
const views = opt('--views', 'forest,town,straight').split(',')
const frames = Number(opt('--frames', 3))
const all = args.includes('--all')

/** Wraps renderBufferDirect for `n` frames; the pass is told by the render target bound (a shadow map's is the light's). */
const COUNT = (n) => `new Promise((done) => {
  const { gl } = __three
  const out = []
  let frame = null
  const direct = gl.renderBufferDirect
  gl.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    const target = gl.getRenderTarget()
    const pass = target && target.depthTexture && target.depthTexture.name.endsWith('.shadowMap') ? 'shadow' : target ? 'target' : 'screen'
    const name = object.name || object.type
    const count = object.isInstancedMesh ? object.count : object.isBatchedMesh ? (object._multiDrawCount ?? 0) : 1
    frame?.push([pass, ${all ? 'name' : "name.split(':')[0]"}, material.name || material.type, count, camera.isOrthographicCamera ? 'ortho' : 'persp'])
    return direct.apply(this, arguments)
  }
  let left = ${n}
  const tick = () => {
    if (frame) out.push(frame)
    if (left-- <= 0) { gl.renderBufferDirect = direct; return done(out) }
    frame = []
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
})`

const { js, open, close, log } = await openChrome({ phone: args.includes('--phone'), chip: opt('--chip', 'fast'), size: [1536, 730, 1.25] })
try {
  const network = await roadsOf(port)
  if (level !== 'auto') {
    await open(`http://localhost:${port}/?testdrive=yard`)
    await js(`localStorage['openteardown-graphics'] = JSON.stringify({ state: { graphics: '${level}' }, version: 1 })`)
  }
  for (const view of views) {
    await open(`http://localhost:${port}/?testdrive=${addressOf(network, view)}`, view)
    await sleep(2500)
    const got = await js(COUNT(frames))
    // The last frame, grouped.
    const last = got.at(-1)
    const byPass = new Map()
    for (const [pass, name, material, count] of last) {
      const p = byPass.get(pass) ?? new Map()
      const key = `${name}  [${material}]`
      const was = p.get(key) ?? { draws: 0, instances: 0 }
      p.set(key, { draws: was.draws + 1, instances: was.instances + count })
      byPass.set(pass, p)
    }
    const stats = await js('JSON.stringify({ calls: __worldStats.calls, level: __worldStats.level, drawables: __worldStats.drawables })')
    console.log(`\n== ${view}: ${last.length} draws in the last frame (${got.map((f) => f.length).join(', ')} over ${frames})  ${stats}`)
    for (const [pass, p] of byPass) {
      const rows = [...p].sort((a, b) => b[1].draws - a[1].draws)
      console.log(`  ${pass}: ${rows.reduce((n, r) => n + r[1].draws, 0)} draws`)
      for (const [key, { draws, instances }] of rows) console.log(`    ${String(draws).padStart(3)}  ${key}${instances !== draws ? `  (${instances} instances)` : ''}`)
    }
  }
  if (log.length) console.log('errors on the page:', log.slice(0, 3))
} catch (e) { console.error(e) } finally { close(); await sleep(300); process.exit() }
