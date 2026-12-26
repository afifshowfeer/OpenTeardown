/**
 * Records the game's whole sound (src/scene/truckSound.ts: the voice, the recordings, the places, the limiter) through the
 * listening test's six moments in an installed Chrome, and saves it as WAV files: `node docs/sound/live.mjs <out folder>`.
 * livecheck.ts then holds them against what the user picked.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { openChrome, sleep } from '../drive/chrome.mjs'

const here = fileURLToPath(new URL('.', import.meta.url)), out = resolve(process.argv[2] ?? '.'), tmp = mkdtempSync(join(tmpdir(), 'live-'))
mkdirSync(out, { recursive: true })
const tracks = JSON.parse(readFileSync(join(here, 'data/tracks.json'), 'utf8'))
await build({ configFile: false, logLevel: 'error', root: join(here, 'page'), base: './', worker: { format: 'es' }, build: { outDir: tmp, emptyOutDir: true, target: 'es2022', rollupOptions: { input: join(here, 'page/today.html') } } })
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wav': 'audio/wav' }
const server = createServer((q, s) => {
  const f = join(tmp, decodeURIComponent(new URL(q.url, 'http://x').pathname))
  if (!f.startsWith(tmp) || !existsSync(f)) return s.writeHead(404).end()
  s.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f))
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
/** 32-bit floats, so that nothing is cut off at 1. */
function wav([l, r]) {
  const n = l.length, b = Buffer.alloc(44 + 8 * n)
  b.write('RIFF', 0); b.writeUInt32LE(36 + 8 * n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(2, 22)
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(384000, 28); b.writeUInt16LE(8, 32); b.writeUInt16LE(32, 34); b.write('data', 36); b.writeUInt32LE(8 * n, 40)
  for (let i = 0; i < n; i++) { b.writeFloatLE(l[i], 44 + 8 * i); b.writeFloatLE(r[i], 48 + 8 * i) }
  return b
}
const chrome = await openChrome({ size: [600, 400, 1] })
try {
  await chrome.send('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/today.html` })
  for (let i = 0; i < 100 && !(await chrome.js(`typeof globalThis.both === 'function'`)); i++) await sleep(200)
  await Promise.all(tracks.flatMap((t) => ['outside', 'cab'].map(async (place) => {
    const x = await chrome.js(`both(${JSON.stringify(t)}, ${place === 'cab'})`)
    writeFileSync(join(out, `live-${t.id}-${place}.wav`), wav(x.map((b) => { const u = Buffer.from(b, 'base64'); return new Float32Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.length)) })))
  })))
  if (chrome.log.length) console.warn(chrome.log.join('\n'))
} finally {
  await chrome.close()
  server.close()
  rmSync(tmp, { recursive: true, force: true })
}
process.exit(0)
