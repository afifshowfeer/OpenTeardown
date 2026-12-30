/**
 * The engine that turns the air conditioning's compressor, as the belt on its crankshaft feels it: the Engine view's own engine
 * (drivetrain.ts) out of gear, held at a speed. When the clutch pulls the compressor in, its drag lands on the crankshaft and
 * the revs dip; the idle control opens the throttle further and catches them, then works off what is left in a few seconds.
 * When the clutch lets go they flare up for a moment. At the higher speeds the driver's foot does the same job by the same rule.
 * Illustrative values: the car is fictional.
 */
import { engineFriction, fullLoadTorque, IDLE_RPM, idleThrottle, J_ENGINE } from './drivetrain.ts'

const RPM = 60 / (2 * Math.PI)
const STARTER = 55 // N·m
const RUNS = 650 // rpm: from here the engine runs by itself
const GRIP = 0.05 // s: the clutch's plate takes hold, and lets go, about this fast
/** How fast the control works off a lasting difference, share of the throttle per rpm and second; it only does so near the speed asked for. */
const LEARN = 0.002
const NEAR = 150 // rpm
const STEP = 1 / 500

export class BeltEngine {
  /** Crankshaft speed, rpm. */
  rpm: number
  /** It runs by itself. Until then the control unit keeps the compressor's clutch open: the starter could not turn both. */
  running: boolean
  /** The throttle, 0 to 1. */
  throttle: number
  /** What the compressor takes from the crankshaft, N·m. */
  drag = 0
  /** How far the revs fell when the compressor last came in, rpm. */
  fall = 0
  /** Where the throttle has to stand for the speed asked for, as the control has learnt it. */
  private open: number
  private hold: number
  private settled = true

  /** The throttle that would hold this speed without the compressor, 0 to 1. */
  get free() {
    return this.hold > 0 ? engineFriction(this.hold) / fullLoadTorque(this.hold) : 0
  }

  constructor(rpm = 0) {
    this.rpm = this.hold = rpm
    this.running = rpm > 0
    this.open = this.throttle = this.free
  }

  /** Runs it for `dt` seconds: held at `hold` rpm (0: switched off), with the compressor taking `power` from the belt, W. */
  update(dt: number, hold: number, power: number) {
    const steps = Math.max(1, Math.ceil(dt / STEP))
    for (let i = 0; i < steps; i++) this.step(dt / steps, hold, power)
  }

  private step(h: number, hold: number, power: number) {
    if (hold !== this.hold) this.settled = false
    this.hold = hold
    this.running = hold > 0 && (this.running || this.rpm > RUNS)

    const drag = this.running ? power / (this.rpm / RPM) : 0
    this.drag += (drag - this.drag) * Math.min(1, h / GRIP)
    if (Math.abs(hold - this.rpm) < 15) this.settled = true
    this.fall = this.settled && drag > 0 ? Math.max(this.fall, hold - this.rpm) : 0

    let torque = -engineFriction(this.rpm) - this.drag
    if (this.running) {
      this.throttle = idleThrottle(this.rpm - hold + IDLE_RPM, this.open)
      if (Math.abs(hold - this.rpm) < NEAR) this.open += LEARN * (hold - this.rpm) * h
      torque += this.throttle * fullLoadTorque(this.rpm)
    } else {
      this.throttle = 0
      if (hold > 0) torque += STARTER
    }
    this.rpm = Math.max(0, this.rpm + (torque / J_ENGINE) * RPM * h)
    if (hold === 0 && this.rpm < 1) this.rpm = 0
  }
}
