/**
 * The bench the truck's working views run on (TRUCK.md phase 11): the whole truck, the same modules and numbers as the test
 * drive, on a ground of its own. The views draw only the part they are about (the gearbox on its stand, the driveline on
 * rollers, the air and brakes, the axles over a ramp); underneath, the truck drives as it does on the island, so a gear that
 * grinds in the view grinds on the road.
 *
 * - **Rollers** (the Driveline view): an endless flat road whose grip is set wheel by wheel. The road under a wheel is the
 *   rollers under it: the model stays put and the rollers turn at the truck's speed, the wheels at their own.
 * - **Courses** (the Suspension view): a ramp under the left wheels, or a twist ramp (mounds left and right in turn), repeating
 *   every `COURSE.period` m, so the truck can crawl over them for as long as you like.
 *
 * The truck faces north (+Y) from (0, `START_Y`): its left is west (−X). No 3D code, no React.
 */

import { StepBudget } from '@openteardown/drive/sim/stepBudget.ts'
import { ASPHALT, type Ground, type Solid, type SurfaceGrip } from '@openteardown/drive/world/ground.ts'
import { Assist } from './assists.ts'
import { BODY_STEP, CONTROL_KEYS, newControls, WHEELS } from './contracts.ts'
import { Driver, stepsFor } from './driveHand.ts'
import { gearNews } from './gearbox.ts'
import { runLamps } from './lamps.ts'
import { Truck } from './truck.ts'
import type { SoundEvents } from './truckSound.ts'

export type Course = 'flat' | 'ramp' | 'twist'

/** The courses, m. *Provisional:* sized for the truck's 6.2 m wheelbase and its articulation (TRUCK.md phase 6 notes). */
export const COURSE = {
  period: 40,
  /** The ramp under the left wheels: up from `up` to `top`, level to `down`, back down by `end`; `height` at the top. */
  ramp: { up: 8, top: 14, down: 22, end: 28, height: 0.4 },
  /** The twist ramp: mounds of `height`, left and right in turn, one each `wave` m, between `from` and `to`. */
  twist: { from: 6, to: 33, wave: 9, height: 0.3 },
  /** Across the middle, the two sides' heights meet over this half width (no step under the frame). */
  blend: 0.4,
}

export const START_Y = 2
const HEADING = Math.PI / 2
const NO_SOLIDS: Solid[] = []

/** Frames this long at most are stepped in one go (a stalled tab must not run the truck for seconds). */
const MOST_STEPS = 100
/** A truck that is there for its lamps only: this long after the last thing that moved, s, nothing else of it is run any more. */
const STILL_AFTER = 3

const smooth = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))

/** The left side's ramp height at `u` m along the period. */
function rampAt(u: number) {
  const r = COURSE.ramp
  if (u <= r.up || u >= r.end) return 0
  if (u < r.top) return r.height * smooth((u - r.up) / (r.top - r.up))
  if (u <= r.down) return r.height
  return r.height * smooth((r.end - u) / (r.end - r.down))
}

/** The twist ramp's height on the left (side 1) or the right (−1) at `u`. */
function twistAt(u: number, side: number) {
  const w = COURSE.twist
  if (u <= w.from || u >= w.to) return 0
  const s = Math.sin((2 * Math.PI * (u - w.from)) / w.wave) * side
  return s > 0 ? w.height * s : 0
}

/** The course's height at (x, y), world: x < 0 is the truck's left. */
export function courseHeight(course: Course, x: number, y: number) {
  if (course === 'flat') return 0
  const u = ((y % COURSE.period) + COURSE.period) % COURSE.period
  const left = course === 'ramp' ? rampAt(u) : twistAt(u, 1)
  const right = course === 'ramp' ? 0 : twistAt(u, -1)
  const k = smooth((COURSE.blend - x) / (2 * COURSE.blend))
  return right + (left - right) * k
}

/** The bench's ground: a course, and a grip for each wheel (the rollers). */
export class BenchGround implements Ground {
  course: Course = 'flat'
  /** Each wheel's road, asphalt times its grip (1 dry; 0.1 ice). */
  readonly grips: SurfaceGrip[] = Array.from({ length: WHEELS }, () => ({ ...ASPHALT }))
  private contact: Float64Array | null = null

  /** The chassis writes a wheel's contact point just before it asks for the surface there: so the nearest is that wheel. */
  bind(truck: Truck) {
    this.contact = truck.chassis.contactPoint
  }

  setGrip(i: number, k: number) {
    const g = this.grips[i]
    g.peak = ASPHALT.peak * k
    g.slide = ASPHALT.slide * k
  }

  grip(i: number) {
    return this.grips[i].peak / ASPHALT.peak
  }

  height(x: number, y: number) {
    return courseHeight(this.course, x, y)
  }

  surface(x: number, y: number): SurfaceGrip {
    const c = this.contact
    if (!c) return ASPHALT
    let best = 0, d = Infinity
    for (let i = 0; i < WHEELS; i++) {
      const dx = c[3 * i] - x, dy = c[3 * i + 1] - y
      const e = dx * dx + dy * dy
      if (e < d) { d = e; best = i }
    }
    return this.grips[best]
  }

  inSea() {
    return false
  }

  solidsNear() {
    return NO_SOLIDS
  }
}

/** How a view starts its truck. */
export interface BenchSetup {
  assist: number
  /** Gear 1 to 18, −1 to −4, 0 neutral. */
  gear?: number
  kmh?: number
  parked?: boolean
  running?: boolean
  course?: Course
  ballast?: number
  guards?: boolean
  startCold?: boolean
  frontDrive?: number
  /** It stands there for its lamps (the Lights view): once nothing else moves, only they are run. */
  lampsOnly?: boolean
}

/**
 * One view's truck and driver. Stepped by the view's rig once a frame with the simulated time (slow motion slows the truck,
 * as the test drive's does); the driver's controls are written once a frame, as the test drive's store does.
 */
export class Bench {
  truck!: Truck
  driver!: Driver
  readonly ground = new BenchGround()
  /** Where the truck's frame stood at the start, world (the drawing's anchor). */
  readonly start0 = new Float64Array(3)
  setup!: BenchSetup
  private readonly carry = { t: 0 }
  /** How fast the handwheel turned over the last frame, turns a second (positive to the left). */
  handRate = 0
  /** Each part's last event since `takeEvents` (0 none): the views' words come from these, as the test drive's do. */
  readonly events = { gear: 0, air: 0, brake: 0, drive: 0, engine: 0 }
  /** The mechanisms' sounds, gathered after each step for a view that plays them (the Engine view), or null. */
  sounds: SoundEvents | null = null
  /** How much of the time asked for the last `step` let go, s: a computer too slow for it sees the truck slow down (stepBudget.ts). */
  letGo = 0
  private readonly budget = new StepBudget()
  /** With `lampsOnly`: how long nothing has moved, s, and the controls as they were. */
  private still = 0
  private readonly before = newControls()

  constructor(setup: BenchSetup) {
    this.start(setup)
  }

  /** A new truck for `setup` (the grips are kept). */
  start(setup: BenchSetup) {
    this.setup = setup
    this.truck = new Truck({ ballast: setup.ballast ?? 0, guards: setup.guards ?? true, startCold: setup.startCold ?? false })
    this.ground.course = setup.course ?? 'flat'
    this.ground.bind(this.truck)
    this.truck.reset(this.ground, 0, START_Y, HEADING, {
      gear: setup.gear ?? 0, kmh: setup.kmh ?? 0, running: setup.running ?? true, parked: setup.parked ?? true,
      assist: setup.assist, frontDrive: setup.frontDrive ?? 0,
    })
    this.driver = new Driver(setup.assist)
    this.driver.takeFrom(this.truck)
    this.start0.set(this.truck.chassis.pos)
    this.carry.t = 0
    this.handRate = 0
    this.still = 0
    this.sounds?.reset(this.truck)
  }

  /** Runs `seconds` of simulated time (whole body steps, the rest carried) in a frame of `frame` seconds; the number of steps. */
  step(seconds: number, frame = seconds) {
    const t = this.truck
    const wanted = Math.min(MOST_STEPS, stepsFor(seconds, this.carry))
    this.letGo = 0
    if (wanted === 0) return 0
    const n = this.still > STILL_AFTER ? wanted : this.budget.allow(wanted, frame)
    this.letGo = (wanted - n) * BODY_STEP
    this.driver.write(n * BODY_STEP, t, t.controls)
    if (this.setup.lampsOnly) {
      this.still = this.moving() ? 0 : this.still + n * BODY_STEP
      if (this.still > STILL_AFTER) {
        runLamps(t, n * BODY_STEP)
        this.handRate = 0
        return n
      }
    }
    const e = this.events, hand = t.chassis.handwheel
    for (let k = 0; k < n; k++) {
      t.step(this.ground)
      this.sounds?.take(t)
      const g = gearNews(t.gearEvents)
      // The collars' clunks are no news; a word is.
      if (g) e.gear = g
      if (t.air.event) e.air = t.air.event
      if (t.brakes.event) e.brake = t.brakes.event
      if (t.driveline.event) e.drive = t.driveline.event
      if (t.engine.event) e.engine = t.engine.event
    }
    this.budget.ran(n)
    this.handRate = (t.chassis.handwheel - hand) / (n * BODY_STEP)
    return n
  }

  /** Whether anything but the lamps' switches has moved, or is on its way: a pedal, the key, the lever, a shift, the engine starting or running down. */
  private moving() {
    const t = this.truck, c = t.controls, was = this.before
    let moved = false
    for (const k of CONTROL_KEYS) {
      if (k === 'lamps' || c[k] === was[k]) continue
      was[k] = c[k]
      moved = true
    }
    return moved || c.leverForce > 0 || t.assists.phase !== 0 || t.engine.mode === 1 || (!t.engine.running && t.rpm > 1)
  }

  /**
   * Keeps the truck crawling at about `kmh` in gear 1 (Helped: the assist works the clutch): a foot on the accelerator below
   * it, a touch of brake well above it, the spring brakes off. The Suspension view drives itself over its course with this.
   */
  crawl(kmh: number) {
    const t = this.truck, d = this.driver
    d.sw.parkBrake = 0
    if (t.gearbox.gear !== 1 && d.hand.force === 0 && t.assists.phase === 0) d.toGear(1, t)
    const v = t.speedKmh
    d.touch.throttle = v < kmh ? Math.min(0.6, 0.2 + (kmh - v) * 0.2) : 0
    d.touch.brake = v > kmh + 1.5 ? 0.25 : 0
    // And on its line, as a driver steers: back towards x = 0 heading north (steer positive is left, towards −x).
    const ch = t.chassis
    const off = ch.pos[0] - this.start0[0], turned = ch.heading - HEADING
    d.touch.steer = Math.max(-1, Math.min(1, 0.6 * off - 3 * turned))
  }

  /** Feet off (the crawl stopped). */
  stopCrawl() {
    this.driver.touch.throttle = 0
    this.driver.touch.brake = 0
    this.driver.touch.steer = null
  }

  /** How far the truck has gone along its heading since the start, m. */
  get travel() {
    return this.truck.chassis.pos[1] - this.start0[1]
  }
}

export { Assist }
