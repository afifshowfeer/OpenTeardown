/**
 * The truck's tyre pressed onto uneven ground: the shared patch model (packages/drive/src/sim/contactPatch.ts, the car's, shared
 * at the join, TRUCK.md phase 5) with the truck's tyre (spec.ts TYRE: radius 0.6 m), the same 7 angles × 3 lines spread over its
 * longer arc and wider tread (TRUCK.md 3.8): lines at ±0.14 m (the car's ±0.075 m scaled by the tread), a deflection table to
 * 0.3 m (the car's 0.2 m). Before the join this was a copy of the car's file with these numbers.
 */

import { tyrePatch } from '@openteardown/drive/sim/contactPatch.ts'
import { TYRE } from '../spec.ts'

export const { ANGLES, SIN, COS, ACROSS, LINES, flatLength, flatPush, flatEnergy, flatDeflection, Pressed, press } =
  tyrePatch(TYRE.radius, [-0.14, 0, 0.14], 0.3)
