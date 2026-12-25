/**
 * Compares two folders of pictures of the same views (capture.mjs --still), pixel by pixel, in a headless Chrome: for each
 * view the share of pixels that differ (by more than `--tolerance` in any channel, 0 to 255), the largest difference, and
 * a picture of where they differ (red) next to the new one, in `<new folder>/diff/`.
 *
 *   node diff.mjs <old folder> <new folder> [--tolerance 2]
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openChrome } from './chrome.mjs'

const args = process.argv.slice(2)
const [a, b] = args.filter((x) => !x.startsWith('--'))
const tolerance = args.includes('--tolerance') ? Number(args[args.indexOf('--tolerance') + 1]) : 2
const names = readdirSync(b).filter((f) => /\.(png|jpg)$/.test(f) && readdirSync(a).includes(f))
mkdirSync(join(b, 'diff'), { recursive: true })
const { js, close } = await openChrome({})
const rows = []
try {
  for (const name of names) {
    const url = (dir) => `data:image/${name.endsWith('png') ? 'png' : 'jpeg'};base64,${readFileSync(join(dir, name)).toString('base64')}`
    const r = JSON.parse(await js(`(async () => {
      const load = (src) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = src })
      const [p, q] = await Promise.all([load(${JSON.stringify(url(a))}), load(${JSON.stringify(url(b))})])
      const w = q.width, h = q.height, c = new OffscreenCanvas(w, h), g = c.getContext('2d')
      g.drawImage(p, 0, 0); const A = g.getImageData(0, 0, w, h).data
      g.drawImage(q, 0, 0); const img = g.getImageData(0, 0, w, h), B = img.data
      let n = 0, worst = 0
      for (let i = 0; i < A.length; i += 4) {
        const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]))
        if (d > worst) worst = d
        if (d > ${tolerance}) { n++; B[i] = 255; B[i + 1] = 0; B[i + 2] = 0 } else { B[i] = B[i + 1] = B[i + 2] = (B[i] + B[i + 1] + B[i + 2]) / 6 }
      }
      g.putImageData(img, 0, 0)
      const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
      const bytes = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (const x of bytes) s += String.fromCharCode(x)
      return JSON.stringify({ share: n / (w * h), worst, jpg: btoa(s) })
    })()`))
    writeFileSync(join(b, 'diff', name.replace(/\.png$/, '.jpg')), Buffer.from(r.jpg, 'base64'))
    rows.push([name, r.share, r.worst])
    console.log(name.padEnd(24), `${(100 * r.share).toFixed(3).padStart(8)} % of pixels differ, largest ${r.worst}`)
  }
} finally { await close() }
writeFileSync(join(b, 'diff', 'diff.json'), JSON.stringify(rows, null, 1))
