/**
 * The truck's tyre (TRUCK.md 2.7 and 3.8): the shared tyre force model (packages/drive/src/sim/tyre.ts, the car's, made to
 * take a vehicle's figures at the join, TRUCK.md phase 5) given the 14.00R20's numbers. No 3D code; nothing here allocates,
 * so it runs in the physics step.
 *
 * What differs from the car, all from spec.ts TYRE:
 * - grip: the surface's peak and sliding grip × `gripShare` (0.8 on asphalt, as heavy tyres grip less), falling 8 % per doubling
 *   of load from `nominalLoad` (24 kN, a front wheel's static load), worked out at no less than 1 kN;
 * - the radius in the slip and the wheel's torque is the loaded rolling radius (0.58 m), as the driveline, brakes and gearbox
 *   use it; the contact patch (tyrePatch.ts) presses the unloaded 0.6 m circle;
 * - relaxation lengths, the walking-pace patch spring, the self-aligning trail (*provisional*: 0.07 m, twice the car's);
 * - rolling resistance (here, the truck's own): `rollingShare` of the surface's (0.006 on asphalt); on loose ground the
 *   sinking part grows with load from the truck's nominal load, as the car's grows from its own.
 *
 * Before the join this was a copy of the car's model; the only arithmetic that differed was `Math.hypot` where the car has
 * `length2` (in the sliding share and the patch spring's limit), so the truck moved by rounding when it took the shared code.
 */

import {
  isLoose, loadedGrip as loadedGripOf, slideShare as slideShareOf, tyreForces,
  type Patch, type Slip, type TyreFigures, type TyreForce,
} from '@openteardown/drive/sim/tyre.ts'
import type { SurfaceGrip } from '@openteardown/drive/world/ground.ts'
import { TYRE } from '../spec.ts'

export { isLoose, newTyreForce, type Patch, type Slip, type TyreForce } from '@openteardown/drive/sim/tyre.ts'
export { looseSlide, patchyGrip } from '@openteardown/drive/sim/looseGround.ts'

/** The tyre's figures the force model uses (spec.ts TYRE, plus the car's speeds where the truck's are the same). */
export const TRUCK_TYRE: TyreFigures & { rollingShare: number } = {
  /** Loaded rolling radius, m: slip and the wheel's torque. */
  radius: TYRE.rollingRadius,
  nominalLoad: TYRE.nominalLoad,
  loadSensitivity: TYRE.loadSensitivity,
  gripShare: TYRE.gripShare,
  /** The least load the grip is worked out at, N. */
  minLoad: 1000,
  patchStiffness: TYRE.patchStiffness,
  patchDamping: TYRE.patchDamping,
  /** As the car's: the patch spring takes over completely below the first speed and not at all above the second, m/s. */
  stickSpeed: 0.3,
  slipSpeed: 0.6,
  relaxation: TYRE.relaxation,
  /** As the car's: below this more and more of the slip counts at once, m/s. */
  relaxFrom: 8,
  /** Trail of the lateral force behind the contact centre at small slip, m (readout only). provisional */
  trail: 0.07,
  rollingShare: TYRE.rollingShare,
}

/** Grip available at a load: the surface's peak μ × the truck's share, less 8 % per doubling of load above nominal. */
export function loadedGrip(mu: number, load: number) {
  return loadedGripOf(mu, load, TRUCK_TYRE)
}

/** How much of a tyre's movement over the ground is sliding: 0 rolling freely, 1 locked, or spinning on the spot. */
export function slideShare(vx: number, vy: number, omega: number) {
  return slideShareOf(vx, vy, omega, TRUCK_TYRE)
}

// ---------------------------------------------------------------------------------------------------------------------
// The truck's rolling resistance (on the car's loose-ground figures)
// ---------------------------------------------------------------------------------------------------------------------

/** The car's LOOSE_GROUND figures the rolling resistance uses, but for the truck's own rolling and nominal load. */
const LOOSE = {
  /** The tyre's own rolling resistance on a hard road: the share of the car's 0.012 (TYRE.rollingShare). */
  tyreRolling: 0.012 * TYRE.rollingShare,
  /** The car's figure for its own tyre: the surfaces' rolling coefficients are written for it. */
  carTyreRolling: 0.012,
  loadPower: 1 / 3,
  /** Sinking against load counts from the truck's nominal load (the car's counts from its own, 3 kN). provisional */
  nominalLoad: TYRE.nominalLoad,
  slipSinkage: 1.5,
}

/** Rolling resistance coefficient on any surface at a load (N) and a slip (0 rolling, 1 locked or spinning). */
export function rollingCoefficient(surface: SurfaceGrip, load: number, slip: number): number {
  if (!isLoose(surface)) return surface.rolling * TRUCK_TYRE.rollingShare
  const L = LOOSE
  const sink = Math.pow(Math.max(load, 1000) / L.nominalLoad, L.loadPower) * (1 + L.slipSinkage * (slip > 1 ? 1 : slip))
  return L.tyreRolling + Math.max(0, surface.rolling - L.carTyreRolling) * sink
}

/**
 * The forces on one tyre (the shared `tyreForces` with the truck's figures). `vx`, `vy`: the contact patch's velocity along and
 * across the wheel, m/s; `omega`: wheel speed, rad/s; `load`: Fz, N. The patch spring's stretch and the slip taken up are
 * advanced by `dt` (pass 0 to only evaluate). `grip`: how well this very spot grips (1 = as the surface says).
 */
export function truckTyreForces(
  out: TyreForce, load: number, vx: number, vy: number, omega: number, surface: SurfaceGrip, patch: Patch, dt: number,
  slip?: Slip, grip = 1,
): TyreForce {
  return tyreForces(out, load, vx, vy, omega, surface, patch, dt, TRUCK_TYRE, slip, grip)
}
