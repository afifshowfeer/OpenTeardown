/**
 * The land scan's largest pits from the chase camera (PERF_PHYSICS_REVAMP.md phase 0, step 4b): the car set on each pit's
 * rim facing its middle, physics paused (set inside one, it tumbles, is righted on ground too steep to stand on and is
 * sent to the nearest road), the chase camera behind it looking in.
 *
 *   node models/vehicles/aster-a1/docs/physics/pitPictures.mjs <land scan folder> [--port 5197] [--count 10] [--back 6]
 *
 * Writes <folder>/pits/pitN.jpg and pits.md (where, how big, how deep).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openChrome, sleep } from '../revamp/chrome.mjs'

const args = process.argv.slice(2)
const opt = (name, or) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
const dir = resolve(args[0])
const port = opt('--port', '5197')
const count = Number(opt('--count', 10))
const back = Number(opt('--back', 6))
const pits = JSON.parse(readFileSync(join(dir, 'hollows.json'), 'utf8')).filter((h) => h.surface !== 'water')
  .sort((a, b) => b.cells - a.cells).slice(0, count)
const out = join(dir, 'pits')
mkdirSync(out, { recursive: true })

const { send, js, open, close } = await openChrome({ size: [1280, 720, 1] })
const md = ['# The largest pits, from the chase camera', '', 'Car on the rim facing the middle, physics paused. From `hollows.json`.', '',
  '| picture | where | area | depth | steepest side | surface |', '|---|---|---|---|---|---|']
try {
  await open(`http://localhost:${port}/?testdrive=yard`)
  await js(`(() => { const s = document.createElement('style'); s.textContent = 'body *:not(:has(canvas)):not(canvas){visibility:hidden!important}'; document.head.append(s) })()`)
  await js(`__testDrive.getState().pickCamera('chase'); __testDrive.setState({ paused: true })`)
  for (const [i, p] of pits.entries()) {
    // The rim: out from the middle by the pit's radius and a few metres, towards the south-west (any side would do).
    const r = Math.sqrt(p.cells / Math.PI) + back
    const a = Math.PI * 1.25
    const x = p.x + r * Math.cos(a), y = p.y + r * Math.sin(a)
    const heading = Math.atan2(p.y - y, p.x - x)
    await js(`(() => { const T = __testDrive; T.setState({ paused: true }); T.sim().reset(${x}, ${y}, ${heading}) })()`)
    await sleep(4000)
    const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88 })
    const name = `pit${i + 1}.jpg`
    writeFileSync(join(out, name), Buffer.from(shot.result.data, 'base64'))
    md.push(`| ![](${name}) | (${p.x}, ${p.y}) | ${p.cells} m² | ${p.depth.toFixed(1)} m | ${p.steepest} | ${p.surface} |`)
    console.log(name, p.x, p.y, p.cells, p.depth)
  }
  writeFileSync(join(out, 'pits.md'), md.join('\n') + '\n')
} finally { await close(); process.exit(0) }
