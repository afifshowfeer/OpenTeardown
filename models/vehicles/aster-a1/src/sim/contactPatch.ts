/**
 * The car's tyre pressed onto uneven ground (TEST_DRIVE 4.2): the shared patch model (packages/drive/src/sim/contactPatch.ts,
 * written for the car, shared at the join, TRUCK.md phase 5) with the car's tyre: its radius, three lines across the tread at
 * ±7.5 cm, a deflection table to 0.2 m.
 */

import { tyrePatch } from '@openteardown/drive/sim/contactPatch.ts'
import { TYRE } from './tyre.ts'

export const { ANGLES, SIN, COS, ACROSS, LINES, flatLength, flatPush, flatEnergy, flatDeflection, Pressed, press } =
  tyrePatch(TYRE.radius, [-0.075, 0, 0.075], 0.2)
