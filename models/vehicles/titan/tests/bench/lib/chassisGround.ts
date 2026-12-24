/**
 * Phase 6's bench grounds: flat ground with platforms that rise under chosen wheels (a jack, a block, a step), a tilt table, and a
 * crest to drive over. Each is a `Ground` (aster-a1 src/world/ground.ts) whose figures the bench may change as it runs.
 */

import { ASPHALT, type Ground, type SurfaceGrip } from '../../../../aster-a1/src/world/ground.ts'

/** A platform's footprint (world x and y, m) and its height (m), changed by the bench; edges bevelled over `bevel` m. */
export interface Platform {
  x0: number
  x1: number
  y0: number
  y1: number
  height: number
  bevel: number
}

/** Flat ground at 0 with platforms on it: each rises to its height inside, falling to 0 over its bevel outside. */
export function platformGround(platforms: Platform[], grip: SurfaceGrip = ASPHALT): Ground {
  return {
    height(x: number, y: number) {
      let h = 0
      for (const p of platforms) {
        const dx = Math.max(p.x0 - x, 0, x - p.x1)
        const dy = Math.max(p.y0 - y, 0, y - p.y1)
        const d = Math.max(dx, dy)
        if (d >= p.bevel) continue
        const v = p.height * (1 - d / p.bevel)
        if (v > h) h = v
      }
      return h
    },
    surface: () => grip,
    inSea: () => false,
    solidsNear: () => [],
  }
}

/** A grippy table top (a tilt table's deck has a lip the tyres bear against; here grip stands in for it). provisional */
export const TABLE: SurfaceGrip = { id: 90, name: 'tilt table', peak: 1.4, slide: 1.2, rolling: 0.012 }

/** A tilt table hinged along world Y at x = 0: the ground rises to the west (−x) at `angle` (rad, set by the bench). */
export function tiltTable() {
  const table = { angle: 0 }
  const ground: Ground = {
    height: (x: number) => -x * Math.tan(table.angle),
    surface: () => TABLE,
    inSea: () => false,
    solidsNear: () => [],
  }
  return { table, ground }
}

/** A ridge across world Y at y = `at`: rising at `slope` (rise over run) to `height` m, a flat top `top` m long, and down again. */
export function crest(at: number, height: number, slope: number, top: number): Ground {
  const run = height / slope
  return {
    height(_x: number, y: number) {
      const d = Math.abs(y - at) - top / 2
      if (d <= 0) return height
      if (d >= run) return 0
      return height * (1 - d / run)
    },
    surface: () => ASPHALT,
    inSea: () => false,
    solidsNear: () => [],
  }
}
