/**
 * Small stones, logs and stumps (world/wb/low_things.py): under LOW high they are ground a tyre climbs and the underbody
 * can hit, not solids. Each is its own drawn shape: the near mesh's height on a grid in its own axes (scatter.json `top`),
 * turned and sized as the placement is. Pure numbers, nothing allocated by a query.
 */

import type { ScatterKind } from './terrainTypes.ts'
import { length2 } from './lengths.ts'

/** wb/low_things.py LOW, m: scattered things whose collision shape is less high than this are ground. */
export const LOW = 0.45

/** A kind's shape at scale 1: `z` metres over its origin, `cols` points along its x by `rows` along its y. */
export interface Top { step: number; u0: number; v0: number; cols: number; rows: number; z: Float32Array; surface: number }

export interface LowThing { x: number; y: number; z: number; ca: number; sa: number; scale: number; top: Top }

/** How tall a kind's collision shape stands over its origin at a scale (an ellipsoid's upper half). */
export function solidHeight(solid: NonNullable<ScatterKind['solid']>, scale: number): number {
  return (solid.shape === 'ellipsoid' ? solid.radii[2] : solid.shape === 'box' ? solid.size[2] : solid.height) * scale
}

export function makeTop(t: NonNullable<ScatterKind['top']>, surface: number): Top {
  return {
    step: t.step, u0: t.origin[0], v0: t.origin[1], cols: t.size[0], rows: t.size[1],
    z: Float32Array.from(t.mm, (mm) => mm / 1000), surface,
  }
}

/** How far from its origin a kind reaches at scale 1, m. */
export function topReach(t: Top): number {
  const u = Math.max(-t.u0, t.u0 + (t.cols - 1) * t.step), v = Math.max(-t.v0, t.v0 + (t.rows - 1) * t.step)
  return length2(u, v)
}

/** The thing's height at (x, y), or -Infinity beside it. */
export function lowThingHeight(k: LowThing, x: number, y: number): number {
  const t = k.top, dx = x - k.x, dy = y - k.y, d = k.scale * t.step
  const fi = (dx * k.ca + dy * k.sa) / d - t.u0 / t.step
  if (fi < 0 || fi >= t.cols - 1) return -Infinity
  const fj = (dy * k.ca - dx * k.sa) / d - t.v0 / t.step
  if (fj < 0 || fj >= t.rows - 1) return -Infinity
  const i = fi | 0, j = fj | 0, u = fi - i, v = fj - j, n = j * t.cols + i, z = t.z
  const a = z[n] + u * (z[n + 1] - z[n]), b = z[n + t.cols] + u * (z[n + t.cols + 1] - z[n + t.cols])
  return k.z + k.scale * (a + v * (b - a))
}
