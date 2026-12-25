/**
 * The collision audit's felt side (world/collision_audit.py runs this first): the game's own solids, exactly as
 * terrain.ts builds them from the world export, each labelled with what it came from, the movables, the scatter
 * kinds' written kinds, and the felt ground (`height()`) on a 1 m grid for the audit's height band.
 *
 *   node --experimental-strip-types docs/collision/solids.ts <out folder> [export folder] [--bare] [--late <file>]
 *
 * --bare: without the sights' collision file (wb/collision.py fits the sights over the ground as it is without their own
 * climbable tops, so that one run of it does not stand on what the run before made). --late: this collision file in its
 * place (deflated, its header in <file>.json: the sights' tops of wb/collision.py's first pass, for its second).
 *
 * Writes <out>/solids.json, <out>/ground.f32 (little-endian float32, row by row from the south-west corner) and <out>/fine.f32 (the
 * same at 10 cm over the shapes with steps, window after window, as solids.json's `fine` lists them).
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readTerrainData } from '@openteardown/drive/world/terrainNode.ts'
import { createTerrain } from '@openteardown/drive/world/terrain.ts'
import { LOW, solidHeight } from '@openteardown/drive/world/lowThings.ts'
import type { Solid } from '@openteardown/drive/world/ground.ts'

const BARE = process.argv.includes('--bare')
const lateAt = process.argv.indexOf('--late')
const LATE = lateAt > 0 ? process.argv[lateAt + 1] : null
const args = process.argv.slice(2).filter((a, k, all) => a !== '--bare' && a !== '--late' && all[k - 1] !== '--late')
const out = args[0]
if (!out) throw new Error('usage: solids.ts <out folder> [export folder] [--bare]')
const EXPORT = args[1] ?? fileURLToPath(new URL('../../world/export', import.meta.url))
mkdirSync(out, { recursive: true })

const data = readTerrainData(EXPORT)
if (BARE) data.collisionLate = null
if (LATE) {
  const { readFileSync } = await import('node:fs')
  const { inflateSync } = await import('node:zlib')
  data.collisionLate = { header: JSON.parse(readFileSync(`${LATE}.json`, 'utf8')), bytes: new Uint8Array(inflateSync(readFileSync(LATE))) }
}
const T = createTerrain(data)
type Feature = Record<string, any>
type Kind = { solid: Record<string, any> | null; top?: unknown; fit?: unknown; placements: number[][] }
const features: Feature[] = (T as unknown as { features?: Feature[] }).features
  ?? JSON.parse((await import('node:fs')).readFileSync(join(EXPORT, 'features.json'), 'utf8')).features
const scatter: { kinds: Record<string, Kind> } = JSON.parse((await import('node:fs')).readFileSync(join(EXPORT, 'scatter.json'), 'utf8'))

// What each solid came from: matched on its position (the build copies them unchanged).
const key = (x: number, y: number) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`
const from = new Map<string, string>()
const name = (f: Feature, i: number) => `${f.kind}:${f.from ?? f.name ?? f.type ?? f.road ?? i}${f.zone !== undefined ? `@z${f.zone}` : ''}`
features.forEach((f, i) => {
  const label = name(f, i)
  if (f.centre) from.set(key(f.centre[0], f.centre[1]), label)
  if (f.position) from.set(key(f.position[0], f.position[1]), label)
  if (Array.isArray(f.posts)) for (const p of f.posts) from.set(key(p[0], p[1]), label)
  if (Array.isArray(f.points)) for (const p of f.points) if (!from.has(key(p[0], p[1]))) from.set(key(p[0], p[1]), label)
})
const scatterKinds: Record<string, { written: string; count: number; solid: unknown; fit?: unknown }> = {}
for (const [kind, k] of Object.entries(scatter.kinds)) {
  for (const p of k.placements) from.set(key(p[0], p[1]), `scatter:${kind}`)
  const low = !!k.solid && !!k.top && k.placements.every((p) => solidHeight(k.solid as never, p[4]) < LOW)
  scatterKinds[kind] = { written: !k.solid ? 'drive-through' : low ? 'ground' : 'solid', count: k.placements.length, solid: k.solid, fit: k.fit }
}
const where = (s: Solid): [number, number] =>
  s.shape === 'cylinder' ? [s.x, s.y] : s.shape === 'hull' ? [s.points[0][0], s.points[0][1]] : s.shape === 'wall' ? [s.points[0][0], s.points[0][1]] : [s.centre[0], s.centre[1]]
// Scatter solids by where each kind's run starts (fitted ones sit off their placement's point).
const runs = T.scatterRuns
const scatterOf = (i: number): string | null => {
  let found: string | null = null
  for (const [start, kind] of runs) if (i >= start) found = `scatter:${kind}`
  return found
}
const fits = [T.fitted, T.fittedLate]
const fittedOf = (i: number): string | null => {
  for (const fit of fits) if (fit && i >= fit.start && i < fit.start + fit.index.length) return `solid:${fit.objects[fit.index[i - fit.start]]}`
  return null
}
const solids = T.solids.map((s, i) => ({
  ...s, ...(s.shape === 'hull' ? { planes: undefined } : {}),
  from: (s as { from?: string }).from ?? fittedOf(i) ?? scatterOf(i) ?? from.get(key(...where(s))) ?? 'unknown',
}))

// The felt ground on a 1 m grid over the island.
const HALF = 620
const N = HALF * 2 + 1
const g = new Float32Array(N * N)
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) g[j * N + i] = T.height(i - HALF, j - HALF)
writeFileSync(join(out, 'ground.f32'), Buffer.from(g.buffer))

// The shapes height() is cut from (pads, slabs, the ramp, the arrester bed, kerbs) have steps a 1 m grid blurs: over each, the
// felt ground again on a 10 cm grid, so the audit can tell a drawn step face (felt: the ground's own) from a thing standing up.
const FINE = 0.1
const box = (f: Feature): [number, number, number, number] | null => {
  const xy: number[][] = []
  if (f.kind === 'ramp') {
    const L = (f.profile as number[][]).at(-1)![0], h = f.overall_width / 2, c = Math.cos(f.yaw), sn = Math.sin(f.yaw)
    for (const [u, v] of [[0, -h], [0, h], [L, -h], [L, h]]) xy.push([f.origin[0] + c * u - sn * v, f.origin[1] + sn * u + c * v])
  } else {
    for (const k of ['outline', 'points', 'edge', 'left', 'right']) if (Array.isArray(f[k])) for (const q of f[k]) if (Array.isArray(q)) xy.push(q)
    if (Array.isArray(f.centre)) {
      const r = f.radius ?? (Array.isArray(f.size) ? Math.hypot(f.size[0], f.size[1]) / 2 : 1)
      xy.push([f.centre[0] - r, f.centre[1] - r], [f.centre[0] + r, f.centre[1] + r])
    }
  }
  if (!xy.length) return null
  const xs = xy.map((q) => q[0]), ys = xy.map((q) => q[1])
  return [Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1]
}
const windows: { origin: [number, number]; size: [number, number]; offset: number; what: string }[] = []
const chunks: Float32Array[] = []
let offset = 0
// The shapes with steps: some features, and the sights' climbable tops (task 10 phase 3: a riser is the ground's own face).
const stepped: [[number, number, number, number], string][] = []
for (const f of features) {
  if (!['pad', 'slab', 'ramp', 'arrester_bed', 'kerb'].includes(f.kind)) continue
  const b = box(f)
  if (b) stepped.push([b, name(f, 0)])
}
T.topBoxes.forEach((t, k) => stepped.push([[t.x0 - 0.5, t.y0 - 0.5, t.x1 + 0.5, t.y1 + 0.5], `top:${k}`]))
for (const [b, what] of stepped) {
  const x0 = Math.floor(b[0] / FINE) * FINE, y0 = Math.floor(b[1] / FINE) * FINE
  const nx = Math.ceil((b[2] - x0) / FINE) + 1, ny = Math.ceil((b[3] - y0) / FINE) + 1
  if (nx * ny > 4e6) continue // nothing this big has steps worth a 10 cm grid
  const w = new Float32Array(nx * ny)
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) w[j * nx + i] = T.height(x0 + i * FINE, y0 + j * FINE)
  windows.push({ origin: [x0, y0], size: [nx, ny], offset, what })
  chunks.push(w)
  offset += w.length
}
const fine = new Float32Array(offset)
let at = 0
for (const c of chunks) { fine.set(c, at); at += c.length }
writeFileSync(join(out, 'fine.f32'), Buffer.from(fine.buffer))
writeFileSync(join(out, 'solids.json'), JSON.stringify({
  note: 'docs/collision/solids.ts: the game\'s solids (terrain.ts buildSolids), build axes; ground.f32 is height() on a 1 m grid',
  ground: { origin: [-HALF, -HALF], step: 1, size: [N, N] },
  fine: { step: FINE, windows },
  low: LOW,
  solids,
  movables: T.movables,
  scatterKinds,
}))
const counts: Record<string, number> = {}
for (const s of solids) counts[s.shape] = (counts[s.shape] ?? 0) + 1
console.log(`solids ${solids.length} ${JSON.stringify(counts)}, unlabelled ${solids.filter((s) => s.from === 'unknown').length}, movables ${T.movables.length}`)
