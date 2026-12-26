/**
 * Rough ground (world/wb/roughness.py holds the same function, its sources and its figures): the unevenness of the two
 * loose roads, a sum of fixed waves faded out at junctions, gates, zone features and rocks, and a finer one on every
 * road's gravel or dirt shoulders. Worked out once into a fine grid over (metres along the road, metres left of its
 * middle), so that a tyre's question costs one lookup. Pure numbers, nothing allocated by a query.
 */

import type { Feature } from './terrainTypes.ts'

/** Grid step, m: the shortest wave is 0.5 m. */
const STEP = 0.1

type Wave = [along: number, across: number, amp: number, phase: number]

/** A patch of rough ground: `rows` by `cols` heights from s0 and -reach on, STEP apart. */
export interface Rough { s0: number; s1: number; reach: number; rows: number; cols: number; z: Float32Array }

const step01 = (t: number) => { const c = t < 0 ? 0 : t > 1 ? 1 : t; return c * c * (3 - 2 * c) }

/** Adds the waves over a patch: sin(a + b) = sin a cos b + cos a sin b, so along and across are worked out apart. */
function addWaves(r: Rough, waves: Wave[]): void {
  const sinO = new Float64Array(r.cols), cosO = new Float64Array(r.cols)
  for (const [along, across, amp, phase] of waves) {
    for (let j = 0; j < r.cols; j++) {
      const b = 2 * Math.PI * across * (j * STEP - r.reach)
      sinO[j] = amp * Math.sin(b)
      cosO[j] = amp * Math.cos(b)
    }
    for (let i = 0, k = 0; i < r.rows; i++) {
      const a = 2 * Math.PI * along * (r.s0 + i * STEP) + phase
      const sa = Math.sin(a), ca = Math.cos(a)
      for (let j = 0; j < r.cols; j++, k++) r.z[k] += sa * cosO[j] + ca * sinO[j]
    }
  }
}

/** One patch per stretch of a `roughness` feature with a road of its own; `reach`: the road's half width and shoulder. */
export function roughPatches(f: Feature, reach: number): Rough[] {
  const waves = [...(f.waves as unknown as Wave[]), ...(f.short as unknown as Wave[])]
  const spots = f.spots as unknown as [number, number, number][]
  const fade = Number(f.fade), round = Number(f.spot_fade)
  return (f.stretches as unknown as [number, number][]).map(([s0, s1]) => {
    const rows = Math.ceil((s1 - s0) / STEP) + 2, cols = Math.ceil((2 * reach) / STEP) + 2
    const r: Rough = { s0, s1, reach, rows, cols, z: new Float32Array(rows * cols) }
    addWaves(r, waves)
    for (let i = 0, k = 0; i < rows; i++) {
      const s = s0 + i * STEP
      const along = step01((s - s0) / fade) * step01((s1 - s) / fade)
      for (let j = 0; j < cols; j++, k++) r.z[k] *= along
    }
    for (const [sc, oc, radius] of spots) {
      const far = radius + round
      for (let i = Math.max(0, Math.floor((sc - far - s0) / STEP)); i < rows && s0 + i * STEP < sc + far; i++) {
        for (let j = 0; j < cols; j++) {
          const d = Math.hypot(s0 + i * STEP - sc, j * STEP - reach - oc)
          if (d < far) r.z[i * cols + j] *= step01((d - radius) / round)
        }
      }
    }
    return r
  })
}

/** The patch's height at (s, o), between its grid points; 0 outside it. Without the fade across the shoulder. */
export function roughAt(r: Rough, s: number, o: number): number {
  const fi = (s - r.s0) / STEP, fj = (o + r.reach) / STEP
  if (fi < 0 || fj < 0) return 0
  const i = fi | 0, j = fj | 0
  if (i >= r.rows - 1 || j >= r.cols - 1) return 0
  const u = fi - i, v = fj - j, k = i * r.cols + j, z = r.z
  const a = z[k] + v * (z[k + 1] - z[k]), b = z[k + r.cols] + v * (z[k + r.cols + 1] - z[k + r.cols])
  return a + u * (b - a)
}

/** The loose shoulders' patch: a tile that repeats along the road, across it as wide as `most` (metres from the edge). */
export function gritTile(f: Feature, most: number): Rough {
  const tile = Number(f.tile), rows = Math.round(tile / STEP) + 1, cols = Math.ceil((2 * most) / STEP) + 2
  const r: Rough = { s0: 0, s1: tile, reach: most, rows, cols, z: new Float32Array(rows * cols) }
  addWaves(r, f.short as unknown as Wave[])
  return r
}

const GRIT_ENDS = 5 // m from a road's end over which its shoulders turn rough
const GRIT_SOFT = 0.15 // m in from the shoulder's two edges

/** The shoulder's roughness `e` metres past the carriageway's edge on `side`, at s along a road `length` long. */
export function gritAt(r: Rough, s: number, length: number, side: number, e: number, shoulder: number): number {
  const ends = Math.min(s, length - s) / GRIT_ENDS, edge = Math.min(e, shoulder - e) / GRIT_SOFT
  if (ends <= 0 || edge <= 0) return 0
  return (ends < 1 ? ends : 1) * (edge < 1 ? edge : 1) * roughAt(r, s % r.s1, side * e)
}
