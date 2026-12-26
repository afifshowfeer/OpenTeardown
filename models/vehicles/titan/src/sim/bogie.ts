/**
 * The rear bogie (TRUCK.md 3.7): on each side a walking beam (the leaf spring) clamped at its middle to a trunnion on the frame,
 * its ends resting on axle 3's and axle 4's spring seats on that side. No 3D code; nothing here allocates.
 *
 * Per side, with s3 and s4 the two seats' travel from static (axle.ts), the beam has two freedoms, both set by the axles:
 * - the **trunnion's deflection** d = (s3 + s4) / 2: the spring's (progressive past the static, spec SUSPENSION.rearSpring),
 *   with its leaf friction, a rubber bump stop at `rearBump` and a steel rebound stop at `rearRebound`. Its force F_t at the
 *   trunnion goes half to each seat: the beam is pivoted in the middle, so one axle climbing a rock keeps half the load on the
 *   other (the beam keeps load on both, 3.7);
 * - the **beam's tilt**, s3 − s4: free about the trunnion but for the bush's own friction (CHASSIS.beamPivotDamping) and a steel
 *   stop at ±`beamTwist`, a force pair at the two seats.
 * And under the rails over each seat a rubber end stop at `rearEndStop` (an axle end can rise no further: spec SUSPENSION).
 * No dampers: a walking beam's leaves are its damping (leaf friction), as on the real thing. No anti-roll bar: the beams'
 * width does it.
 */

import { CHASSIS, GEOMETRY, SUSPENSION } from '../spec.ts'
import { AXLE, type AxleState, type SeatForces } from './axle.ts'
import { leafFriction, rearSpring, stopForce, strapForce } from './leafSpring.ts'

/** A rear seat's travel from static (m, positive in bump) against the frame's rear half, twisted by `twist` (rad), and its rate. */
export function rearSeatTravel(s: AxleState, a: number, x: number, twist: number) {
  return s.heave[a] + x * Math.sin(s.roll[a] - twist)
}
export function rearSeatRate(s: AxleState, a: number, x: number, twist: number, twistRate: number) {
  return s.heaveRate[a] + x * (s.rollRate[a] - twistRate) * Math.cos(s.roll[a] - twist)
}

/** The beam's length between its two seats, m. */
export const BEAM_LENGTH = GEOMETRY.spacing[2]

/**
 * Both sides' beams: their forces at the four rear seats into `out.seat` (wheels 4 to 7), with `preload[side]` the trunnion's
 * static load and the leaf friction's give in `give[4 + side]`.
 */
export function bogie(s: AxleState, preload: Float64Array, give: Float64Array, h: number, out: SeatForces, twist = 0, twistRate = 0) {
  const xs = AXLE.seatX[2]
  const { rearBump, rearRebound, beamTwist, rearEndStop } = SUSPENSION
  const pivot = CHASSIS.beamPivotDamping / (BEAM_LENGTH * BEAM_LENGTH)
  for (let side = 0; side < 2; side++) {
    const x = side ? -xs : xs
    // Against the frame's rear half, which is twisted by `twist` (rad, chassis.ts) from the front half the axles' roll is against.
    const s3 = rearSeatTravel(s, 2, x, twist), s4 = rearSeatTravel(s, 3, x, twist)
    const v3 = rearSeatRate(s, 2, x, twist, twistRate), v4 = rearSeatRate(s, 3, x, twist, twistRate)
    const d = (s3 + s4) / 2, vd = (v3 + v4) / 2
    const spring = preload[side] + rearSpring(d)
    let ft = spring + leafFriction(give, 4 + side, vd, h, spring)
    ft += stopForce(d - rearBump, vd) - strapForce(-rearRebound - d, -vd)
    // The beam's tilt: its stops and the bush, a pair of forces at the seats (positive on axle 3's).
    const tilt = s3 - s4, vt = v3 - v4
    const pair = strapForce(tilt - beamTwist, vt) - strapForce(-beamTwist - tilt, -vt) + pivot * vt
    const i3 = 4 + side, i4 = 6 + side
    const { bump: cb, rebound: cr } = SUSPENSION.rearDamper
    out.seat[i3] = ft / 2 + pair + stopForce(s3 - rearEndStop, v3) + (v3 > 0 ? cb * v3 : cr * v3)
    out.seat[i4] = ft / 2 - pair + stopForce(s4 - rearEndStop, v4) + (v4 > 0 ? cb * v4 : cr * v4)
    const stop = d > rearBump || s3 > rearEndStop ? 1 : d < -rearRebound ? -1 : 0
    out.atStop[i3] = stop
    out.atStop[i4] = d > rearBump || s4 > rearEndStop ? 1 : d < -rearRebound ? -1 : 0
    out.trunnion[side] = d
    out.beam[side] = tilt
  }
}
