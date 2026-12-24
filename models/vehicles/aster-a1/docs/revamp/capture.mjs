/**
 * Takes the same pictures and draw counts of the test drive's island every time, to compare before and after
 * (WORLD_REVAMP.md, section 3). No packages needed: it drives an installed Chrome through its debugging port.
 *
 *   npx vite --config apps/explorer/vite.config.ts --port 5199 --strictPort      (in another terminal)
 *   node models/vehicles/aster-a1/docs/revamp/capture.mjs <out folder> [--phone] [--only rocks,forest] [--query real]
 *     [--lap]          (instead of the usual views: every road, a picture each 150 m)
 *     [--views arch=ridge_descent@760,bow=straight_link_W@40]   (these instead: a name and an address, or road@metres)
 *     [--port 5198]      (another dev server, e.g. one started with WORLD_EXPORT=<trial export folder>)
 *     [--still]          (the page's clock held: 300 frames of exactly 1/60 s, then the picture; for pictures that must
 *                         match another build's to the pixel. The draw counts' frame time means nothing then.)
 *     [--frames 600]     (with --still: so many frames instead of 300; a car settling on its springs moves by microns)
 *     [--camera bonnet]  (this driving camera instead of the chase camera; the pictures' names get it: bonnet-forest.png)
 *     [--pip driver]     (this camera in the corner window too)
 *
 * Writes <view>.jpg (.png with --still) and stats.json. `--phone` is an 844 x 390 touch screen at 3x with the processor slowed 4 times:
 * it shows main-thread cost (physics, draw calls), NOT a phone's graphics chip. Only a real phone shows that.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { addressOf, openChrome, roadsOf, sleep } from './chrome.mjs'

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
  // The large sights, each from where it is seen best (phase 4b).
  ['sight-stones', 'hill_climb@530'], ['sight-keep', 'ridge_descent@495'], ['sight-lighthouse', 'ridge_descent@100'], ['sight-arch', 'ridge_descent@765'],
  ['sight-waterfall', 'west_link@30'], ['sight-bow', 'straight_link_W@95'], ['sight-pond', 'long_straight@318'], ['sight-whale', 'long_straight@480'],
  ['sight-stern', 'long_straight@675'], ['sight-mill', 'long_straight@985'], ['sight-chapel', 'forest_trail@515'], ['sight-arches', 'slalom@84'],
].filter(([n]) => !only || only.some((o) => n === o || (o.endsWith('-') && n.startsWith(o))))
if (args.includes('--views')) VIEWS.splice(0, VIEWS.length, ...args[args.indexOf('--views') + 1].split(/,(?=[\w-]+=[a-z_A-Z]+[@&])/).map((v) => [v.slice(0, v.indexOf('=')), v.slice(v.indexOf('=') + 1)]))

if (args.includes('--lap')) {
  // Every road, a picture each 150 m.
  VIEWS.length = 0
  for (const r of await roads()) for (let s = 30; s < r.length; s += 150) VIEWS.push([`${r.name}-${s}`, `${r.name}@${s}`])
  if (only) VIEWS.splice(0, VIEWS.length, ...VIEWS.filter(([n]) => only.some((o) => n.startsWith(o))))
}
async function roads() {
  return (network ??= await roadsOf(site))
}

const still = args.includes('--still')
const { send, js, open, close, log } = await openChrome({ phone, still })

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
    all: draw(), noTerrain: without(named('Terrain')), noScatter: without(named('Scatter')), noSights: without(named('Sights')),
    noCar: without(scene.children.filter((o) => o !== island && !o.isLight && o.name !== 'Sky')),
    memory: gl.info.memory, frameMs: window.__worldStats.frameMs, dpr: window.__worldStats.dpr, level: window.__worldStats.level,
  })
})()`

const stats = {}
for (const [name, query] of VIEWS) {
  await open(`http://localhost:${site}/?testdrive=${addressOf(await roads(), query)}${extra}`, name)
  // The picture without the controls.
  await js(`(() => { const s = document.createElement('style'); s.textContent = 'body *:not(:has(canvas)):not(canvas){visibility:hidden!important}'; document.head.append(s) })()`)
  const camera = args.includes('--camera') ? args[args.indexOf('--camera') + 1] : null
  const pip = args.includes('--pip') ? args[args.indexOf('--pip') + 1] : null
  if (camera) await js(`__testDrive.getState().pickCamera('${camera}')`)
  if (pip) await js(`__testDrive.getState().setPip('${pip}')`)
  if (still) {
    await js(`__still.run = ${args.includes('--frames') ? Number(args[args.indexOf('--frames') + 1]) : 300}`)
    for (let i = 0; i < 200 && (await js(`__still.run`)) > 0; i++) await sleep(100)
    await sleep(1500)
  } else await sleep(5000)
  // Still pictures are PNG, so two builds can be compared to the pixel (diff.mjs); the others JPEG.
  const shot = await send('Page.captureScreenshot', still ? { format: 'png' } : { format: 'jpeg', quality: 88 })
  const prefix = `${phone ? 'phone-' : ''}${camera ? `${camera}-` : ''}${pip ? `pip-${pip}-` : ''}`
  writeFileSync(join(out, `${prefix}${name}.${still ? 'png' : 'jpg'}`), Buffer.from(shot.result.data, 'base64'))
  stats[name] = JSON.parse(await js(COUNTS))
  console.log(name, JSON.stringify(stats[name]))
  // A shader that does not compile leaves its meshes out of the picture without stopping anything.
  if (log.length) console.error(`${name}: errors on the page:\n${log.splice(0).join('\n').slice(0, 3000)}`)
}
writeFileSync(join(out, phone ? 'stats-phone.json' : 'stats.json'), JSON.stringify(stats, null, 1))
await close()
process.exit(0)
