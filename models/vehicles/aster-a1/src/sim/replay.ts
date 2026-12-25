import { GEARS } from './drivetrain.ts'
import type { AbsMode } from './braking.ts'
import type { TestDriveFrame } from './testDrive.ts'
import { PLACE, type Movables } from './movables.ts'

/**
 * Replay (docs/TEST_DRIVE.md 4.9): the last `REPLAY_SECONDS` of what the rig and the readouts show, recorded at up to
 * `REPLAY_RATE` samples a second into a ring buffer, and played back through the same rig at any speed, scrubbing
 * forwards and back, without running the physics.
 *
 * One sample is one row of `WIDTH` numbers (the layout below). Shaft and wheel angles in the frame are accumulated,
 * never wrapped, so they are interpolated linearly like everything else; the body's rotation is interpolated as a
 * quaternion, the compass heading the short way round; the gear, the ABS modes and the lamps are taken from the earlier sample.
 */

export const REPLAY_SECONDS = 12
export const REPLAY_RATE = 120
export const REPLAY_CAPACITY = REPLAY_SECONDS * REPLAY_RATE

/** Where the car is drawn (the store's `car`, compass heading) and how far the body is drawn above it, m. */
export interface ReplayCar {
  x: number
  y: number
  z: number
  heading: number
  lift: number
  /** The lamps that are on, as `packLamps` (lights.ts) keeps them. */
  lights?: number
}

const ABS_MODES: AbsMode[] = ['off', 'hold', 'release', 'reapply']

// Row layout: [first index, count] per channel.
const T = 0
const POS = 1 // 3
const GQ = 4 // 4, glTF axes
const Q = 8 // 4, build axes
const CAR = 12 // 5: x, y, z, heading, lift
const TRAVEL = 17 // 4
const WANGLE = 21 // 4
const WSTEER = 25 // 4
const STEER = 29 // 4: wheelAngle, rackShift, left, right
const SHAFTS = 33 // 3: engine, input, carrier angles
const RPM = 36 // 3: rpm, inputRpm, carrierRpm
const GEAR = 39
const PEDALS = 40 // 4: throttle, brake, clutch, handbrake
const PRESSURE = 44 // 2
const BTEMP = 46 // 4
const CLUTCH_HEAT = 50
const ABS = 51 // 2
const SPEED = 53 // 2: speed, speedKmh
const COOL = 55 // 2: coolant, thermostat
const WSPEED = 57 // 4
const LOAD = 61 // 4
const F_ALONG = 65 // 4
const F_ACROSS = 69 // 4
const HEADING = 73 // the simulation's heading, rad
const SLOPE = 74
const CLUTCH_TORQUE = 75
const ENGINE_TORQUE = 76
const SLIP = 77 // 4: slip ratio
const SLIP_ANGLE = 81 // 4
const LIGHTS = 85
const CONTACT = 86 // 12: each tyre's contact point
const SURFACE = 98 // 4
const VELOCITY = 102 // 3
const UNDER = 105 // the underside's load, all points together
export const WIDTH = 106

const turn = new Float64Array(4)
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export class Replay {
  readonly data = new Float64Array(REPLAY_CAPACITY * WIDTH)
  /** Samples held, and the row the next one goes into. */
  count = 0
  private next = 0
  /** Where the cones and light props were, a row a sample: made (all standing) when the first one is knocked over. */
  private places: Float32Array | null = null

  clear() {
    this.count = 0
    this.next = 0
  }

  /** Time of the oldest and newest sample held (simulated seconds); NaN when empty. */
  get start() { return this.count ? this.data[this.row(0) + T] : NaN }
  get end() { return this.count ? this.data[this.row(this.count - 1) + T] : NaN }

  /** Simulated time of the i-th sample held, oldest first. */
  timeOf(i: number) { return this.data[this.row(i) + T] }

  /** The row offset of the i-th sample held, oldest first. */
  private row(i: number) {
    return ((this.next - this.count + i + REPLAY_CAPACITY) % REPLAY_CAPACITY) * WIDTH
  }

  /**
   * Records the frame when it is the first in a new 1/`REPLAY_RATE` s slot of simulated time (so at most
   * `REPLAY_RATE` samples a second, on average that many when frames come faster). A frame from earlier than the
   * newest sample (the simulation was reset) starts the recording again.
   */
  record(f: TestDriveFrame, car: ReplayCar, movables?: Pick<Movables, 'place' | 'hits' | 'home'>) {
    if (this.count) {
      const last = this.end
      if (f.time < last) this.clear()
      else if (Math.floor(f.time * REPLAY_RATE + 1e-6) <= Math.floor(last * REPLAY_RATE + 1e-6)) return
    }
    const o = this.next * WIDTH
    const d = this.data
    d[o + T] = f.time
    for (let i = 0; i < 3; i++) d[o + POS + i] = f.position[i]
    for (let i = 0; i < 4; i++) {
      d[o + GQ + i] = f.gltfQuaternion[i]
      d[o + Q + i] = f.quaternion[i]
      d[o + TRAVEL + i] = f.travel[i]
      d[o + WANGLE + i] = f.wheelAngle[i]
      d[o + WSTEER + i] = f.wheelSteer[i]
      d[o + BTEMP + i] = f.brakeTemp[i]
      d[o + WSPEED + i] = f.wheelSpeed[i]
      d[o + LOAD + i] = f.load[i]
      d[o + F_ALONG + i] = f.forceAlong[i]
      d[o + F_ACROSS + i] = f.forceAcross[i]
      d[o + SLIP + i] = f.slip[i]
      d[o + SLIP_ANGLE + i] = f.slipAngle[i]
      d[o + SURFACE + i] = f.surface[i]
    }
    for (let i = 0; i < 12; i++) d[o + CONTACT + i] = f.contact[i]
    for (let i = 0; i < 3; i++) d[o + VELOCITY + i] = f.velocity[i]
    let under = 0
    for (let i = 0; i < f.underbody.length; i++) under += f.underbody[i]
    d[o + UNDER] = under
    d[o + CAR] = car.x
    d[o + CAR + 1] = car.y
    d[o + CAR + 2] = car.z
    d[o + CAR + 3] = car.heading
    d[o + CAR + 4] = car.lift
    d[o + LIGHTS] = car.lights ?? 0
    d[o + STEER] = f.steering.wheelAngle
    d[o + STEER + 1] = f.steering.rackShift
    d[o + STEER + 2] = f.steering.left
    d[o + STEER + 3] = f.steering.right
    d[o + SHAFTS] = f.engineAngle
    d[o + SHAFTS + 1] = f.inputAngle
    d[o + SHAFTS + 2] = f.carrierAngle
    d[o + RPM] = f.rpm
    d[o + RPM + 1] = f.inputRpm
    d[o + RPM + 2] = f.carrierRpm
    d[o + GEAR] = GEARS.indexOf(f.gear)
    d[o + PEDALS] = f.pedals.throttle
    d[o + PEDALS + 1] = f.pedals.brake
    d[o + PEDALS + 2] = f.pedals.clutch
    d[o + PEDALS + 3] = f.pedals.handbrake
    d[o + PRESSURE] = f.pressure.front
    d[o + PRESSURE + 1] = f.pressure.rear
    d[o + CLUTCH_HEAT] = f.clutchHeat
    d[o + ABS] = ABS_MODES.indexOf(f.abs.front)
    d[o + ABS + 1] = ABS_MODES.indexOf(f.abs.rear)
    d[o + SPEED] = f.speed
    d[o + SPEED + 1] = f.speedKmh
    d[o + COOL] = f.coolant
    d[o + COOL + 1] = f.thermostat
    d[o + HEADING] = f.heading
    d[o + SLOPE] = f.slope
    d[o + CLUTCH_TORQUE] = f.clutchTorque
    d[o + ENGINE_TORQUE] = f.engineTorque
    if (movables) {
      const n = movables.place.length
      if (!this.places && movables.hits) {
        this.places = new Float32Array(REPLAY_CAPACITY * n)
        for (let r = 0; r < REPLAY_CAPACITY; r++) this.places.set(movables.home, r * n)
      }
      this.places?.set(movables.place, this.next * n)
    }
    this.next = (this.next + 1) % REPLAY_CAPACITY
    if (this.count < REPLAY_CAPACITY) this.count++
  }

  /** The newest sample at or before time t (index, oldest first), by binary search; −1 before the first. */
  private before(t: number) {
    let lo = 0
    let hi = this.count - 1
    if (!this.count || t < this.data[this.row(0) + T]) return -1
    if (t >= this.data[this.row(hi) + T]) return hi
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (this.data[this.row(m) + T] <= t) lo = m
      else hi = m
    }
    return lo
  }

  /** Writes where the cones and light props were at simulated time t into `out`; false when none was ever hit. */
  samplePlaces(t: number, out: Float64Array): boolean {
    const d = this.places
    if (!d || !this.count) return false
    t = Math.min(Math.max(t, this.start), this.end)
    const i = this.before(t)
    const ra = this.row(i), rb = this.row(Math.min(i + 1, this.count - 1))
    const ta = this.data[ra + T], tb = this.data[rb + T]
    const k = tb > ta ? (t - ta) / (tb - ta) : 0
    const a = (ra / WIDTH) * out.length, b = (rb / WIDTH) * out.length
    for (let o = 0; o < out.length; o += PLACE) {
      for (let j = 0; j < 3; j++) out[o + j] = lerp(d[a + o + j], d[b + o + j], k)
      quat(d, a + o + 3, b + o + 3, k, turn)
      for (let j = 0; j < 4; j++) out[o + 3 + j] = turn[j]
    }
    return true
  }

  /**
   * Writes the state at simulated time t (clamped to what is held) into `out` (a frame of the same simulation, its
   * arrays reused) and `car`. Returns false when nothing is recorded. Allocates nothing.
   */
  sample(t: number, out: TestDriveFrame, car: ReplayCar): boolean {
    if (!this.count) return false
    t = Math.min(Math.max(t, this.start), this.end)
    const i = this.before(t)
    const a = this.row(i)
    const b = this.row(Math.min(i + 1, this.count - 1))
    const d = this.data
    const ta = d[a + T]
    const tb = d[b + T]
    const k = tb > ta ? (t - ta) / (tb - ta) : 0
    const L = (c: number) => lerp(d[a + c], d[b + c], k)
    out.time = t
    for (let j = 0; j < 3; j++) out.position[j] = L(POS + j)
    quat(d, a + GQ, b + GQ, k, out.gltfQuaternion)
    quat(d, a + Q, b + Q, k, out.quaternion)
    for (let j = 0; j < 4; j++) {
      out.travel[j] = L(TRAVEL + j)
      out.wheelAngle[j] = L(WANGLE + j)
      out.wheelSteer[j] = L(WSTEER + j)
      out.brakeTemp[j] = L(BTEMP + j)
      out.wheelSpeed[j] = L(WSPEED + j)
      out.load[j] = L(LOAD + j)
      out.forceAlong[j] = L(F_ALONG + j)
      out.forceAcross[j] = L(F_ACROSS + j)
      out.slip[j] = L(SLIP + j)
      out.slipAngle[j] = L(SLIP_ANGLE + j)
      out.surface[j] = d[a + SURFACE + j]
      out.grounded[j] = out.load[j] > 0 ? 1 : 0
    }
    for (let j = 0; j < 12; j++) out.contact[j] = L(CONTACT + j)
    for (let j = 0; j < 3; j++) out.velocity[j] = L(VELOCITY + j)
    out.underbody.fill(0)
    if (out.underbody.length) out.underbody[0] = L(UNDER)
    car.x = L(CAR)
    car.y = L(CAR + 1)
    car.z = L(CAR + 2)
    car.heading = angleLerp(d[a + CAR + 3], d[b + CAR + 3], k)
    car.lift = L(CAR + 4)
    car.lights = d[a + LIGHTS]
    out.steering.wheelAngle = L(STEER)
    out.steering.rackShift = L(STEER + 1)
    out.steering.left = L(STEER + 2)
    out.steering.right = L(STEER + 3)
    out.engineAngle = L(SHAFTS)
    out.inputAngle = L(SHAFTS + 1)
    out.carrierAngle = L(SHAFTS + 2)
    out.rpm = L(RPM)
    out.inputRpm = L(RPM + 1)
    out.carrierRpm = L(RPM + 2)
    out.gear = GEARS[d[a + GEAR]] ?? 'N'
    out.pedals.throttle = L(PEDALS)
    out.pedals.brake = L(PEDALS + 1)
    out.pedals.clutch = L(PEDALS + 2)
    out.pedals.handbrake = L(PEDALS + 3)
    out.pressure.front = L(PRESSURE)
    out.pressure.rear = L(PRESSURE + 1)
    out.clutchHeat = L(CLUTCH_HEAT)
    out.abs.front = ABS_MODES[d[a + ABS]] ?? 'off'
    out.abs.rear = ABS_MODES[d[a + ABS + 1]] ?? 'off'
    out.speed = L(SPEED)
    out.speedKmh = L(SPEED + 1)
    out.coolant = L(COOL)
    out.thermostat = L(COOL + 1)
    out.heading = angleLerp(d[a + HEADING], d[b + HEADING], k)
    out.slope = L(SLOPE)
    out.clutchTorque = L(CLUTCH_TORQUE)
    out.engineTorque = L(ENGINE_TORQUE)
    out.events.length = 0
    return true
  }
}

/** Normalised linear interpolation of two quaternions in `d`, the short way round. */
function quat(d: Float64Array | Float32Array, a: number, b: number, k: number, out: Float64Array) {
  const dot = d[a] * d[b] + d[a + 1] * d[b + 1] + d[a + 2] * d[b + 2] + d[a + 3] * d[b + 3]
  const s = dot < 0 ? -1 : 1
  let n = 0
  for (let j = 0; j < 4; j++) {
    out[j] = d[a + j] + (s * d[b + j] - d[a + j]) * k
    n += out[j] * out[j]
  }
  n = Math.sqrt(n) || 1
  for (let j = 0; j < 4; j++) out[j] /= n
}

function angleLerp(a: number, b: number, k: number) {
  let diff = (b - a) % (2 * Math.PI)
  if (diff > Math.PI) diff -= 2 * Math.PI
  if (diff < -Math.PI) diff += 2 * Math.PI
  return a + diff * k
}

/** A deep copy of a frame, to play a replay into (its arrays are then overwritten by `Replay.sample`). */
export function copyFrame(f: TestDriveFrame): TestDriveFrame {
  return {
    ...f,
    position: f.position.slice(), quaternion: f.quaternion.slice(), gltfPosition: f.gltfPosition.slice(),
    gltfQuaternion: f.gltfQuaternion.slice(), velocity: f.velocity.slice(), travel: f.travel.slice(),
    travelRate: f.travelRate.slice(), wheelSteer: f.wheelSteer.slice(), wheelAngle: f.wheelAngle.slice(),
    wheelSpeed: f.wheelSpeed.slice(), load: f.load.slice(), forceAlong: f.forceAlong.slice(),
    forceAcross: f.forceAcross.slice(), slip: f.slip.slice(), slipAngle: f.slipAngle.slice(), surface: f.surface.slice(),
    grounded: f.grounded.slice(), contact: f.contact.slice(), atStop: f.atStop.slice(), brakeTorque: f.brakeTorque.slice(),
    brakeTemp: f.brakeTemp.slice(), brakeFade: f.brakeFade.slice(), pressure: { ...f.pressure }, abs: { ...f.abs },
    steering: { ...f.steering }, pedals: { ...f.pedals }, underbody: f.underbody.slice(), events: [],
  }
}
