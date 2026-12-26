/**
 * Records the game's whole sound (src/scene/carSound.ts: the voice, the recordings, the places, the limiter) through the listening
 * test's eight moments in an installed Chrome, and holds it against what the user picked (voice.ts, D): its loudness, its
 * spectrum, how far its loudness moves within a moment, its peaks. With a folder named, saves the sixteen recordings there.
 *
 *   node --experimental-strip-types docs/sound/live.ts [out folder]
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { beating, between, db, energy, gap, spectrum } from './check.ts'
import type { Track } from './track.ts'
import { LEVEL, placeStem, RECIPES, renderStems, STEMS, type Place, type Samples } from './voice.ts'

const here = fileURLToPath(new URL('.', import.meta.url)), out = process.argv[2] && resolve(process.argv[2]), tmp = mkdtempSync(join(tmpdir(), 'live-'))
const json = (f: string) => JSON.parse(readFileSync(join(here, 'data', f), 'utf8'))
const tracks = json('tracks.json') as Track[]
const samples = Object.fromEntries(Object.entries(json('samples.json') as Record<string, string>).map(([k, b]) => {
  const u = Buffer.from(b, 'base64')
  return [k, Float32Array.from(new Int16Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.length)), (v) => v / 32768)]
})) as unknown as Samples
type Pair = [Float32Array, Float32Array]
const chromeTools = '../revamp/chrome.mjs'
const { openChrome, sleep } = await import(chromeTools)
await build({ configFile: false, logLevel: 'error', root: join(here, 'page'), base: './', worker: { format: 'es' }, build: { outDir: tmp, emptyOutDir: true, target: 'es2022', rollupOptions: { input: join(here, 'page/today.html') } } })
const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.wav': 'audio/wav' }
const server = createServer((q, s) => {
  const f = join(tmp, decodeURIComponent(new URL(q.url ?? '/', 'http://x').pathname))
  if (!f.startsWith(tmp) || !existsSync(f)) return s.writeHead(404).end()
  s.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream' }).end(readFileSync(f))
})
await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r) })

/** 32-bit floats, so that nothing is cut off at 1. */
function wav([l, r]: Pair) {
  const n = l.length, b = Buffer.alloc(44 + 8 * n)
  b.write('RIFF', 0); b.writeUInt32LE(36 + 8 * n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(3, 20); b.writeUInt16LE(2, 22)
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(384000, 28); b.writeUInt16LE(8, 32); b.writeUInt16LE(32, 34); b.write('data', 36); b.writeUInt32LE(8 * n, 40)
  for (let i = 0; i < n; i++) { b.writeFloatLE(l[i], 44 + 8 * i); b.writeFloatLE(r[i], 48 + 8 * i) }
  return b
}
/** The ear's weighting (ITU-R BS.1770, 48 kHz), then the mean power of 0.4 s windows, both channels. */
function windows([l, r]: Pair) {
  const steps = Math.floor(l.length / 4800), power = new Float64Array(steps)
  for (const x of [l, r]) {
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0, c1 = 0, c2 = 0
    for (let i = 0; i < steps * 4800; i++) {
      const v = x[i], y = 1.53512485958697 * v - 2.69169618940638 * a1 + 1.19839281085285 * a2 + 1.69065929318241 * b1 - 0.73248077421585 * b2
      const z = y - 2 * b1 + b2 + 1.99004745483398 * c1 - 0.99007225036621 * c2
      a2 = a1; a1 = v; b2 = b1; b1 = y; c2 = c1; c1 = z
      power[Math.floor(i / 4800)] += z * z / 4800
    }
  }
  return Array.from({ length: Math.max(0, steps - 3) }, (_, i) => (power[i] + power[i + 1] + power[i + 2] + power[i + 3]) / 4)
}
/** Loudness over all of them, LUFS, quiet stretches left out (BS.1770's two gates). */
function lufs(all: number[]) {
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length), L = (p: number) => -0.691 + db(p)
  const loud = all.filter((p) => L(p) > -70), floor = L(mean(loud)) - 10
  return L(mean(loud.filter((p) => L(p) > floor)))
}
const mono = ([l, r]: Pair) => l.map((v, i) => (v + r[i]) / 2)

const D = RECIPES.find((r) => r.id === 'sport')!, places = ['outside', 'cab'] as const
const picked = new Map<string, Pair>()
const chrome = await openChrome({ size: [600, 400, 1] })
try {
  await chrome.send('Page.navigate', { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/today.html` })
  for (let i = 0; i < 100 && !(await chrome.js(`typeof globalThis.both === 'function'`)); i++) await sleep(200)
  // One after the other: while Node works out the picked sound it cannot serve the page its files.
  const got = new Map(await Promise.all(tracks.flatMap((t) => places.map(async (place) => {
    const x: string[] = await chrome.js(`both(${JSON.stringify(t)}, ${place === 'cab'})`)
    return [`${t.id} ${place}`, x.map((b) => { const u = Buffer.from(b, 'base64'); return new Float32Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.length)) }) as Pair] as const
  }))))
  for (const t of tracks) {
    const stems = renderStems(t, D, samples)
    for (const place of places as readonly Place[]) {
      const n = stems.exhaust.length, sum: Pair = [new Float32Array(n), new Float32Array(n)]
      for (const s of STEMS) placeStem(stems[s], s, place).forEach((x, c) => { for (let i = 0; i < n; i++) sum[c][i] += LEVEL * x[i] })
      picked.set(`${t.id} ${place}`, sum)
    }
  }
  for (const place of places) {
    const all = (m: Map<string, Pair>) => lufs(tracks.flatMap((t) => windows(m.get(`${t.id} ${place}`)!)))
    const loud = all(got), want = all(picked)
    console.log(`${place}: ${loud.toFixed(1)} LUFS (${(loud - want).toFixed(1)} dB from voice.ts as it is)`)
    for (const t of tracks) {
      const g = got.get(`${t.id} ${place}`)!, w = picked.get(`${t.id} ${place}`)!, a = mono(w), b = mono(g).subarray(0, a.length), level = db(energy(b) / energy(a)) - (loud - want)
      const [worst, where] = gap(a, b), high = (x: Float32Array) => { const s = spectrum(x); return ((100 * between(s, 160, 16000)) / between(s, 20, 16000)).toFixed(0) }
      const peak = Math.max(...g.map((x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)))
      console.log(`  ${t.id.padEnd(6)} ${level.toFixed(1).padStart(5)} dB against the rest of the drive as picked, widest gap ${(worst - (loud - want) - level).toFixed(1)} at ${where} Hz, over 160 Hz ${high(b)} % (picked ${high(a)}), moves ${beating(b).toFixed(2)} (${beating(a).toFixed(2)}), peak ${peak.toFixed(2)}`)
      if (out) { mkdirSync(out, { recursive: true }); writeFileSync(join(out, `live-${t.id}-${place}.wav`), wav(g)) }
    }
  }
  if (chrome.log?.length) console.warn(chrome.log.join('\n'))
} finally {
  await chrome.close()
  server.close()
  rmSync(tmp, { recursive: true, force: true })
}
process.exit(0)
