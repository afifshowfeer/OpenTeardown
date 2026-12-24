/**
 * The collision audit's felt side (world/collision_audit.py runs this first): the game's own solids, exactly as
 * terrain.ts builds them from the world export, each labelled with what it came from, the movables, the scatter
 * kinds' written kinds, and the felt ground (`height()`) on a 1 m grid for the audit's height band.
 *
 *   node --experimental-strip-types docs/collision/solids.ts <out folder> [export folder]
 *
 * Writes <out>/solids.json and <out>/ground.f32 (little-endian float32, row by row from the south-west corner).
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTerrainFromDir } from '../../src/world/terrainNode.ts'
import { LOW, solidHeight } from '../../src/world/lowThings.ts'
import type { Solid } from '../../src/world/ground.ts'

const out = process.argv[2]
if (!out) throw new Error('usage: solids.ts <out folder> [export folder]')
const EXPORT = process.argv[3] ?? fileURLToPath(new URL('../../world/export', import.meta.url))
mkdirSync(out, { recursive: true })

const T = loadTerrainFromDir(EXPORT)
type Feature = Record<string, any>
type Kind = { solid: Record<string, any> | null; top?: unknown; placements: number[][] }
const features: Feature[] = (T as unknown as { features?: Feature[] }).features
  ?? JSON.parse((await import('node:fs')).readFileSync(join(EXPORT, 'features.json'), 'utf8')).features
const scatter: { kinds: Record<string, Kind> } = JSON.parse((await import('node:fs')).readFileSync(join(EXPORT, 'scatter.json'), 'utf8'))

// What each solid came from: matched on its position (the build copies them unchanged).
const key = (x: number, y: number) => `${Math.round(x * 1000)},${Math.round(y * 1000)}`
const from = new Map<string, string>()
const name = (f: Feature, i: number) => `${f.kind}:${f.name ?? f.type ?? f.road ?? i}${f.zone !== undefined ? `@z${f.zone}` : ''}`
features.forEach((f, i) => {
  const label = name(f, i)
  if (f.centre) from.set(key(f.centre[0], f.centre[1]), label)
  if (f.position) from.set(key(f.position[0], f.position[1]), label)
  if (Array.isArray(f.posts)) for (const p of f.posts) from.set(key(p[0], p[1]), label)
  if (Array.isArray(f.points)) for (const p of f.points) if (!from.has(key(p[0], p[1]))) from.set(key(p[0], p[1]), label)
})
const scatterKinds: Record<string, { written: string; count: number; solid: unknown }> = {}
for (const [kind, k] of Object.entries(scatter.kinds)) {
  for (const p of k.placements) from.set(key(p[0], p[1]), `scatter:${kind}`)
  const low = !!k.solid && !!k.top && k.placements.every((p) => solidHeight(k.solid as never, p[4]) < LOW)
  scatterKinds[kind] = { written: !k.solid ? 'drive-through' : low ? 'ground' : 'solid', count: k.placements.length, solid: k.solid }
}
const where = (s: Solid): [number, number] =>
  s.shape === 'cylinder' ? [s.x, s.y] : s.shape === 'wall' ? [s.points[0][0], s.points[0][1]] : [s.centre[0], s.centre[1]]
const solids = T.solids.map((s) => ({ ...s, from: from.get(key(...where(s))) ?? 'unknown' }))

// The felt ground on a 1 m grid over the island.
const HALF = 620
const N = HALF * 2 + 1
const g = new Float32Array(N * N)
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) g[j * N + i] = T.height(i - HALF, j - HALF)
writeFileSync(join(out, 'ground.f32'), Buffer.from(g.buffer))
writeFileSync(join(out, 'solids.json'), JSON.stringify({
  note: 'docs/collision/solids.ts: the game\'s solids (terrain.ts buildSolids), build axes; ground.f32 is height() on a 1 m grid',
  ground: { origin: [-HALF, -HALF], step: 1, size: [N, N] },
  low: LOW,
  solids,
  movables: T.movables,
  scatterKinds,
}))
const counts: Record<string, number> = {}
for (const s of solids) counts[s.shape] = (counts[s.shape] ?? 0) + 1
console.log(`solids ${solids.length} ${JSON.stringify(counts)}, unlabelled ${solids.filter((s) => s.from === 'unknown').length}, movables ${T.movables.length}`)
