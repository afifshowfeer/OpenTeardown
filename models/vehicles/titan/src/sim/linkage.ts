/**
 * The steering linkage as the drawing needs it (task 13 phase 1): where the pitman arm, the relay lever and the four steered
 * knuckles stand so that every link reaches both its ball joints.
 *
 * - **The road wheels** are the physics' (steering.ts `wheelAngles`): a tie rod cannot follow that law exactly, so its misfit
 *   is shared between its two wheels, which are drawn up to 0.4° from where they are felt.
 * - **The arms** stand where the drag links, whose lengths are fixed, reach the left wheels' ball joints, wherever each axle is.
 * - **The relay link** joins the two arms and is drawn as long as they are apart (`relayLength`). A real one is rigid and turns
 *   the second axle's wheels a little as the axles rise and fall (bump steer); the physics has none, so the drawing gives that
 *   to the link instead: up to 2 cm in 1.5 m at the very ends of the axles' travel, 5 mm with them level (tests/linkage.test.ts).
 *
 * No 3D code; nothing here allocates once made. blender/build.py `linkage` is the same, for the clearance check.
 * Truck frame: X left, Y up, Z forward, m; angles in radians, the knuckles' about Y (positive: front to the left), the pitman
 * arm's and relay lever's about X.
 */

import { AXLE_Z, CHASSIS, LINKAGE, TYRE } from '../spec.ts'

const KP = CHASSIS.kingpinX
/** The knuckles' centres stand at the wheels' centre height. */
const HUB_Y = TYRE.rollingRadius
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** The angle nearest `near` with p·cos t + q·sin t = r (the nearest approach, if it cannot be met). */
function angleFor(p: number, q: number, r: number, near: number): number {
  const mid = Math.atan2(q, p), h = Math.hypot(p, q)
  const half = Math.acos(Math.max(-1, Math.min(1, r / h)))
  const a = wrapPi(mid + half - near), b = wrapPi(mid - half - near)
  return near + (Math.abs(a) < Math.abs(b) ? a : b)
}
const wrapPi = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI))

/**
 * An arm turning about the X axis (`pivot`), its end at `end` at rest: the angle nearest `near` that puts its end at `length`
 * from (x, y, z).
 */
function swing(pivot: readonly number[], end: readonly number[], x: number, y: number, z: number, length: number, near: number) {
  const ax = end[0] - pivot[0], ay = end[1] - pivot[1], az = end[2] - pivot[2]
  const wx = pivot[0] - x, wy = pivot[1] - y, wz = pivot[2] - z
  const r = (length * length - (wx * wx + wy * wy + wz * wz) - (ax * ax + ay * ay + az * az)) / 2 - wx * ax
  return angleFor(wy * ay + wz * az, wz * ay - wy * az, r, near)
}

/** The links' lengths, from the joints at rest, m. */
export const LINK_LENGTH = {
  drag: [dist(LINKAGE.pitmanDrag, LINKAGE.dragBall[0]), dist(LINKAGE.relayDrag, LINKAGE.dragBall[1])],
  relay: dist(LINKAGE.pitmanRelay, LINKAGE.relayIn),
  tie: [2 * LINKAGE.tieBall[0][0], 2 * LINKAGE.tieBall[1][0]],
}

export class SteeringLinkage {
  /** The pitman arm's and the relay lever's angles about X, from rest. */
  pitman = 0
  relay = 0
  /** How long the relay link is drawn, m (LINK_LENGTH.relay at rest). */
  relayLength = LINK_LENGTH.relay
  /** The knuckles as drawn, about their kingpins: 1L, 1R, 2L, 2R. */
  readonly knuckle = new Float64Array(4)

  /**
   * Solves it for the felt wheel angles (`wheelAngles`' first four) and each front axle's heave, m, and roll, rad (left side up
   * positive, about the axle's centre).
   */
  solve(felt: ArrayLike<number>, heave1 = 0, roll1 = 0, heave2 = 0, roll2 = 0) {
    this.pitman = this.axle(0, LINKAGE.pitman, LINKAGE.pitmanDrag, felt, heave1, roll1)
    this.relay = this.axle(1, LINKAGE.relay, LINKAGE.relayDrag, felt, heave2, roll2)
    const p = LINKAGE.pitman, u = LINKAGE.pitmanRelay, r = LINKAGE.relay, v = LINKAGE.relayIn
    this.relayLength = Math.hypot(u[0] - v[0], turnedY(p, u, this.pitman) - turnedY(r, v, this.relay),
      turnedZ(p, u, this.pitman) - turnedZ(r, v, this.relay))
  }

  /** Axle k's two knuckles; returns the angle of the arm that its drag link hangs from. */
  private axle(k: 0 | 1, pivot: readonly number[], end: readonly number[], felt: ArrayLike<number>, heave: number, roll: number) {
    let e = 0
    for (let i = 0; i < 12; i++) e -= (this.right(k, felt[2 * k] + e) - (felt[2 * k + 1] - e)) / 2
    const left = felt[2 * k] + e
    this.knuckle[2 * k] = left
    this.knuckle[2 * k + 1] = this.right(k, left)
    // The left ball joint: turned about the kingpin, then with the axle's roll and heave.
    const b = LINKAGE.dragBall[k], ax = b[0] - KP, y = b[1] - HUB_Y, az = b[2] - AXLE_Z[k]
    const c = Math.cos(left), s = Math.sin(left), x = KP + ax * c + az * s
    const cr = Math.cos(roll), sr = Math.sin(roll)
    return swing(pivot, end, x * cr - y * sr, HUB_Y + heave + x * sr + y * cr, AXLE_Z[k] - ax * s + az * c, LINK_LENGTH.drag[k], 0)
  }

  /** Axle k's right wheel, for its left at `left`: the tie rod between them, in the axle's own frame. */
  private right(k: 0 | 1, left: number) {
    const b = LINKAGE.tieBall[k], ax = b[0] - KP, az = b[2] - AXLE_Z[k]
    const c = Math.cos(left), s = Math.sin(left)
    // The right arm (−ax, az from its kingpin) turned about Y so that its end is the rod's length from the left ball.
    const wx = -2 * KP - ax * c - az * s, wz = ax * s - az * c, length = LINK_LENGTH.tie[k]
    const r = (length * length - (wx * wx + wz * wz) - (ax * ax + az * az)) / 2
    return angleFor(-wx * ax + wz * az, wx * az + wz * ax, r, left)
  }
}

/** Where an arm's end stands, turned by `t` about X through `pivot`: its height and its place along the truck. */
const turnedY = (pivot: readonly number[], end: readonly number[], t: number) =>
  pivot[1] + (end[1] - pivot[1]) * Math.cos(t) - (end[2] - pivot[2]) * Math.sin(t)
const turnedZ = (pivot: readonly number[], end: readonly number[], t: number) =>
  pivot[2] + (end[1] - pivot[1]) * Math.sin(t) + (end[2] - pivot[2]) * Math.cos(t)
