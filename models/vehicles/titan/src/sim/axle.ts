/**
 * The truck's four solid axles (TRUCK.md 3.7): where they sit, what they weigh, and the front axles' springs, dampers and
 * anti-roll bars. The bogie's (axles 3 and 4) are in bogie.ts. No 3D code; nothing here allocates.
 *
 * Each axle is a body with two freedoms against the frame: **heave** h (m, positive in bump: the axle towards the frame) and
 * **roll** φ (rad about the truck's +Z, positive left side up). A point x across the axle (positive left) moves up by
 * h + x·sin φ from its static place. Fore and aft and sideways the axle is held to the frame by the springs' eyes and links,
 * taken as rigid: across the frame's up axis it moves with the frame.
 *
 * Seat forces are those pushing the axle down and the frame up at a seat (a spring in bump pushes them apart: positive), by
 * wheel index (contracts.ts: axle-major, left then right).
 */

import { AXLE_Z, CHASSIS, GEOMETRY, MASS, SUSPENSION, TYRE } from '../spec.ts'
import { AXLES, WHEELS } from './contracts.ts'
import { frontSpring, leafFriction, stopForce, strapForce } from './leafSpring.ts'

/** The axles' figures, front to back. */
export const AXLE = {
  /** Each axle's centre at rest, truck frame: on the centre line, its wheels' centre height (the loaded rolling radius). */
  y: TYRE.rollingRadius,
  z: AXLE_Z,
  /** Unsprung mass (housing, wheels, hubs, brakes, half the springs), kg; roll inertia about its own centre, kg·m². */
  mass: [MASS.unsprung.front, MASS.unsprung.front, MASS.unsprung.rear, MASS.unsprung.rear] as const,
  rollInertia: [MASS.axleRollInertia.front, MASS.axleRollInertia.front, MASS.axleRollInertia.rear, MASS.axleRollInertia.rear] as const,
  /** Wheels' centres either side of the centre line, m. */
  wheelX: GEOMETRY.track / 2,
  /** Spring seats either side of the centre line, m. */
  seatX: [SUSPENSION.frontSeatX, SUSPENSION.frontSeatX, SUSPENSION.rearSeatX, SUSPENSION.rearSeatX] as const,
  damperX: CHASSIS.damperX,
}

/** Side sign of wheel i: +1 left, −1 right. */
export const sideOf = (i: number) => (i & 1 ? -1 : 1)

/** What the springs, stops, dampers and bars do this step (filled by `frontAxle` and bogie.ts `bogie`). */
export interface SeatForces {
  /** At each spring seat (±AXLE.seatX), by wheel index, N: spring, leaf friction, stops, and on the bogie its share of the
   *  trunnion's and the beams' stops. */
  seat: Float64Array
  /** Each front damper (±AXLE.damperX), wheels 0 to 3, N. */
  damper: Float64Array
  /** Each front axle's anti-roll bar: its torque on the axle about +Z, N·m (the frame takes the opposite). */
  bar: Float64Array
  /** Stops touched at each seat: 1 bump, −1 rebound, 0 none (the bogie's trunnion stops count at both its seats). */
  atStop: Int8Array
  /** The bogie, per side (left, right): the trunnion's deflection from static (m, positive in bump) and how far axle 3's end
   *  is above axle 4's against the frame (m). */
  trunnion: Float64Array
  beam: Float64Array
}

export function newSeatForces(): SeatForces {
  return {
    seat: new Float64Array(WHEELS), damper: new Float64Array(4), bar: new Float64Array(2), atStop: new Int8Array(WHEELS),
    trunnion: new Float64Array(2), beam: new Float64Array(2),
  }
}

/** The axles' state the force laws read: heave, its rate, roll, its rate (four each). */
export interface AxleState {
  heave: Float64Array
  heaveRate: Float64Array
  roll: Float64Array
  rollRate: Float64Array
}

/** A seat's deflection from static (m, positive in bump) and its rate, for axle a at x across it. */
export function seatTravel(s: AxleState, a: number, x: number) {
  return s.heave[a] + x * Math.sin(s.roll[a])
}
export function seatRate(s: AxleState, a: number, x: number) {
  return s.heaveRate[a] + x * s.rollRate[a] * Math.cos(s.roll[a])
}

/**
 * Front axle a (0 or 1): each seat's leaf spring (its preload, from `preload` by wheel index, plus its rate), its leaf friction
 * (the spring's give in `give[i]`, i the wheel index), the rubber bump stop and the rebound strap; each damper; the anti-roll
 * bar. Into `out`.
 */
/** The roll stop's torque on front axle a (SUSPENSION.frontRollStop): the seats' stop law at the seat's distance past the limit. */
function rollStop(s: AxleState, a: number, xs: number) {
  const r = s.roll[a], sg = r < 0 ? -1 : 1
  const past = (Math.abs(r) - (SUSPENSION.frontRollStop * Math.PI) / 180) * xs
  return past > 0 ? -sg * stopForce(past, sg * s.rollRate[a] * xs) * xs : 0
}

export function frontAxle(a: number, s: AxleState, preload: Float64Array, give: Float64Array, h: number, out: SeatForces) {
  const xs = AXLE.seatX[a], xd = AXLE.damperX
  const bump = SUSPENSION.frontBump, rebound = SUSPENSION.frontRebound
  const { bump: cb, rebound: cr } = SUSPENSION.frontDamper
  for (let side = 0; side < 2; side++) {
    const i = 2 * a + side
    const sg = side ? -1 : 1
    const d = seatTravel(s, a, sg * xs)
    const v = seatRate(s, a, sg * xs)
    const spring = preload[i] + frontSpring(d)
    let f = spring + leafFriction(give, i, v, h, spring)
    f += stopForce(d - bump, v) - strapForce(-rebound - d, -v)
    out.seat[i] = f
    out.atStop[i] = d > bump ? 1 : d < -rebound ? -1 : 0
    const vd = seatRate(s, a, sg * xd)
    out.damper[i] = vd > 0 ? cb * vd : cr * vd
  }
  out.bar[a] = -SUSPENSION.frontBar * s.roll[a] + rollStop(s, a, xs)
}

/**
 * The front pair with the load-sharing rockers on (spec CHASSIS.frontRocker): on each side the two springs carry one load, set
 * by their seats' mean travel (as the bogie's trunnion), with its leaf friction (the give in `give[side]`); each seat keeps its
 * own bump stop and rebound strap; each damper and bar as `frontAxle`. Into `out`, wheels 0 to 3.
 */
export function frontPair(s: AxleState, preload: Float64Array, give: Float64Array, h: number, out: SeatForces) {
  const xs = AXLE.seatX[0], xd = AXLE.damperX
  const bump = SUSPENSION.frontBump, rebound = SUSPENSION.frontRebound
  const { bump: cb, rebound: cr } = SUSPENSION.frontDamper
  const travel = CHASSIS.frontRocker.travel
  for (let side = 0; side < 2; side++) {
    const sg = side ? -1 : 1
    const s1 = seatTravel(s, 0, sg * xs), s2 = seatTravel(s, 1, sg * xs)
    const v1 = seatRate(s, 0, sg * xs), v2 = seatRate(s, 1, sg * xs)
    const d = (s1 + s2) / 2, vd = (v1 + v2) / 2
    const spring = (preload[side] + preload[2 + side]) / 2 + frontSpring(d)
    const f = spring + leafFriction(give, side, vd, h, spring)
    const tilt = s1 - s2, vt = v1 - v2
    const pair = strapForce(tilt - travel, vt) - strapForce(-travel - tilt, -vt)
    for (let a = 0; a < 2; a++) {
      const i = 2 * a + side
      const si = a ? s2 : s1, vi = a ? v2 : v1
      out.seat[i] = f + (a ? -pair : pair) + stopForce(si - bump, vi) - strapForce(-rebound - si, -vi)
      out.atStop[i] = si > bump ? 1 : si < -rebound ? -1 : 0
      const vdmp = seatRate(s, a, sg * xd)
      out.damper[i] = vdmp > 0 ? cb * vdmp : cr * vdmp
    }
  }
  out.bar[0] = -SUSPENSION.frontBar * s.roll[0] + rollStop(s, 0, xs)
  out.bar[1] = -SUSPENSION.frontBar * s.roll[1] + rollStop(s, 1, xs)
}

/** Count of axles, for loops elsewhere. */
export const AXLE_COUNT = AXLES
