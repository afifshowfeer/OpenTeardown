/**
 * The car's tyre: its figures (`TYRE`) and the force model with them. The model itself is shared with the truck at the join
 * (TRUCK.md phase 5): packages/drive/src/sim/tyre.ts, which takes a vehicle's figures. What it was before the join is there,
 * word for word, but for `TYRE.` read from the figures given; these wrappers keep the car's calls as they were.
 */

import {
  loadedGrip as loadedGripOf, slideShare as slideShareOf, tyreForces as tyreForcesOf,
  type Patch, type Slip, type TyreFigures, type TyreForce,
} from '@openteardown/drive/sim/tyre.ts'
import type { SurfaceGrip } from '@openteardown/drive/world/ground.ts'

export {
  isLoose, newTyreForce, slipCurve, slipPeak, tyreGrip,
  type Patch, type Slip, type SlipPeak, type TyreFigures, type TyreForce,
} from '@openteardown/drive/sim/tyre.ts'

/** Tyre data. Illustrative: the car is fictional. */
export const TYRE = {
  radius: 0.31,
  width: 0.195,
  /** Vertical stiffness, N/m, and a little damping, N·s/m. */
  stiffness: 200_000,
  damping: 400,
  /** Squashed past `hard`, m, the sidewall gives back only `rebound` of the spring beyond it coming up (its rubber's loss, a
   *  landing's, decision 5); past `rim` the rim meets the ground through the folded tyre, `rimStiffness` N/m more, also
   *  giving back `rebound`. Standing, a tyre is squashed 1.4-1.7 cm; driving rarely past 4 (task 10 phase 4, *provisional*). */
  hard: 0.04,
  rim: 0.085,
  rimStiffness: 2_000_000,
  rebound: 0.3,
  /** Load at which the surface's μ applies; μ falls 8 % per doubling of load from here. */
  nominalLoad: 3000,
  loadSensitivity: Math.log2(0.92),
  /** The surface's μ as it is, worked out at no less than 200 N (the shared model's `gripShare`, `minLoad`). */
  gripShare: 1,
  minLoad: 200,
  /** Contact patch spring at walking pace: per tyre, N/m and N·s/m, along and across the wheel. */
  patchStiffness: 120_000,
  patchDamping: 5_000,
  /** The patch spring takes over completely below the first speed and not at all above the second, m/s. */
  stickSpeed: 0.3,
  slipSpeed: 0.6,
  /** Distance rolled in which the force reaches 63 % of a new slip's, m: along and across the wheel, on roads and on
   * loose ground, where the stones must first pack together (illustrative). */
  relaxation: { road: { along: 0.15, across: 0.35 }, loose: { along: 0.25, across: 0.5 } },
  /** Below `relaxFrom` m/s more and more of the slip counts at once, all of it at `slipSpeed`: slowly rolling, the
   * carcass would otherwise swing to and fro against the wheel with nothing to damp it. */
  relaxFrom: 8,
  /** Trail of the lateral force behind the contact centre at small slip, m (for the self-aligning torque). */
  trail: 0.035,
}

/** Grip available at a load: the surface's peak μ, less 8 % per doubling of load above nominal. */
export function loadedGrip(mu: number, load: number) {
  return loadedGripOf(mu, load, TYRE)
}

/** How much of the tyre's movement over the ground is sliding: 0 rolling freely, 1 locked, or spinning on the spot. */
export function slideShare(vx: number, vy: number, omega: number) {
  return slideShareOf(vx, vy, omega, TYRE)
}

/** The forces on one of the car's tyres (the shared model's `tyreForces` with `TYRE`). */
export function tyreForces(
  out: TyreForce, load: number, vx: number, vy: number, omega: number, surface: SurfaceGrip, patch: Patch, dt: number,
  slip?: Slip, grip = 1,
): TyreForce {
  return tyreForcesOf(out, load, vx, vy, omega, surface, patch, dt, TYRE, slip, grip)
}

/** `TYRE` is a `TyreFigures`: checked here. */
const _figures: TyreFigures = TYRE
void _figures
