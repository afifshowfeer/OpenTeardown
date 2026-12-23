/**
 * The driver's seat while driving on loose ground (after phase 10): the head turned ahead, left, right and over the
 * shoulder, with the dust the wheels throw up kept outside the cabin. Needs the dev server (see capture.mjs).
 *
 *   node models/vehicles/aster-a1/docs/car-revamp/look-around.mjs <out folder> [--spot forest] [--port 5197]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openChrome, sleep } from '../revamp/chrome.mjs'

const args = process.argv.slice(2)
const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
const out = resolve(args[0])
const spot = value('--spot') ?? 'forest'
const site = `http://localhost:${value('--port') ?? '5197'}`
mkdirSync(out, { recursive: true })
const { send, js, open, close, log } = await openChrome({})
const S = (code) => js(`(() => { const S = () => window.__testDrive.getState(); ${code} })()`)
await open(`${site}/?testdrive=${spot}&day`, spot)
await js(`(() => { const s = document.createElement('style'); s.textContent = 'body *:not(:has(canvas)):not(canvas){visibility:hidden!important}'; document.head.append(s) })()`)
await sleep(1500)
await S(`S().ignition()`)
await sleep(2500)
await S(`S().pickCamera('driver'); S().setPointer('clutch', 1)`)
await sleep(400)
await S(`S().selectGear(1)`)
await sleep(400)
// The clutch comes up through the keys' ramp while the throttle is held, as a foot easing off.
await S(`S().setPointer('throttle', 0.7); S().letGoClutch()`)
await sleep(3500)
// Each look: yaw (to the car's left) and pitch (up), radians.
const LOOKS = { ahead: [0, 0], left: [1.3, -0.15], right: [-1.3, -0.15], back: [2.4, -0.1], down: [0.4, -0.7] }
for (const [name, [yaw, pitch]] of Object.entries(LOOKS)) {
  await S(`S().setCamera({ yaw: ${yaw}, pitch: ${pitch} })`)
  await sleep(900)
  const speed = await S(`const c = S().car; return [c.x.toFixed(1), c.y.toFixed(1), Math.round(window.__testDrive.sim().frame.speedKmh) + " km/h"].join(" ")`)
  const clip = JSON.parse(await js(`(() => { const b = document.querySelector('canvas').getBoundingClientRect(); return JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height, scale: 1 }) })()`))
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88, clip })
  writeFileSync(join(out, `look-${name}.jpg`), Buffer.from(shot.result.data, 'base64'))
  console.log(name, speed, JSON.stringify(await S(`return JSON.stringify(S().camera)`)))
  if (log.length) console.error(log.splice(0).join('\n').slice(0, 2000))
}
await close()
process.exit(0)
