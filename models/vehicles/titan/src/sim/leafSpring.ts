/**
 * Leaf springs, their friction and their stops (TRUCK.md 2.6 and 3.7): the force a spring seat feels at a deflection. No 3D
 * code; nothing here allocates.
 *
 * Sign: a seat's deflection s is positive in bump (the axle towards the frame) from its static place, empty; every force here
 * is the one pushing the axle down and the frame up at the seat (a spring in bump pushes them apart: positive).
 *
 * - **The spring:** a preload (the static load, so s = 0 at rest empty) plus its rate: the front's linear, the bogie's
 *   progressive past the static (rate × (1 + `rearProgressive` × s)).
 * - **Leaf friction:** the leaves rub on each other with about 5 % of the spring's load. As Coulomb friction smoothed over 2 mm
 *   of travel (spec SUSPENSION.leafFrictionSmooth): the seat first gives elastically, up to 2 mm, then slides at the full
 *   friction; while it holds, the give is damped too (`leafFrictionTime`). A state per spring (its give, m) holds where it
 *   stands, so a spring at rest holds its place, and friction
 *   damps a small bump with a fixed loss per cycle, not one in proportion to speed as a damper does (bench: chassis).
 * - **Rubber stops** (the front seats' bump stops, the bogie's end stops under the rails, the trunnion's bump): zero at contact,
 *   stiffening fast, damped once pressed (spec CHASSIS.stop).
 * - **Steel straps and stops** (the front's rebound straps, the trunnion's rebound, the walking beams' stops): stiff and damped,
 *   pushing only (spec CHASSIS.strap).
 */

import { CHASSIS, SUSPENSION } from '../spec.ts'

/** Force of a rubber stop pressed by p metres, pressing at `rate` m/s (zero at contact, stiffening fast, damped). */
export function stopForce(p: number, rate = 0) {
  if (p <= 0) return 0
  const { k1, d1, k2, d2, damping } = CHASSIS.stop
  let f: number
  if (p < d1) f = (k1 / d1) * p * p * 0.5
  else {
    const f1 = k1 * d1 * 0.5
    if (p < d2) {
      const q = p - d1
      f = f1 + k1 * q + ((k2 - k1) / (d2 - d1)) * q * q * 0.5
    } else f = f1 + k1 * (d2 - d1) + (k2 - k1) * (d2 - d1) * 0.5 + k2 * (p - d2)
  }
  f += damping * rate * Math.min(1, p / d1)
  return f > 0 ? f : 0
}

/** Force of a steel strap or stop taken up by p metres, at `rate` m/s (pushing only). */
export function strapForce(p: number, rate = 0) {
  if (p <= 0) return 0
  const f = CHASSIS.strap.stiffness * p + CHASSIS.strap.damping * rate
  return f > 0 ? f : 0
}

/** A front leaf spring's force above its preload at deflection s, N. */
export function frontSpring(s: number) {
  return SUSPENSION.frontSpring * s
}

/** The bogie's spring at the trunnion, above its preload at deflection d, N: progressive past the static. */
export function rearSpring(d: number) {
  const k = SUSPENSION.rearSpring
  return d > 0 ? k * (d + 0.5 * SUSPENSION.rearProgressive * d * d) : k * d
}

/** The bogie's spring rate at deflection d, N/m. */
export function rearRate(d: number) {
  return SUSPENSION.rearSpring * (1 + SUSPENSION.rearProgressive * Math.max(0, d))
}

/**
 * Leaf friction: the spring's give `give[i]` (m) is moved by the seat's travel `v·h` and held within the smoothing length,
 * and the friction is its share of `load` (the spring's own force, N, ≥ 0) in proportion to it. Returns the force on the seat,
 * N (positive pushing the axle down: it resists bump).
 */
export function leafFriction(give: Float64Array, i: number, v: number, h: number, load: number) {
  const smooth = SUSPENSION.leafFrictionSmooth
  const most = SUSPENSION.leafFriction * (load > 0 ? load : 0)
  let z = give[i] + v * h
  let f: number
  if (z >= smooth) { z = smooth; f = most }
  else if (z <= -smooth) { z = -smooth; f = -most }
  else {
    // Holding: the give's spring, damped (SUSPENSION.leafFrictionTime), never past the friction itself.
    f = most * (z / smooth) + ((most * SUSPENSION.leafFrictionTime) / smooth) * v
    f = f > most ? most : f < -most ? -most : f
  }
  give[i] = z
  return f
}
