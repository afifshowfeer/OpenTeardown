/**
 * Holds the game's live voice (src/sim/truckVoice.ts) against the candidate the user picked (voice.ts, D), over the listening
 * test's six moments: each part's level, and its spectrum in third octaves; how steady the idle is; what it costs.
 *
 *   node --experimental-strip-types docs/sound/check.ts [a real idle, .wav]
 */
import { existsSync, readFileSync } from 'node:fs'
import { newVoiceParams, STEMS, TruckVoice, type Stem } from '../../src/sim/truckVoice.ts'
import { RECIPES, renderStems, type Samples } from './voice.ts'
import type { Track } from './track.ts'

const RATE = 48000
const data = (f: string) => JSON.parse(readFileSync(new URL(`data/${f}`, import.meta.url), 'utf8'))
const tracks = data('tracks.json') as Track[]
/** The recorded hisses and clunks are the same files in both: left out. */
const none = Object.fromEntries(['release', 'purge', 'puff', 'clunk'].map((k) => [k, new Float32Array(1)])) as unknown as Samples

/** The live voice through a moment, told of it 60 times a second and in blocks of 128, as the game does. */
export function live(t: Track) {
  const v = new TruckVoice(RATE), p = newVoiceParams(), n = Math.floor((t.rpm.length / t.rate) * RATE)
  const out = STEMS.map(() => new Float32Array(n)), quantum = STEMS.map(() => new Float32Array(128)), at = new Map(t.events)
  let last = -1
  for (let i = 0; i + 128 <= n; i += 128) {
    const f = Math.min(t.rpm.length - 1, Math.floor((i / RATE) * t.rate))
    if (f !== last) {
      p.rpm = t.rpm[f]
      p.load = t.combustion[f] / 2300
      p.burning = t.combustion[f] > 0
      p.boost = t.boost[f] / 2.4
      p.stage = t.brakeTorque[f] > 1 ? t.stalk[f] : 0
      p.input = t.input[f]
      p.gears = t.gear[f] === 'N' ? 0 : Math.min(1, Math.abs(t.speed[f]) / 3)
      p.dump = at.get(f)?.dump ? p.boost : 0
      last = f
    }
    v.process(quantum, 128, p)
    for (let s = 0; s < out.length; s++) out[s].set(quantum[s], i)
  }
  return Object.fromEntries(STEMS.map((s, i) => [s, out[i]])) as Record<Stem, Float32Array>
}

const SIZE = 8192
const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE))
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len
    for (let k = 0; k < len / 2; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k)
      for (let i = k; i < n; i += len) {
        const o = i + len / 2, x = re[o] * c - im[o] * s, y = re[o] * s + im[o] * c
        re[o] = re[i] - x; im[o] = im[i] - y; re[i] += x; im[i] += y
      }
    }
  }
}
/** Mean power by frequency. */
export function spectrum(x: Float32Array) {
  const sum = new Float64Array(SIZE / 2)
  let n = 0
  for (let at = 0; at + SIZE <= x.length; at += SIZE / 2, n++) {
    const re = new Float64Array(SIZE), im = new Float64Array(SIZE)
    for (let i = 0; i < SIZE; i++) re[i] = x[at + i] * window[i]
    fft(re, im)
    for (let i = 0; i < sum.length; i++) sum[i] += re[i] * re[i] + im[i] * im[i]
  }
  return sum.map((v) => v / n)
}
export const between = (s: Float64Array, lo: number, hi: number) => {
  let e = 0
  for (let i = Math.max(1, Math.round((lo * SIZE) / RATE)); i < Math.min(s.length, Math.round((hi * SIZE) / RATE)); i++) e += s[i]
  return e
}
const THIRDS = Array.from({ length: 24 }, (_, i) => 40 * 2 ** (i / 3))
const db = (r: number) => 10 * Math.log10(r)
const energy = (x: Float32Array) => x.reduce((s, v) => s + v * v, 0) / x.length

/** How much the loudness beats: the spread of the level in 20 ms windows over its mean. */
export function beating(x: Float32Array, rate = RATE) {
  const w = Math.round(rate * 0.02), a: number[] = []
  for (let i = 0; i + w <= x.length; i += w) a.push(Math.sqrt(energy(x.subarray(i, i + w))))
  const mean = a.reduce((s, v) => s + v, 0) / a.length
  return Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length) / mean
}
export const HEARD: Record<Stem, number> = { exhaust: 1, rumble: 0.85 * 1.45 ** 1.5, knock: 0.8, turbo: 0.8 * 1.2 ** 1.5, air: 0.9, rest: 0.9 }
export const mixed = (s: Record<Stem, Float32Array>) => {
  const out = new Float32Array(s.exhaust.length)
  for (const k of STEMS) for (let i = 0; i < out.length; i++) out[i] += HEARD[k] * s[k][i]
  return out
}

if (/[\\/]check\.ts$/.test(process.argv[1] ?? '')) {
  const D = RECIPES.find((r) => r.id === 'raw')!
  console.log('Live against picked, dB: level, and the widest gap in a third octave that matters (within 25 dB of the part\'s loudest)')
  let took = 0, seconds = 0
  for (const t of tracks) {
    const want = renderStems(t, D, none, RATE)
    const from = performance.now(), got = live(t)
    took += performance.now() - from
    seconds += t.rpm.length / t.rate
    const cells: string[] = []
    for (const s of [...STEMS, 'all'] as const) {
      const a = s === 'all' ? mixed(want) : want[s], b = s === 'all' ? mixed(got) : got[s]
      if (energy(a) < 1e-7) { cells.push(`${s} -`); continue }
      const A = spectrum(a), B = spectrum(b), bands = THIRDS.map((f) => [f, between(A, f / 1.1225, f * 1.1225), between(B, f / 1.1225, f * 1.1225)])
      const top = Math.max(...bands.map((v) => v[1]))
      let worst = 0, where = 0
      for (const [f, x, y] of bands) if (x > top / 316 && Math.abs(db(y / x)) > Math.abs(worst)) { worst = db(y / x); where = f }
      cells.push(`${s} ${db(energy(b) / energy(a)).toFixed(1)} (${worst.toFixed(1)} at ${Math.round(where)})`)
    }
    console.log(t.id.padEnd(6), cells.join('  '))
    if (t.id === 'idle' || t.id === 'pull') {
      const S = spectrum(mixed(got)), W = spectrum(mixed(want)), share = (s: Float64Array) => ((100 * between(s, 100, 400)) / between(s, 20, 16000)).toFixed(0)
      console.log(`       100 to 400 Hz: ${share(S)} % (picked ${share(W)} %); beating ${beating(mixed(got)).toFixed(2)} (picked ${beating(mixed(want)).toFixed(2)})`)
    }
  }
  const real = process.argv[2]
  if (real && existsSync(real)) {
    const b = readFileSync(real), i = new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + (b.length & ~1)))
    const x = Float32Array.from(i, (v) => v / 32768), S = spectrum(x)
    console.log(`real idle: beating ${beating(x).toFixed(2)}, 100 to 400 Hz ${((100 * between(S, 100, 400)) / between(S, 20, 16000)).toFixed(0)} %`)
  }
  console.log(`${(took / seconds).toFixed(0)} ms a second of sound`)
}
