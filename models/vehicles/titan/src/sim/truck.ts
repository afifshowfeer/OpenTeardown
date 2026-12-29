/**
 * The whole truck (TRUCK.md 3.11, phase 7): one body step joining the chassis (lane B: frame, axles, bogie, steering, tyres,
 * contacts), the driveline (lane A: engine, clutch, the lever, gearbox, transfer case, differentials, locks), the air and the
 * brakes, and the driver's assists, through contracts.ts. It is the bench rigs of phases 3 to 6 (tests/bench/lib/driverig.ts
 * and freeWheels.ts) made one: the driveline's wheels stand on the chassis's tyres.
 *
 * Each body step (BODY_STEP, 1 kHz):
 *   1. the assists (100 Hz) turn the driver's controls into the controls the truck's parts feel (assists.ts);
 *   2. the steering moves and the chassis finds where every tyre and point meets the ground;
 *   3. the brakes (valves, ABS from each tyre's ground speed, chambers) and the air move once;
 *   4. SUBSTEPS driveline steps (4 kHz): the engine's torque, the clutch, the lever, each tyre's torque on its wheel with
 *      rolling resistance and the brakes, the driveline's solve, the crank; the reactions on the housings and the frame
 *      averaged over them;
 *   5. the air takes what the gearbox and locks used; the chassis moves with the driveline's wheel speeds and reactions;
 *   6. the sea and a roll-over are watched (as the car's vehicle.ts does: back from the sea, set back on the wheels).
 *
 * **Reactions on the frame.** The driveline gives the gearbox's and transfer case's share (`engineReaction`); the crank's own
 * is the engine's net torque (combustion, starter, friction and engine brake all push on the block as they push on the
 * crank; the crank's spin-up less the clutch's torque is that net). Each housing's roll about the long axis goes to its axle.
 * Each housing's torque about its own axis (`housingTorque`) is not added again: the chassis puts each tyre's force on the
 * frame at the patch, and with the axles held in pitch by their springs' eyes and reaction rods that already carries the
 * drive and brake torque through the housing to the frame (it differs only by the wheels' own spin-up, a few hundred N·m
 * in a hard shift). Adding it would count it twice. *Provisional*: the join may give the axles a pitch freedom (axle wrap).
 *
 * **Sea and roll-over** (*provisional*, the car's rules until task 10's righting by forces reaches main): in the sea, the
 * truck is put back at rest where it last stood on its wheels; tipped past 60° for a second, it is turned back onto its
 * wheels over a second with no physics, at the same place and heading. Both are events (`events`), for the watchdog. Where
 * that place will not take it (a cliff, a bank steeper than it stands on, a tree or rock under it: phase 7's fuzz found the
 * truck righted onto a 67° cliff face and thrown off it), the nearest place within 40 m that will, else where it last stood.
 *
 * Everything that changes lives in one state buffer (contracts.ts `StateLayout`): a snapshot put back goes on to the last
 * bit. No 3D code. Nothing a step calls allocates, but for the chassis's event list (cleared each step).
 */

import type { Ground } from '@openteardown/drive/world/ground.ts'
import { Air, Circuit } from './air.ts'
import { Assist, Assists } from './assists.ts'
import { Brakes, retarderReady, type BrakeInputs } from './brakes.ts'
import { Chassis } from './chassis.ts'
import { Clutch, clutchEngagement } from './clutch.ts'
import {
  AXLES, BODY_STEP, DRIVELINE_STEP, SUBSTEPS, StateLayout, WHEELS, addFriction, newControls, newDrivelineOutput, newWheelLoads,
  type Controls, type ExternalLoad, type StateSlice,
} from './contracts.ts'
import { Driveline, type DriveInputs } from './driveline.ts'
import { Engine } from './engine.ts'
import { quatToMat } from './pose.ts'
import { AXLE_Z, GEOMETRY } from '../spec.ts'
import { Shifter, selection } from './shifter.ts'
import { ShiftJudge } from './transmission.ts'
import { turnRate } from './hydraulics.ts'

/** Tipped past this (rad) for `RIGHT_AFTER` s, the truck is set back on its wheels over `RIGHT_TIME` s (the car's figures). */
export const RIGHT_ANGLE = (60 * Math.PI) / 180
export const RIGHT_AFTER = 1
export const RIGHT_TIME = 1
/** How often the sea is looked for, s, and how often the last place on the wheels is kept, s (the car's). */
const SEA_EVERY = 0.05
const SAFE_EVERY = 2
/** A place the truck is set down on: the ground under its wheels within these of level (pitch, roll, rad), and no further
 *  than this from the plane through them (m); searched out to this far (m). *Provisional* (phase 7). */
const SET_PITCH = 0.25
const SET_ROLL = 0.2
const SET_BUMP = 0.35
const SET_REACH = 40

// The truck's own state slots.
const TIME = 0
const TIPPED = 1
const RIGHTING = 2
const SEA_CLOCK = 3
const SAFE_CLOCK = 4
const SAFE = 5 // x, y, heading: where it last stood on its wheels (2 s ago at least)
const SAFE_NEXT = 8 // the same, kept now, made SAFE next time
const FROM = 11 // righting from: pos (3), q (4)
const TO = 18 // righting to: pos (3), q (4)
const SEA_RESETS = 25
const RIGHTINGS = 26
const STEPS = 27
const SIZE = 28

export type TruckEventKind = 'sea' | 'righted'
export interface TruckEvent {
  kind: TruckEventKind
}

export interface TruckOptions {
  /** Ballast setting: 0 none (the default), 1 half, 2 full (spec BALLAST). */
  ballast?: number
  /** The guards fitted (the default) or taken off (spec GUARDS). */
  guards?: boolean
  /** Every air tank empty at the start ("start cold"); else full. */
  startCold?: boolean
}

export interface StartOptions {
  /** Gear 1 to 18 (−1 to −4 reverse), 0 neutral (the default). */
  gear?: number
  /** Road speed along the heading, km/h (default 0). */
  kmh?: number
  /** Front drive: 0 out (8x4, the default), 1 in (8x8). */
  frontDrive?: number
  /** The engine running (the default) or off. */
  running?: boolean
  /** The spring brakes on (parked): the default at a standstill. */
  parked?: boolean
  /** Assist level: 0 Realistic, 1 Helped (the default), 2 Automatic, 3 Ultra Realistic. */
  assist?: number
}

export class Truck {
  readonly layout = new StateLayout()
  readonly chassis: Chassis
  readonly engine: Engine
  readonly clutch: Clutch
  readonly shifter: Shifter
  readonly driveline: Driveline
  readonly air: Air
  readonly brakes: Brakes
  readonly assists: Assists
  /** How each shift was done (transmission.ts): it only watches. */
  readonly shifts: ShiftJudge
  readonly buffer: Float64Array
  /** What the driver does: set by keys, pad, touch, a script, the fuzz driver or a replay, once per body step. */
  readonly controls: Controls = newControls()
  /** A force and moment on the frame from outside (a test's pull; a trailer later), or null. */
  external: ExternalLoad | null = null
  /** This step's sea and righting events (cleared at the start of each step). */
  readonly events: TruckEvent[] = []
  /** The gearbox's events in this body step's driveline sub-steps, a bit each (1 << GearEvent): a readout
   *  for the sound, which reads once a body step and would miss an event of an earlier sub-step. */
  gearEvents = 0

  private readonly slice: StateSlice
  private s!: Float64Array
  private readonly loads = newWheelLoads()
  private readonly out = newDrivelineOutput()
  /** The driveline's reactions averaged over the body step, for the chassis. */
  readonly reactions = newDrivelineOutput()
  private readonly omega = new Float64Array(WHEELS)
  private readonly groundSpeed = new Float64Array(WHEELS)
  private readonly brakeInputs: BrakeInputs = { pedal: 0, park: 0, stalk: 0, retarderReady: false }
  private readonly inputs: DriveInputs = {
    clutchTorque: 0, clutchBrake: 0, want: 0, range: 0, split: 0, air: 8, heading: 0, synchro: 0, clutchUp: 0, locks: 0, frontDrive: 0,
  }
  private readonly qa = new Float64Array(4)

  constructor(options: TruckOptions = {}) {
    const L = this.layout
    this.slice = L.reserve('truck', SIZE)
    this.chassis = new Chassis({ ballast: options.ballast ?? 0, guards: options.guards ?? true, layout: L })
    this.engine = new Engine(L)
    this.clutch = new Clutch(L)
    this.shifter = new Shifter(L)
    this.driveline = new Driveline(L)
    this.air = new Air(L)
    this.brakes = new Brakes(L)
    this.assists = new Assists(L)
    this.shifts = new ShiftJudge(L)
    this.buffer = L.allocate()
    this.s = L.view(this.buffer, this.slice)
    this.chassis.bind(this.buffer)
    this.engine.bind(L, this.buffer)
    this.clutch.bind(L, this.buffer)
    this.shifter.bind(L, this.buffer)
    this.driveline.bind(L, this.buffer)
    this.air.bind(L, this.buffer)
    this.brakes.bind(L, this.buffer)
    this.assists.bind(L, this.buffer)
    this.shifts.bind(L, this.buffer)
    this.air.reset(!options.startCold)
    this.brakes.reset(true, 0)
    this.engine.reset()
    this.clutch.reset()
    this.shifter.reset()
    this.driveline.reset()
    this.assists.reset()
  }

  get gearbox() { return this.driveline.gearbox }
  get time() { return this.s[TIME] }
  /** Speed along the frame's heading, m/s and km/h. */
  get speed() { return this.chassis.forwardSpeed }
  get speedKmh() { return this.chassis.forwardSpeed * 3.6 }
  get rpm() { return this.engine.rpm }
  /** Set back from the sea, and set back on its wheels, since the truck was built. */
  get seaResets() { return this.s[SEA_RESETS] }
  get rightings() { return this.s[RIGHTINGS] }
  /** Being turned back onto its wheels (no physics meanwhile). */
  get isRighting() { return this.s[RIGHTING] > 0 }
  /** The controls the parts feel this step: the driver's through the assist. */
  get drive(): Controls { return this.assists.out }
  /** The clutch pedal's travel the clutch feels (less without the air's assist). */
  get clutchPedal() { return this.air.clutchPedal(this.drive.clutch) }

  /**
   * Puts the truck at rest (or rolling, `kmh`) at (x, y) on the ground facing `heading`: in a gear (the lever, switch and
   * button where it puts them), the engine running or off, the spring brakes on or off, every shaft turning with the wheels.
   * The tanks and drums are left as they are (a new drive: build a new Truck, or `air.reset`, `brakes.reset`).
   */
  reset(ground: Ground, x: number, y: number, heading: number, o: StartOptions = {}) {
    const gear = o.gear ?? 0, kmh = o.kmh ?? 0, front = o.frontDrive ?? 0
    const c = this.chassis
    c.reset(ground, x, y, heading)
    const v = kmh / 3.6
    const R = c.R
    c.vel[0] = R[2] * v; c.vel[1] = R[5] * v; c.vel[2] = R[8] * v
    this.driveline.setRolling(gear, kmh, front)
    for (let i = 0; i < WHEELS; i++) c.wheelSpeed[i] = this.driveline.wheelSpeed(i)
    const sel = selection(gear)
    this.shifter.setNow(sel.main)
    const k = this.controls
    k.range = sel.range
    k.split = sel.split
    k.frontDrive = front
    k.locks = 0
    k.leverX = 0; k.leverY = 0; k.leverForce = 0
    k.throttle = 0; k.brake = 0; k.steer = 0
    k.assist = o.assist ?? k.assist
    const parked = o.parked ?? kmh === 0
    k.parkBrake = parked ? 1 : 0
    this.brakes.reset(parked, this.air.parking)
    this.engine.reset()
    this.clutch.reset()
    if (o.running ?? true) {
      this.engine.startRunning()
      k.key = 1
      if (gear === 0) this.gearbox.input = this.engine.omega
      else if (kmh > 0) this.engine.omega = this.gearbox.input
      else k.clutch = 1
    } else k.key = 0
    this.driveline.sys.invalidate()
    this.assists.reset(this)
    this.shifts.reset(this.gearbox)
    const s = this.s
    s[TIPPED] = 0; s[RIGHTING] = 0; s[SEA_CLOCK] = 0; s[SAFE_CLOCK] = SAFE_EVERY
    s[SAFE] = s[SAFE_NEXT] = x; s[SAFE + 1] = s[SAFE_NEXT + 1] = y; s[SAFE + 2] = s[SAFE_NEXT + 2] = heading
  }

  /** One body step (BODY_STEP) on `ground`. */
  step(ground: Ground) {
    const h = BODY_STEP, hd = DRIVELINE_STEP
    const s = this.s
    const ch = this.chassis
    ch.events.length = 0
    this.events.length = 0
    this.gearEvents = 0
    s[STEPS]++
    if (s[RIGHTING] > 0) {
      this.stepRighting(h, ground)
      s[TIME] += h
      return
    }
    const e = this.engine, line = this.driveline, box = line.gearbox
    const air = this.air, brakes = this.brakes
    // 1. The assists: what the parts feel.
    const c = this.assists.step(h, this.controls, this)
    // 2. Steering and contacts.
    ch.steer(h, c.steer, turnRate(e.rpm, e.running))
    ch.contact(ground)
    // 3. Brakes and air, once a body step.
    const pedal = air.clutchPedal(c.clutch)
    const engagement = clutchEngagement(pedal)
    const bi = this.brakeInputs
    bi.pedal = c.brake
    bi.park = c.parkBrake
    bi.stalk = c.engineBrake
    bi.retarderReady = retarderReady(e, c.throttle, engagement)
    for (let i = 0; i < WHEELS; i++) {
      this.omega[i] = line.wheelSpeed(i)
      this.groundSpeed[i] = ch.vx[i]
    }
    brakes.step(h, bi, air, this.omega, this.groundSpeed)
    air.step(h, { rpm: e.rpm, horn: c.horn, clutch: c.clutch })
    // 4. The driveline's sub-steps.
    const re = this.reactions
    re.housingTorque.fill(0)
    re.housingRoll.fill(0)
    re.engineReaction = 0
    const loads = this.loads, out = this.out, inp = this.inputs
    const moving = Math.abs(ch.forwardSpeed) > 0.3
    for (let k = 0; k < SUBSTEPS; k++) {
      e.computeTorque(hd, {
        throttle: c.throttle, stalk: brakes.stalk, key: c.key, handThrottle: c.handThrottle,
        clutchEngagement: engagement, speedKmh: line.speedKmh,
      })
      const we = e.omega, wi = box.input
      const tc = this.clutch.computeTorque(pedal, we, wi)
      const brakeCap = this.clutch.brakeCapacity(pedal, box.neutral)
      this.shifter.step(hd, c, box)
      for (let i = 0; i < WHEELS; i++) {
        const w = line.wheelSpeed(i)
        ch.tyreTorque(i, w, hd, loads)
        addFriction(loads, i, ch.rollingCapacity(i), w)
        brakes.apply(loads, i, w, hd)
      }
      inp.clutchTorque = tc
      inp.clutchBrake = brakeCap
      inp.want = this.shifter.want
      inp.range = c.range
      inp.split = c.split
      inp.air = air.pressure(Circuit.auxiliary)
      inp.heading = this.shifter.heading
      inp.synchro = c.assist === Assist.real ? 1 : 0
      inp.clutchUp = engagement > 0.1 ? 1 : 0
      inp.locks = c.locks
      inp.frontDrive = c.frontDrive
      line.step(hd, inp, loads, out)
      this.gearEvents |= 1 << box.event
      re.engineReaction += out.engineReaction + e.torque
      for (let a = 0; a < AXLES; a++) {
        re.housingTorque[a] += out.housingTorque[a]
        re.housingRoll[a] += out.housingRoll[a]
      }
      e.integrate(hd, tc)
      this.clutch.heat(hd, we, wi, brakeCap, moving)
    }
    this.shifts.step(h, box, pedal, c.throttle, e.rpm, this.gearEvents)
    const inv = 1 / SUBSTEPS
    re.engineReaction *= inv
    for (let a = 0; a < AXLES; a++) {
      re.housingTorque[a] *= inv
      re.housingRoll[a] *= inv
    }
    // 5. What the gearbox and locks used of the air; the chassis moves.
    air.watch(box, line)
    for (let i = 0; i < WHEELS; i++) {
      const w = line.wheelSpeed(i)
      ch.wheelSpeed[i] = w
      re.wheelSpeed[i] = w
    }
    ch.integrate(h, ground, re, this.external)
    // 6. The sea and roll-over.
    this.watch(h, ground)
    s[TIME] += h
  }

  /** Runs for `seconds` on `ground`, calling `each` after every body step if given. */
  run(ground: Ground, seconds: number, each?: () => void) {
    const n = Math.round(seconds / BODY_STEP)
    for (let k = 0; k < n; k++) {
      this.step(ground)
      if (each) each()
    }
  }

  /** A copy of the whole state (allocates); `restore` puts one back. */
  snapshot(): Float64Array {
    return this.buffer.slice()
  }
  restore(state: Float64Array) {
    this.buffer.set(state)
    this.restored()
  }
  /** After the buffer has been copied in from elsewhere (a replay, a worker). */
  restored() {
    this.chassis.restored()
    this.driveline.sys.invalidate()
  }

  // ---- Sea and roll-over (the car's vehicle.ts `watch`, provisional) ------------------------------------------------------

  private watch(h: number, ground: Ground) {
    const s = this.s, ch = this.chassis
    if (ch.tilt > RIGHT_ANGLE) s[TIPPED] += h
    else s[TIPPED] = 0
    if (s[TIPPED] >= RIGHT_AFTER) {
      this.startRighting(ground)
      return
    }
    s[SEA_CLOCK] -= h
    if (s[SEA_CLOCK] <= 0) {
      s[SEA_CLOCK] = SEA_EVERY
      if (ground.inSea(ch.pos[0], ch.pos[1])) {
        this.placeFor(ground, s[SAFE], s[SAFE + 1], s[SAFE + 2], s[SAFE], s[SAFE + 1])
        this.backOnWheels(ground, this.place[0], this.place[1], s[SAFE + 2])
        s[SEA_RESETS]++
        this.events.push({ kind: 'sea' })
        return
      }
    }
    s[SAFE_CLOCK] -= h
    let load = 0
    for (let i = 0; i < WHEELS; i++) load += ch.load[i]
    if (s[SAFE_CLOCK] <= 0 && load > 0) {
      s[SAFE_CLOCK] = SAFE_EVERY
      s[SAFE] = s[SAFE_NEXT]; s[SAFE + 1] = s[SAFE_NEXT + 1]; s[SAFE + 2] = s[SAFE_NEXT + 2]
      s[SAFE_NEXT] = ch.pos[0]; s[SAFE_NEXT + 1] = ch.pos[1]; s[SAFE_NEXT + 2] = ch.heading
    }
  }

  /** At rest on its wheels at (x, y, heading): the chassis reset, the wheels and shafts stopped, the gear kept. */
  private backOnWheels(ground: Ground, x: number, y: number, heading: number) {
    this.chassis.reset(ground, x, y, Number.isFinite(heading) ? heading : 0)
    const box = this.gearbox
    this.driveline.setRolling(box.gear, 0, this.driveline.frontIn ? 1 : 0)
    if (box.gear === 0) box.input = this.engine.omega
    this.chassis.wheelSpeed.fill(0)
    this.driveline.sys.invalidate()
  }

  private readonly place = [0, 0]

  /** Whether the truck can be set down at (x, y) facing `heading`: dry land, gentle and even under its wheels, no solid under it. */
  private fits(ground: Ground, x: number, y: number, heading: number) {
    if (ground.inSea(x, y)) return false
    const c = Math.cos(heading), sn = Math.sin(heading)
    const at = (lz: number, lx: number) => ground.height(x + c * lz - sn * lx, y + sn * lz + c * lx)
    const half = GEOMETRY.track / 2, front = AXLE_Z[0], rear = AXLE_Z[3]
    const fl = at(front, half), fr = at(front, -half), rl = at(rear, half), rr = at(rear, -half)
    const pitch = Math.atan(((fl + fr) - (rl + rr)) / 2 / (front - rear))
    const roll = Math.atan(((fl + rl) - (fr + rr)) / 2 / (2 * half))
    if (Math.abs(pitch) > SET_PITCH || Math.abs(roll) > SET_ROLL) return false
    // Even: the middle of each side against the plane through the corners.
    const mid = (front + rear) / 2
    if (Math.abs(at(mid, half) - (fl + rl) / 2) > SET_BUMP || Math.abs(at(mid, -half) - (fr + rr) / 2) > SET_BUMP) return false
    if (Math.abs(at(mid, 0) - (fl + fr + rl + rr) / 4) > SET_BUMP) return false
    // No solid within the body's half diagonal of its middle.
    const mx = x + c * ((GEOMETRY.frontZ + GEOMETRY.rearZ) / 2), my = y + sn * ((GEOMETRY.frontZ + GEOMETRY.rearZ) / 2)
    return ground.solidsNear(mx, my, Math.hypot(GEOMETRY.width / 2, (GEOMETRY.frontZ - GEOMETRY.rearZ) / 2) + 0.3).length === 0
  }

  /** Into `place`: (x, y) if the truck fits there, else the nearest place within `SET_REACH` that it fits, else (fx, fy). */
  private placeFor(ground: Ground, x: number, y: number, heading: number, fx: number, fy: number) {
    this.place[0] = fx; this.place[1] = fy
    for (let r = 0; r <= SET_REACH; r += 2) {
      const n = r === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * r) / 2))
      for (let k = 0; k < n; k++) {
        const a = (2 * Math.PI * k) / n
        const px = x + r * Math.cos(a), py = y + r * Math.sin(a)
        if (this.fits(ground, px, py, heading)) {
          this.place[0] = px; this.place[1] = py
          return
        }
      }
    }
  }

  /**
   * Where the truck can be set down near (x, y) facing `heading`, by the same rule as the sea return and the righting (within
   * `SET_REACH`): into `out`; false if nowhere. For whoever puts the truck in the world (the fuzz's starts; the game's spawn).
   */
  placeNear(ground: Ground, x: number, y: number, heading: number, out: number[]) {
    this.placeFor(ground, x, y, heading, Number.NaN, Number.NaN)
    out[0] = this.place[0]; out[1] = this.place[1]
    return !Number.isNaN(out[0])
  }

  private startRighting(ground: Ground) {
    const s = this.s, ch = this.chassis
    s[TIPPED] = 0
    for (let k = 0; k < 3; k++) s[FROM + k] = ch.pos[k]
    for (let k = 0; k < 4; k++) s[FROM + 3 + k] = ch.q[k]
    // Where it will stand: on its wheels at the same place and heading.
    const heading = ch.heading
    this.placeFor(ground, ch.pos[0], ch.pos[1], heading, s[SAFE], s[SAFE + 1])
    this.backOnWheels(ground, this.place[0], this.place[1], heading)
    for (let k = 0; k < 3; k++) s[TO + k] = ch.pos[k]
    for (let k = 0; k < 4; k++) s[TO + 3 + k] = ch.q[k]
    for (let k = 0; k < 3; k++) ch.pos[k] = s[FROM + k]
    for (let k = 0; k < 4; k++) ch.q[k] = s[FROM + 3 + k]
    quatToMat(ch.R, ch.q)
    s[RIGHTING] = RIGHT_TIME
  }

  /** Turns the truck gently back upright, with no physics, then lets it go at rest (the car's `stepRighting`). */
  private stepRighting(h: number, ground: Ground) {
    const s = this.s, ch = this.chassis
    s[RIGHTING] = Math.max(0, s[RIGHTING] - h)
    const t = 1 - s[RIGHTING] / RIGHT_TIME
    const e = t * t * (3 - 2 * t)
    for (let k = 0; k < 3; k++) ch.pos[k] = s[FROM + k] + (s[TO + k] - s[FROM + k]) * e
    ch.pos[2] += 0.8 * Math.sin(Math.PI * e)
    // Normalised lerp of the quaternions, the short way round.
    let dot = 0
    for (let k = 0; k < 4; k++) dot += s[FROM + 3 + k] * s[TO + 3 + k]
    const sign = dot < 0 ? -1 : 1
    let n = 0
    for (let k = 0; k < 4; k++) {
      this.qa[k] = s[FROM + 3 + k] * (1 - e) + sign * s[TO + 3 + k] * e
      n += this.qa[k] * this.qa[k]
    }
    n = Math.sqrt(n)
    for (let k = 0; k < 4; k++) ch.q[k] = this.qa[k] / n
    quatToMat(ch.R, ch.q)
    ch.vel.fill(0)
    ch.omega.fill(0)
    if (s[RIGHTING] === 0) {
      this.backOnWheels(ground, s[TO], s[TO + 1], ch.heading)
      s[RIGHTINGS]++
      this.events.push({ kind: 'righted' })
    }
  }
}

