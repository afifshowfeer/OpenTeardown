/** Renders every sample to WAV files for measuring: node --experimental-strip-types docs/sound/measure.ts <tracks.json> <samples.json> <out folder> [recipe,…] [moment,…] */
import { readFileSync, writeFileSync } from 'node:fs'
import { LEVEL, placeStem, RECIPES, renderStems, STEMS, type Place, type Samples } from './voice.ts'
import type { Track } from './track.ts'

const [, , tracksFile, samplesFile, out, which, moments] = process.argv
const tracks = JSON.parse(readFileSync(tracksFile, 'utf8')) as Track[]
const raw = JSON.parse(readFileSync(samplesFile, 'utf8')) as Record<keyof Samples, string>
const samples = Object.fromEntries(Object.entries(raw).map(([k, b]) => {
  const i = new Int16Array(new Uint8Array(Buffer.from(b, 'base64')).buffer)
  return [k, Float32Array.from(i, (v) => v / 32768)]
})) as unknown as Samples
const wav = (x: Float32Array, y: Float32Array, rate: number) => {
  const b = Buffer.alloc(44 + x.length * 4)
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22)
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 4, 40)
  for (let i = 0; i < x.length; i++) {
    b.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, x[i]))), 44 + i * 4)
    b.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, y[i]))), 46 + i * 4)
  }
  return b
}
for (const r of RECIPES.filter((r) => !which || which.split(',').includes(r.id))) for (const t of tracks.filter((t) => !moments || moments.split(',').includes(t.id))) {
  const from = performance.now(), stems = renderStems(t, r, samples), took = performance.now() - from
  for (const place of ['outside', 'cab'] as Place[]) {
    const n = stems.exhaust.length, L = new Float32Array(n), R = new Float32Array(n), rms: string[] = []
    for (const s of STEMS) {
      const [a, b] = placeStem(stems[s], s, place)
      let e = 0
      for (let i = 0; i < n; i++) { L[i] += LEVEL * a[i]; R[i] += LEVEL * b[i]; e += a[i] * a[i] + b[i] * b[i] }
      rms.push(`${s} ${Math.sqrt(e / n / 2).toFixed(4)}`)
    }
    writeFileSync(`${out}/${r.id}-${t.id}-${place}.wav`, wav(L, R, 48000))
    console.log(`${r.id}-${t.id}-${place}`.padEnd(24), rms.join('  '), `${(took / (n / 48000)).toFixed(0)} ms a second`)
  }
}
