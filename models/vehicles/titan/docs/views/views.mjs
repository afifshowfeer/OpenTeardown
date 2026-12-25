/**
 * Opens the truck's working views (TRUCK.md phase 11) in a headless Chrome for their pictures and checks: a view at a size,
 * keys pressed and held, the bench's truck read, pictures saved. Uses the test drive's Chrome helper.
 *
 *   node docs/views/views.mjs [site=5398] [out=docs/views/out]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { openChrome, sleep } from '../drive/chrome.mjs'

const KEYS = { ShiftLeft: ['Shift', 16], Space: [' ', 32], Backspace: ['Backspace', 8] }
const keyOf = (code) => KEYS[code] ?? (code.startsWith('Key') ? [code.slice(3).toLowerCase(), code.charCodeAt(3)]
  : code.startsWith('Digit') ? [code.slice(5), code.charCodeAt(5)] : [code, 0])

export async function viewSession({ site = 5398, view, size, phone = false }) {
  const c = await openChrome({ phone, size })
  // The views need no island: the page and the model only.
  await c.send('Page.navigate', { url: `http://127.0.0.1:${site}/?model=titan` })
  for (let i = 0; i < 100; i++) {
    await sleep(300)
    try { if (await c.js(`!!globalThis.__truckViews && !!document.querySelector('canvas')`)) break } catch { /* loading */ }
  }
  await sleep(3000)
  await c.js(`globalThis.__truckViews.${view}.useStore.getState().open()`)
  await sleep(2500)
  const down = (code) => { const [key, kc] = keyOf(code); return c.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: kc }) }
  const up = (code) => { const [key, kc] = keyOf(code); return c.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: kc }) }
  return {
    ...c,
    down, up,
    key: async (code) => { await down(code); await sleep(60); await up(code); await sleep(100) },
    hold: async (code, s) => { await down(code); await sleep(s * 1000); await up(code) },
    store: (expr) => c.js(`(() => { const s = globalThis.__truckViews.${view}.useStore.getState(); return ${expr} })()`),
    bench: (expr) => c.js(`(() => { const b = globalThis.__truckViews.${view}.bench(); const t = b.truck; return ${expr} })()`),
    shot: async (file) => {
      const r = await c.send('Page.captureScreenshot', { format: 'png' })
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, Buffer.from(r.result.data, 'base64'))
    },
  }
}

const SIZES = { laptop: { size: [1280, 720, 1] }, wide: { size: [844, 390, 3], phone: true }, tall: { size: [390, 844, 3], phone: true } }

if (process.argv[1]?.endsWith('views.mjs')) {
  const site = Number(process.argv[2] ?? 5398)
  const out = process.argv[3] ?? 'docs/views/out'
  const only = process.argv[4]?.split(',')
  for (const view of ['gearbox', 'driveline', 'air', 'suspension']) {
    if (only && !only.includes(view)) continue
    for (const [name, s] of Object.entries(SIZES)) {
      const d = await viewSession({ site, view, ...s })
      await sleep(1500)
      await d.shot(join(out, `${view}-${name}.png`))
      console.log(view, name, JSON.stringify(await d.store('s.readout && { kmh: +s.readout.kmh.toFixed(2), rpm: Math.round(s.readout.rpm), gear: s.readout.gear, note: s.note }')), JSON.stringify(d.log))
      await d.close()
    }
  }
}
