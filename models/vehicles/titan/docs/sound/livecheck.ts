/**
 * Holds the game's whole sound (live.mjs's recordings) against what the user picked: the listening page's own working of D with
 * the user's sliders, before its limiter. Loudness, peaks, left against right, and the spectrum in third octaves once both are as loud.
 *
 *   node --experimental-strip-types docs/sound/livecheck.ts <folder of live.mjs> [moment]
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { CHOSEN_MIX, sliderLevel } from '../../src/sim/truckSound.ts'
import { between, spectrum } from './check.ts'
import { LEVEL, placeStem, RECIPES, renderStems, STEMS, type Place, type Samples } from './voice.ts'
import type { Track } from './track.ts'

const [, , folder, only] = process.argv
const data = (f: string) => JSON.parse(readFileSync(new URL(`data/${f}`, import.meta.url), 'utf8'))
const samples = Object.fromEntries(Object.entries(data('samples.json') as Record<string, string>).map(([k, b]) => {
  const u = Buffer.from(b, 'base64')
  return [k, Float32Array.from(new Int16Array(u.buffer.slice(u.byteOffset, u.byteOffset + u.length)), (v) => v / 32768)]
})) as unknown as Samples
const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length)
const dB = (r: number) => 20 * Math.log10(r)
for (const t of data('tracks.json') as Track[]) if (!only || t.id === only) {
  const stems = renderStems(t, RECIPES.find((r) => r.id === 'raw')!, samples)
  for (const place of ['outside', 'cab'] as Place[]) {
    const file = readFileSync(join(folder, `live-${t.id}-${place}.wav`)), x = new Float32Array(file.buffer.slice(file.byteOffset + 44, file.byteOffset + file.length))
    const n = Math.min(x.length / 2, stems.exhaust.length), L = new Float32Array(n), R = new Float32Array(n), l = new Float32Array(n), r = new Float32Array(n)
    let peak = 0
    for (let i = 0; i < n; i++) {
      L[i] = x[2 * i]
      R[i] = x[2 * i + 1]
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]))
    }
    for (const s of STEMS) {
      const [a, b] = placeStem(stems[s], s, place), g = LEVEL * sliderLevel(CHOSEN_MIX[s])
      for (let i = 0; i < n; i++) { l[i] += g * a[i]; r[i] += g * b[i] }
    }
    const A = spectrum(l), B = spectrum(L), bands = Array.from({ length: 25 }, (_, i) => 40 * 2 ** (i / 3)).map((f) => [f, between(A, f / 1.1225, f * 1.1225), between(B, f / 1.1225, f * 1.1225)])
    const level = between(B, 40, 12000) / between(A, 40, 12000), top = Math.max(...bands.map((b) => b[1]))
    const gaps = bands.filter((b) => b[1] > top / 316).map(([f, a, b]) => [Math.round(f), dB(b / a / level) / 2]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    console.log(`${t.id} ${place}`.padEnd(14), `${dB(rms(L)).toFixed(1)} dB, peak ${peak.toFixed(2)}, left over right ${dB(rms(L) / rms(R)).toFixed(1)} dB (picked ${dB(rms(l) / rms(r)).toFixed(1)}), widest gaps ${gaps.slice(0, 3).map(([f, g]) => `${g.toFixed(1)} at ${f} Hz`).join(', ')}`)
  }
}
