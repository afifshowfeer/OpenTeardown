/** The on-screen wheel's turn and the phone's tilt, as steering (moved here from the A1's testDriveLogic.ts, task 13 phase 8). No browser code. */

const TAU = 2 * Math.PI
const wrapAngle = (a: number) => a - TAU * Math.floor((a + Math.PI) / TAU)

/** The on-screen wheel: lock to lock, degrees (a real car's is about this). */
export const WHEEL_LOCK = 900

/** Tilt steering: full lock at this tilt (rad), nothing inside the dead zone (rad), and the smoothing per second. */
export const TILT = { full: (40 * Math.PI) / 180, deadzone: (2 * Math.PI) / 180, smooth: 12 }

/**
 * How far a phone held like a steering wheel is turned, rad, positive anticlockwise (to the left), from the
 * device's acceleration including gravity (`x`, `y` in its portrait frame, the reaction to gravity, so up when
 * still) and the screen's orientation angle (deg: 0 portrait, 90 or 270 landscape). The angle is that of "up" in the
 * screen's plane, so it does not change as the phone is leaned back or forward.
 */
export function tiltAngle(x: number, y: number, screenAngle: number) {
  const a = (screenAngle * Math.PI) / 180
  const sx = x * Math.cos(a) - y * Math.sin(a)
  const sy = x * Math.sin(a) + y * Math.cos(a)
  return Math.atan2(sx, sy)
}

/** The steering (−1 full right to 1 full left) for a tilt `angle` from where the player centred it. */
export function tiltSteer(angle: number, centre: number) {
  const d = wrapAngle(angle - centre)
  const past = Math.abs(d) - TILT.deadzone
  if (past <= 0) return 0
  return Math.sign(d) * Math.min(1, past / (TILT.full - TILT.deadzone))
}
