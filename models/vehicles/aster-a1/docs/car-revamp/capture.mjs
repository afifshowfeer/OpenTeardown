/**
 * The car in the app itself, the same pictures every time (CAR_REVAMP.md, section 11): the explorer's home view from
 * six places, the Lights view's dashboard (phase 9), and the test drive from its outside cameras and the driver's seat, by day and by night, with what the
 * car costs to draw there. It drives an
 * installed Chrome (docs/revamp/chrome.mjs).
 *
 *   npx vite --config apps/explorer/vite.config.ts --port 5197 --strictPort      (in another terminal)
 *   node models/vehicles/aster-a1/docs/car-revamp/capture.mjs <out folder> [--phone] [--port 5197] [--only home-front34,drive-yard]
 *
 * Writes <view>.jpg and stats.json (`car`: draw calls and triangles with the car less those without it, shadow
 * pass included).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openChrome, sleep } from '../revamp/chrome.mjs'

const args = process.argv.slice(2)
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
if (!args[0] || args[0].startsWith('--')) throw new Error('usage: capture.mjs <out folder> [--phone] [--port n] [--only a,b]')
const out = resolve(args[0])
const phone = args.includes('--phone')
const only = value('--only')?.split(',')
const site = `http://localhost:${value('--port') ?? '5197'}`
mkdirSync(out, { recursive: true })

/** Camera and aim, glTF axes (the car faces +Z, its left is +X). */
const HOME = {
  front34: [[4.6, 1.5, 5.0], [0.1, 0.68, 0.1]], rear34: [[4.2, 1.6, -5.2], [0, 0.68, -0.1]], side: [[7.4, 0.95, 0], [0, 0.72, 0]],
  front: [[0, 0.95, 6.8], [0, 0.72, 0]], face: [[1.2, 0.95, 3.6], [0.2, 0.58, 1.9]], wheel: [[2.4, 0.55, 2.0], [0.8, 0.36, 1.27]],
  top: [[0.8, 3.6, 3.2], [0, 0.9, 0.3]], lamp: [[1.5, 1.3, 2.7], [0.72, 0.74, 1.75]], cabin: [[1.9, 1.5, 0.9], [0, 0.85, 0]], default: null,
}
/** Other states of the explorer: the button to press first (a view tool by `data-tool`, a working view by `data-view`). */
const MODES = {
  exploded: '[data-tool="explode"]', drawing: '[data-tool="drawing"]', drive: '[data-view="drive"]', brake: '[data-view="brake"]',
  steer: '[data-view="steer"]', suspension: '[data-view="suspension"]', wipers: '[data-view="wipers"]', lights: '[data-view="lights"]',
  climate: '[data-view="climate"]', cooling: '[data-view="cooling"]',
}
const DRIVE = {
  yard: 'yard', front: 'yard&cam=200,8,4', side: 'yard&cam=90,6,5', town: 'town', forest: 'forest', straight: 'straight',
}
/** By night (section 8.5): where, and what to do there first. Auto turns the dipped beams on by itself. */
const NIGHT = {
  chase: ['yard', ''], front: ['yard&cam=200,8,4', ''], dipped: ['straight', `S().pickCamera('bonnet')`],
  main: ['straight', `S().pickCamera('bonnet'); S().setMainBeam(true)`], forest: ['forest', `S().pickCamera('bonnet')`],
  town: ['town', ''], hazards: ['yard', `S().toggleHazards()`],
  // The rear lamps (phase 8): tail lamps with the brake lamps' glow, then braking, near and as far as the orbit goes; and by day.
  tail: ['yard&cam=0,7,6', ''], brake: ['yard&cam=0,7,6', `S().hold('brake', true)`],
  'tail-far': ['yard&cam=0,3,30', ''], 'brake-far': ['yard&cam=0,3,30', `S().hold('brake', true)`],
  'day-brake': ['yard&cam=0,7,6&day', `S().hold('brake', true)`],
  'tail-close': ['yard&cam=0,4,4.8', ''], 'brake-close': ['yard&cam=0,4,4.8', `S().hold('brake', true)`],
  // The driver's-seat camera (phase 9), by night with the left indicator on, and by day.
  driver: ['straight', `S().pickCamera('driver'); S().indicate('left')`], 'day-driver': ['straight&day', `S().pickCamera('driver')`],
}
/**
 * From phase 9: the Lights view's Dashboard look, showing the indicator stalk, the hazard button and the warning lights. Each
 * is the keys to press (LightControls.tsx), pressed again afterwards to undo them.
 */
const DASH = { idle: [], left: [['Comma', ',', 188]], hazards: [['KeyK', 'k', 75]], main: [['KeyF', 'f', 70], ['KeyO', 'o', 79], ['KeyC', 'c', 67]] }
const wanted = (name) => !only || only.includes(name)

const { send, js, open, close, log } = await openChrome({ phone })
const stats = {}
const shoot = async (name) => {
  // The 3D view alone, without the panels round it.
  const clip = JSON.parse(await js(`(() => { const b = document.querySelector('canvas').getBoundingClientRect(); return JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, scale: 1 }) })()`))
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88, clip })
  writeFileSync(join(out, `${phone ? 'phone-' : ''}${name}.jpg`), Buffer.from(shot.result.data, 'base64'))
  console.log(name, JSON.stringify(stats[name] ?? ''))
  if (log.length) console.error(`${name}: errors on the page:\n${log.splice(0).join('\n').slice(0, 3000)}`)
}
const bare = () => js(`(() => { const s = document.createElement('style'); s.textContent = 'body *:not(:has(canvas)):not(canvas){visibility:hidden!important}'; document.head.append(s) })()`)

if (Object.keys(HOME).some((n) => wanted(`home-${n}`)) || Object.keys(MODES).some((n) => wanted(`mode-${n}`)) ||
  Object.keys(DASH).some((n) => wanted(`dash-${n}`))) {
  await send('Page.navigate', { url: `${site}/${value('--query') ?? ''}` })
  // The canvas's own state, from the page's copy of react-three-fiber.
  for (let i = 0; i < 60; i++) {
    await sleep(700)
    const ready = await js(`(async () => {
      const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => /react-three_fiber\\.js/.test(n))
      const canvas = document.querySelector('canvas')
      if (!url || !canvas) return false
      const { _roots } = await import(url)
      const root = _roots.get(canvas)
      if (!root) return false
      const s = window.__home = root.store.getState()
      return !!s.scene.getObjectByName('Panel_Roof') && !!s.controls
    })()`).catch(() => false)
    if (ready) break
  }
  await bare()
  await sleep(2500)
  for (const [name, view] of Object.entries(HOME)) {
    if (!wanted(`home-${name}`)) continue
    if (view) await js(`(() => { const { camera, controls } = window.__home; camera.position.set(${view[0]}); controls.target.set(${view[1]}); controls.update() })()`)
    else await js(`(() => { const { camera, controls } = window.__home; camera.position.set(5.2,2.4,5.2); controls.target.set(0,0.6,0); controls.update() })()`)
    await sleep(700)
    stats[`home-${name}`] = await js(`(() => { const r = window.__home.gl.info.render; return { calls: r.calls, triangles: r.triangles } })()`)
    await shoot(`home-${name}`)
  }
  const press = (selector) => js(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); b?.click(); return !!b })()`)
  for (const [name, selector] of Object.entries(MODES)) {
    if (!wanted(`mode-${name}`)) continue
    if (!(await press(selector))) console.error(`no button ${selector}`)
    await sleep(2600)
    await shoot(`mode-${name}`)
    if (name === 'exploded' || name === 'drawing') await press(selector)
    else await press('[data-view-exit]')
    await sleep(1200)
  }
  if (Object.keys(DASH).some((n) => wanted(`dash-${n}`))) {
    const key = async ([code, key, vk]) => {
      for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, code, key, windowsVirtualKeyCode: vk })
    }
    await press('[data-view="lights"]')
    await sleep(2600)
    // The looks are in the view's Settings drawer.
    const settings = `[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Settings'))?.click()`
    await js(settings)
    await sleep(300)
    await js(`(() => { [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Dashboard')?.click() })()`)
    await js(settings)
    await sleep(2200)
    for (const [name, keys] of Object.entries(DASH)) {
      if (!wanted(`dash-${name}`)) continue
      for (const k of keys) await key(k)
      // Indicators start lit: catch the first flash.
      await sleep(name === 'idle' ? 600 : 150)
      await shoot(`dash-${name}`)
      for (const k of [...keys].reverse()) await key(k)
      await sleep(900)
    }
  }
}

const COUNTS = `(() => {
  const { gl, scene, camera } = window.__three
  const draw = () => { gl.render(scene, camera); const r = gl.info.render; return { calls: r.calls, triangles: r.triangles } }
  const all = draw()
  const island = scene.getObjectByName('Island')
  const car = scene.children.filter((o) => o !== island && !o.isLight && o.name !== 'Sky')
  const was = car.map((o) => o.visible)
  car.forEach((o) => { o.visible = false })
  const rest = draw()
  car.forEach((o, i) => { o.visible = was[i] })
  const w = window.__worldStats
  return { all, car: { calls: all.calls - rest.calls, triangles: all.triangles - rest.triangles }, frameMs: w.frameMs, busyMs: w.busyMs, dpr: w.dpr, level: w.level }
})()`
for (const [name, query] of Object.entries(DRIVE)) {
  if (!wanted(`drive-${name}`)) continue
  await open(`${site}/?testdrive=${query}`, name)
  await bare()
  await sleep(4000)
  stats[`drive-${name}`] = await js(COUNTS)
  await shoot(`drive-${name}`)
}
for (const [name, [query, first]] of Object.entries(NIGHT)) {
  if (!wanted(`night-${name}`)) continue
  await open(`${site}/?testdrive=${query}${query.includes('&day') ? '' : '&night'}`, name)
  await bare()
  await sleep(1500)
  await js(`(() => { const S = () => window.__testDrive.getState(); S().ignition() })()`)
  // Main beam and the rest want the engine running.
  await sleep(2500)
  await js(`(() => { const S = () => window.__testDrive.getState(); ${first} })()`)
  await sleep(2500)
  stats[`night-${name}`] = await js(COUNTS)
  await shoot(`night-${name}`)
}
writeFileSync(join(out, phone ? 'stats-phone.json' : 'stats.json'), JSON.stringify(stats, null, 1))
await close()
process.exit(0)
