/** Works out one candidate's sound for one moment and place, away from the page, so the page never stops. */
import { LEVEL, placeStem, RECIPES, renderStems, STEMS, type Place, type Samples, type Stem } from '../voice.ts'
import type { Track } from '../track.ts'

let tracks: Track[] = [], samples: Samples
/** The last moments worked out, before the place: the other place then takes a tenth of the time. */
const kept = new Map<string, Record<Stem, Float32Array>>()
const post = postMessage as (m: unknown, t?: Transferable[]) => void

/** The moment loops: its two ends meet in silence, so the join never clicks. */
function ends(x: Float32Array, rate: number) {
  const n = Math.floor(0.04 * rate)
  for (let i = 0; i < n; i++) {
    const k = Math.sin((Math.PI / 2) * (i / n)) ** 2
    x[i] *= k
    x[x.length - 1 - i] *= k
  }
}

addEventListener('message', ({ data: m }: MessageEvent) => {
  if (m.tracks) {
    tracks = m.tracks
    samples = m.samples
    return
  }
  const { job, recipe, moment, place, rate } = m as { job: string; recipe: string; moment: string; place: Place; rate: number }
  const key = `${recipe} ${moment} ${rate}`
  let stems = kept.get(key)
  if (!stems) {
    stems = renderStems(tracks.find((t) => t.id === moment)!, RECIPES.find((r) => r.id === recipe)!, samples, rate)
    kept.set(key, stems)
    if (kept.size > 3) kept.delete(kept.keys().next().value!)
  }
  const out: Float32Array[] = []
  for (const s of STEMS) for (const x of placeStem(stems[s], s, place, rate)) {
    for (let i = 0; i < x.length; i++) x[i] *= LEVEL
    ends(x, rate)
    out.push(x)
  }
  post({ job, out }, out.map((x) => x.buffer))
})
