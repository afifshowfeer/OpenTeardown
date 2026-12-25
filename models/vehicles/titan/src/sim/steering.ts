/**
 * Twin-steer steering (TRUCK.md 2.6 and 3.7): the handwheel turns the steering box, the drag link turns axle 1's knuckle, a
 * relay lever and a second drag link turn axle 2's by less. No 3D code; nothing here allocates.
 *
 * - **The handwheel** goes where the driver wants it (`Controls.steer`, −1 full right to 1 full left, 2.75 turns each way), but no
 *   faster than the power steering's pump lets it at the engine's speed (hydraulics.ts): a little slower at idle, slow and heavy
 *   with the engine stopped. The assist's force is not felt (no force feedback).
 * - **The wheels:** axle 1's inside wheel turns in proportion to the handwheel, to 45° at full lock; every steered wheel then
 *   aims at one turning centre level with the bogie's middle (Ackermann about it, through the kingpins at ±1.0 m), so the
 *   inside wheels turn more than the outside and axle 2 less than axle 1 (34.6° inside at full lock). The bogie's axles are not
 *   steered: about that centre their tyres scrub, as a real tandem's do.
 * - The same law draws them: blender/build.py `steer_angles`, so drawn = felt (tests/chassis.test.ts compares the two).
 *
 * Angles are about each knuckle's kingpin, radians, positive turning the wheel's front to the truck's left. Wheel order as
 * contracts.ts (axle-major, left then right).
 */

import { AXLE_Z, CHASSIS, GEOMETRY, STEERING } from '../spec.ts'
import { WHEELS } from './contracts.ts'

/** Handwheel turns from the middle to full lock either way. */
export const LOCK_TURNS = STEERING.turnsLockToLock / 2
const INNER = (STEERING.innerLock[0] * Math.PI) / 180
const KP = CHASSIS.kingpinX
/** Each steered axle's distance ahead of the turning centre's line (the bogie's middle), m. */
const BASE = [AXLE_Z[0] - GEOMETRY.bogieZ, AXLE_Z[1] - GEOMETRY.bogieZ]

/**
 * Each wheel's angle for a steering position `sigma` (−1 full right lock to 1 full left lock: the handwheel over LOCK_TURNS),
 * into `out` (eight, the bogie's 0). Returns the turning centre's distance from the centre line, m (Infinity straight ahead;
 * positive to the left).
 */
export function wheelAngles(sigma: number, out: Float64Array): number {
  for (let i = 0; i < WHEELS; i++) out[i] = 0
  const a = Math.abs(sigma)
  if (a < 1e-9) return Infinity
  const d1 = Math.min(1, a) * INNER
  const r = BASE[0] / Math.tan(d1) + KP
  const sign = sigma > 0 ? 1 : -1
  for (let k = 0; k < 2; k++) {
    const inner = Math.atan(BASE[k] / (r - KP))
    const outer = Math.atan(BASE[k] / (r + KP))
    // Turning left, the left wheel is inside.
    out[2 * k] = sign * (sigma > 0 ? inner : outer)
    out[2 * k + 1] = sign * (sigma > 0 ? outer : inner)
  }
  return sign * r
}

/**
 * The handwheel, turns from the middle (positive to the left), moved towards `want` (−1..1 of full lock) by one step of h,
 * no faster than the pump allows (`rate`, turns a second: hydraulics.ts `turnRate`). Returns the new position.
 */
export function moveHandwheel(turns: number, want: number, h: number, rate = STEERING.maxTurnsPerSecond): number {
  const target = Math.max(-1, Math.min(1, want)) * LOCK_TURNS
  const most = rate * h
  const d = target - turns
  return turns + (d > most ? most : d < -most ? -most : d)
}
