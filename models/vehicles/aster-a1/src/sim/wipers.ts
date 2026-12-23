/**
 * Windscreen wipers: one motor, a crank and a four-bar linkage.
 *
 * The motor turns a worm, the worm turns the worm wheel and its crank round and round, and a
 * connecting rod rocks the driver's spindle to and fro (a crank-rocker). A tandem link, as long as
 * the spindles are apart, makes the passenger's spindle copy it. Everything moves in one plane,
 * at right angles to the spindles; (s, t) are coordinates in that plane, metres.
 */

export type P2 = [number, number]
export type WiperMode = 'off' | 'int' | 'low' | 'high'

export interface Linkage {
  /** Worm wheel and crank centre, and the two spindles. */
  motor: P2
  driver: P2
  passenger: P2
  crank: number
  rod: number
  lever: number
  /** Crank angle where the spindles are at the bottom of their swing, and their angle there. */
  phiPark: number
  thetaPark: number
  wormRatio: number
}

/** Crank revolutions per minute: one revolution is one wipe up and back. */
export const SPEEDS: Record<Exclude<WiperMode, 'off'>, number> = { int: 45, low: 45, high: 65 }
/** Pause between wipes on the intermittent setting, seconds. */
export const INTERVAL = 4

const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI))

/** The driver's spindle angle for a crank angle: the answer nearest previous, so the linkage never
 * jumps to its other way of assembling. Null if the rod cannot reach (it always can here). */
export function rocker(l: Linkage, phi: number, previous = l.thetaPark): number | null {
  const cx = l.motor[0] + l.crank * Math.cos(phi) - l.driver[0]
  const cy = l.motor[1] + l.crank * Math.sin(phi) - l.driver[1]
  const d = Math.hypot(cx, cy)
  const x = (l.lever ** 2 - l.rod ** 2 + d * d) / (2 * d)
  const h2 = l.lever ** 2 - x * x
  if (h2 < 0) return null
  const h = Math.sqrt(h2)
  const ex = cx / d
  const ey = cy / d
  const options = [Math.atan2(ey * x + ex * h, ex * x - ey * h), Math.atan2(ey * x - ex * h, ex * x + ey * h)]
  const best = Math.abs(wrap(options[0] - previous)) <= Math.abs(wrap(options[1] - previous)) ? options[0] : options[1]
  return previous + wrap(best - previous)
}

const at = (centre: P2, angle: number, radius: number): P2 => [centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle)]

/** Every joint of the linkage for a crank angle. */
export function pose(l: Linkage, phi: number, previous?: number) {
  const theta = rocker(l, phi, previous) ?? previous ?? l.thetaPark
  return {
    phi,
    theta,
    /** How far the wipers have swung up from parked, radians. */
    sweep: theta - l.thetaPark,
    pin: at(l.motor, phi, l.crank),
    driverEnd: at(l.driver, theta, l.lever),
    passengerEnd: at(l.passenger, theta, l.lever),
  }
}

/**
 * The motor and its switch. Off, it keeps running until the crank reaches the park position (a cam
 * in the gearbox keeps the motor powered until then), so the blades always stop at the bottom.
 */
export class WiperMotor {
  /** Crank angle past the park position, radians, 0 to 2π. */
  angle = 0
  /** Crank speed, rad/s. */
  speed = 0
  wipes = 0
  /** Seconds left in the intermittent pause. */
  pause = 0
  parked = true

  update(dt: number, mode: WiperMode) {
    let target = 0
    if (mode !== 'off') {
      if (mode === 'int' && this.parked && this.pause > 0) this.pause -= dt
      else target = (SPEEDS[mode] / 60) * 2 * Math.PI
    } else if (!this.parked) {
      target = (SPEEDS.low / 60) * 2 * Math.PI // the park switch runs it home at low speed
    }
    // The motor reaches speed in about a tenth of a second.
    this.speed += (target - this.speed) * Math.min(1, dt / 0.08)
    if (target === 0 && this.parked) this.speed = 0
    if (this.speed < 1e-3) return
    const next = this.angle + this.speed * dt
    if (next >= 2 * Math.PI) {
      // Back at the park position: one wipe done.
      this.wipes++
      if (mode === 'off' || mode === 'int') {
        this.angle = 0
        this.speed = 0
        this.parked = true
        this.pause = mode === 'int' ? INTERVAL : 0
        return
      }
      this.angle = next - 2 * Math.PI
    } else {
      this.angle = next
    }
    this.parked = false
  }
}

/** Reads the linkage the model carries on its Wiper_Assembly node. */
/**
 * A lift table's value at a sweep angle (radians from parked), in straight lines between its steps: how far an arm leans
 * on its hinge, or its blade rocks on its saddle, to keep the rubber on the curved glass (build.py `wiper_lift`).
 */
export function liftAt(lift: { step: number; values: number[] }, sweep: number) {
  const { values } = lift
  if (values.length < 2) return values[0] ?? 0
  const x = Math.max(0, sweep / lift.step)
  const i = Math.min(Math.floor(x), values.length - 2)
  return values[i] + (values[i + 1] - values[i]) * Math.min(1, x - i)
}

export function linkageFrom(json: string) {
  const data = JSON.parse(json) as Linkage & {
    origin: number[]; s: number[]; t: number[]; n: number[]; crankDepth: number; linkDepth: number
  }
  return data
}
