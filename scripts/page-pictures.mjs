// The share picture of every page of the site (apps/explorer/pages.ts): each model as it opens and each of its working views, 1200 x 630,
// without the buttons. They go into the packs (models/<kind>/<id>/pages/driveline.jpg, model.jpg for the model's own page), and the
// build puts them beside their pages. A page without one shows the site's own picture. Take them again when the look has changed:
//   npm run build && npm run preview        (in another terminal)
//   npm run page-pictures                   (or only some: npm run page-pictures -- titan/lights test-drive)
// It drives an installed Chrome, or the browser that CHROME names. SITE is the served site, http://localhost:4173 if not given.
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import { openChrome, sleep } from '../models/vehicles/aster-a1/docs/revamp/chrome.mjs'

const only = process.argv.slice(2)
const site = (process.env.SITE ?? 'http://localhost:4173').replace(/\/$/, '')
const [width, height] = [1200, 630]
/** The window is larger, and the picture is its middle made smaller: the explorer keeps its views clear of its bars, along every edge. */
const WINDOW = [1500, 860]
const SMALLER = 1.2

const require = createRequire(import.meta.url)
const sitemap = await (await fetch(`${site}/sitemap.xml`)).text()
const pages = [...sitemap.matchAll(/<loc>https?:\/\/[^/]+\/([^<]+)\/<\/loc>/g)].map((m) => m[1]).filter((page) => !only.length || only.some((o) => page.includes(o)))

const { send, js, close, log } = await openChrome({ size: WINDOW })
// The test drives at their best level, whatever this computer would choose by itself.
await send('Page.enable')
await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage['openteardown-graphics'] = '{"state":{"graphics":"full"},"version":1}'` })
const until = async (what, seconds) => {
  for (let i = 0; i < seconds * 2; i++) {
    if (await js(what).catch(() => false)) return
    await sleep(500)
  }
  throw new Error(`waited ${seconds} s for ${what}\n${log.join('\n')}`)
}
try {
  for (const page of pages) {
    const [id, view = 'model'] = page.split('/')
    const drive = view === 'test-drive'
    await send('Page.navigate', { url: `${site}/${page}/${drive ? '?place=yard' : ''}` })
    await sleep(1500)
    // The title is the open view's once the model is on the screen (src/main.tsx), and what it loads by then is all there.
    await until(`!!document.querySelector('canvas') && !document.querySelector('.ot-static, .loading') && performance.getEntriesByType('resource').some((r) => /\\.glb/.test(r.name) && r.responseEnd > 0)`, 60)
    if (drive) await until(`(globalThis.__testDrive?.getState() ?? globalThis.__truckDrive?.useDrive.getState())?.world.state === 'ready'`, 120)
    await js(`(() => { const s = document.createElement('style'); s.textContent = 'body *:not(:has(canvas)):not(canvas) { visibility: hidden !important }'; document.head.append(s) })()`)
    // The view's camera moves into place, and the first cloud, leaf and drop of coolant are where they belong.
    await sleep(4000)
    const middle = JSON.parse(await js(`(() => { const b = document.querySelector('canvas').getBoundingClientRect(); return JSON.stringify([b.x + b.width / 2, b.y + b.height / 2]) })()`))
    const [w, h] = [width * SMALLER, height * SMALLER]
    const clip = { x: middle[0] - w / 2, y: middle[1] - h / 2, width: w, height: h, scale: 1 / SMALLER }
    const { data } = (await send('Page.captureScreenshot', { format: 'jpeg', quality: 82, clip })).result
    const file = join(dirname(require.resolve(`@openteardown/${id}/card.json`)), 'pages', `${view}.jpg`)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, Buffer.from(data, 'base64'))
    console.log(relative('.', file), `${Math.round(data.length * 0.75 / 1000)} kB`)
  }
} finally {
  await close()
}
