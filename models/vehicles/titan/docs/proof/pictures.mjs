/**
 * Phase 12's pictures every 150 m (TRUCK.md phase 12 step 2): puts each state kept by tests/bench/proofDrives.ts back into
 * the live test drive (paused), lets the island stream in round it, and takes a picture from the chase camera; then lays
 * them out nine to a sheet, each picture captioned with its drive, distance, speed and gear.
 *
 *   node models/vehicles/titan/docs/proof/pictures.mjs <drives-<level>.json> <out dir> [site port, 5397]
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { session } from '../drive/drive.mjs'

const [file, out, port = '5397'] = process.argv.slice(2)
const { level, rows } = JSON.parse(readFileSync(file, 'utf8'))
mkdirSync(out, { recursive: true })
const d = await session({ site: Number(port), query: 'drive=yard', size: [1280, 720, 1] })
await d.js(`globalThis.__truckDrive.useDrive.setState({ paused: true })`)
const pics = []
for (const r of rows) {
  for (const s of r.shots) {
    // A laden truck's state is longer (the ballast's own contact points): it does not go into the empty test drive's truck.
    const ok = await d.js(`(() => { const D = globalThis.__truckDrive, t = D.truck(); if (t.buffer.length !== ${s.state.length}) return false; t.restore(Float64Array.from(${JSON.stringify(s.state)})); D.writePlace(); D.useDrive.setState({ paused: true }); return true })()`)
    if (!ok) continue
    // The island's pages round the new place, and the chase camera settled.
    for (let i = 0; i < 20; i++) {
      await d.sleep(250)
      if (await d.js(`(globalThis.__worldStats?.pagesLoading ?? 0) === 0`)) break
    }
    await d.sleep(900)
    const name = `${level}-${r.name.replace(/[^a-z0-9]+/gi, '_')}-${String(Math.round(s.s)).padStart(4, '0')}.jpg`
    const shot = await d.send('Page.captureScreenshot', { format: 'jpeg', quality: 80 })
    writeFileSync(join(out, name), Buffer.from(shot.result.data, 'base64'))
    pics.push({ name, data: shot.result.data, caption: `${level} · ${r.name} · ${Math.round(s.s)} m · ${s.kmh.toFixed(0)} km/h · gear ${s.gear}` })
  }
}
// Sheets: nine pictures each, 3 x 3 at 640 x 360.
await d.send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1140, deviceScaleFactor: 1, mobile: false })
for (let k = 0; k < pics.length; k += 9) {
  const html = pics.slice(k, k + 9).map((p) => `<figure><img src="data:image/jpeg;base64,${p.data}"><figcaption>${p.caption}</figcaption></figure>`).join('')
  await d.js(`(() => { document.body.innerHTML = ${JSON.stringify(`<style>body{margin:0;background:#111;display:grid;grid-template-columns:repeat(3,640px);font:14px sans-serif;color:#eee}figure{margin:0;position:relative}img{width:640px;height:360px;display:block}figcaption{position:absolute;left:6px;top:4px;background:#000a;padding:2px 6px}</style>${html}`)}; return 1 })()`)
  await d.sleep(400)
  const shot = await d.send('Page.captureScreenshot', { format: 'jpeg', quality: 85 })
  writeFileSync(join(out, `sheet-${level}-${String(k / 9 + 1).padStart(2, '0')}.jpg`), Buffer.from(shot.result.data, 'base64'))
}
console.log(`${pics.length} pictures, ${Math.ceil(pics.length / 9)} sheets in ${out}`)
await d.close()
