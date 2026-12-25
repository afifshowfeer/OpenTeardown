/**
 * Phase 7's bench grounds for the whole truck: a plane sloping along world Y (up towards +Y at `grade`, rise over run), with
 * a split surface (one side of x = 0 on ice) if asked. Each is a `Ground` (aster-a1 src/world/ground.ts).
 */

import { ASPHALT, type Ground, type SurfaceGrip } from '../../../../aster-a1/src/world/ground.ts'

/** Ice, as phase 3's and 4's split surfaces have it: a tenth of asphalt's grip. */
export const ICE: SurfaceGrip = { id: 91, name: 'ice', peak: 0.1, slide: 0.08, rolling: 0.012 }

/** A plane rising towards +Y at `grade` (0.1 is 10 %); `split`: the side x < 0 on `low` grip (a truck facing +Y has it on its left). */
export function slopeGround(grade: number, split = false, low: SurfaceGrip = ICE, grip: SurfaceGrip = ASPHALT): Ground {
  return {
    height: (_x: number, y: number) => grade * y,
    surface: (x: number) => (split && x < 0 ? low : grip),
    inSea: () => false,
    solidsNear: () => [],
  }
}

/** Heading along +Y (uphill) and −Y (downhill), radians from +X. */
export const UPHILL = Math.PI / 2
export const DOWNHILL = -Math.PI / 2
