/**
 * The test drive's simulation (TEST_DRIVE 4): joins the vehicle (body, corners, contact), the tyres, the driveline
 * extended with its open differential, the brakes with their ABS, the steering geometry and the engine's cooling,
 * and runs them in fixed steps: 1/1000 s for the body and suspension, 1/4000 s for the driveline, tyres' slip and
 * brakes. Time can be slowed (`timeScale`) or paused. Each `update` leaves a compact `frame` for the 3D rig and the
 * store to read; nothing in the step allocates. No 3D code: it runs under node.
 */

import { Vehicle, VEHICLE, type VehicleGeometry, type VehicleOptions, type VehicleEventKind } from './vehicle.ts'
import { looseRolling } from '@openteardown/drive/sim/looseGround.ts'
import { FUEL, type Load } from './mass.ts'
import { Movables } from './movables.ts'
import { isLoose, newTyreForce, slideShare, tyreForces, TYRE, type Patch, type Slip, type TyreForce } from './tyre.ts'
import { DEFAULT_SPEC, DRIVELINE_STEP, Drivetrain, type ClutchState, type DrivetrainSpec, type EngineState, type Gear, type Pedals } from './drivetrain.ts'
import { BrakeSystem, BRAKE_SPEC, frontBrake, masterPressure, rearBrake, rearPressure, type AbsMode } from './braking.ts'
import { steer, type SteeringState } from './steering.ts'
import { EngineCooling, OPEN_START } from './cooling.ts'
import type { Ground } from '@openteardown/drive/world/ground.ts'

/** Body and suspension step, s; the driveline takes four steps of `DRIVELINE_STEP` inside each. */
export const BODY_STEP = 1 / 1000
const SUBSTEPS = Math.round(BODY_STEP / DRIVELINE_STEP)
const J_WHEEL = 1.0 // each road wheel with its brake, as in the driveline
const RPM = 60 / (2 * Math.PI)
/** Below this wheel speed, rad/s, a brake's friction is taken as holding: the car creeps at most this fast on it. */
const HOLD = 1e-4

/**
 * Brake heat (TEST_DRIVE 4.6): each disc or drum gets its friction work over half its axle's heat capacity, and
 * loses heat to the air at a rate that grows with speed. Above `fadeStart` the pads' friction falls, to `fadeMin`
 * at `fadeEnd`. The cooling here is slower than the Brake view's (0.006 + 0.0006 v per second), which would hold
 * the front discs near 270 °C on the long descent and never let them fade.
 */
export const BRAKE_HEAT = {
  ambient: 20,
  cooling: 0.003,
  coolingPerSpeed: 0.00025,
  fadeStart: 350,
  fadeEnd: 550,
  fadeMin: 0.7,
  /** Handbrake: the cable's pull at full lever, as brake torque on each rear wheel, N·m. */
  handbrake: 900,
}

/** Pads' friction share at a temperature, °C (1 cold, 0.7 when fully faded). */
/** Understeer: front slip angle (rad, mean of the two) above `front` and above the rear's by `margin`. */
export const UNDERSTEER = { front: 0.1, margin: 0.06 }

export function fade(celsius: number) {
  const { fadeStart, fadeEnd, fadeMin } = BRAKE_HEAT
  if (celsius <= fadeStart) return 1
  if (celsius >= fadeEnd) return fadeMin
  return 1 - ((1 - fadeMin) * (celsius - fadeStart)) / (fadeEnd - fadeStart)
}

/** What the driver does. Pedals 0 (up) to 1 (down); `steer` is where the steering wheel is wanted, −1 full right to 1 full left. */
export interface DriveInputs {
  throttle: number
  brake: number
  /** 1 = pedal down (clutch released from the flywheel). */
  clutch: number
  handbrake: number
  steer: number
  abs: boolean
}

export type TestDriveEventKind =
  | VehicleEventKind
  | 'stall' | 'wheelInAir' | 'wheelspin' | 'abs' | 'fade' | 'thermostat' | 'fans' | 'revLimiter' | 'lugging' | 'understeer'

/** Something worth explaining (TEST_DRIVE 6.3), for the moments watcher. */
export interface TestDriveEvent {
  kind: TestDriveEventKind
  /** Corner (0 FL, 1 FR, 2 RL, 3 RR), underbody point or hull point index; −1 when none. */
  index: number
  /** Simulated time, s, and the car's speed then, km/h. */
  time: number
  speedKmh: number
  /** A figure for the message: the temperature, rpm, or the slope in %. */
  value: number
}

/** The compact state the 3D rig and the store read after each `update` (one object, reused). */
export interface TestDriveFrame {
  time: number
  /** The car-frame origin (on the ground between the axles) in build axes, and the body's rotation as [x, y, z, w]. */
  position: Float64Array
  quaternion: Float64Array
  /** The same in glTF world axes ((x, y, z) → (x, z, −y)): ready for the model root. */
  gltfPosition: Float64Array
  gltfQuaternion: Float64Array
  /** Velocity of the centre of mass, build axes, m/s; speed along the heading, m/s and km/h. */
  velocity: Float64Array
  speed: number
  speedKmh: number
  /** Heading (radians from east towards north), pitch (nose up) and roll (left side up), radians. */
  heading: number
  pitch: number
  roll: number
  /** The ground's slope along the car, % (positive uphill). */
  slope: number
  /** Per corner, FL FR RL RR. Travel m (+ bump) and its speed; road wheel angle rad (+ left); spin angle rad and speed rad/s. */
  travel: Float64Array
  travelRate: Float64Array
  wheelSteer: Float64Array
  wheelAngle: Float64Array
  wheelSpeed: Float64Array
  /** Tyre load, N; forces along and across the wheel, N; slip ratio and slip angle (rad); surface id; on the ground. */
  load: Float64Array
  forceAlong: Float64Array
  forceAcross: Float64Array
  slip: Float64Array
  slipAngle: Float64Array
  surface: Int32Array
  grounded: Uint8Array
  /** Each tyre's contact point (x, y, z per corner), build axes: where its dust, tracks and splashes start. */
  contact: Float64Array
  /** 1 at the bump stop, −1 at the rebound stop, 0 between. */
  atStop: Int8Array
  /** Brakes: torque N·m, disc or drum temperature °C, pad friction share; pressures front and rear, bar; ABS. */
  brakeTorque: Float64Array
  brakeTemp: Float64Array
  brakeFade: Float64Array
  pressure: { front: number; rear: number }
  abs: { front: AbsMode; rear: AbsMode }
  /** Steering: wheel angle (rad, + left), rack shift (m), left and right knuckle angles (rad). */
  steering: SteeringState
  /** Driveline angles (rad) for the posers: crankshaft, gearbox input shaft, differential carrier (the 'wheel' shaft). */
  engineAngle: number
  inputAngle: number
  carrierAngle: number
  rpm: number
  inputRpm: number
  carrierRpm: number
  gear: Gear
  engine: EngineState
  clutch: ClutchState
  clutchTorque: number
  clutchHeat: number
  engineTorque: number
  /** Pedals as applied (0 to 1). */
  pedals: { throttle: number; brake: number; clutch: number; handbrake: number }
  /** Cooling: coolant leaving the engine, radiator outlet, °C; thermostat opening 0 to 1; fans. */
  coolant: number
  radiator: number
  thermostat: number
  fan: boolean
  /** Petrol flow, g/s, and burnt so far, g. */
  fuelFlow: number
  fuelUsed: number
  /** The whole car's mass now, kg, and who rides along (mass.ts). */
  mass: number
  carLoad: Load
  /** Force on each underbody point, N (0 when clear). */
  underbody: Float64Array
  /** Force from walls and other solids on the body, N. */
  solidForce: number
  /** The driveline's latest message (as in the Drive view) and seconds left to show it. */
  message: string
  messageTime: number
  /** Events since the previous `update`. */
  events: TestDriveEvent[]
  paused: boolean
  timeScale: number
  /** The car is being turned back upright. */
  righting: boolean
}

export interface TestDriveOptions extends VehicleOptions {
  /** Starting place and heading (radians from +X towards +Y). */
  x?: number
  y?: number
  heading?: number
  /** Coolant and brakes start at this temperature, °C. */
  ambient?: number
}

type AxleState = BrakeSystem['axles']['front']
/** The brake model's ABS channel, reused as it is (it is private in `BrakeSystem`). */
type AbsChannel = { antiLock(axle: AxleState, target: number, dt: number, enabled: boolean): void }

export class TestDrive {
  readonly vehicle: Vehicle
  readonly drivetrain: Drivetrain
  readonly brakes: BrakeSystem
  readonly cooling: EngineCooling
  ground: Ground
  /** Cones and light props, where they stand or lie. */
  readonly movables: Movables
  readonly inputs: DriveInputs = { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0, abs: true }
  readonly frame: TestDriveFrame
  /** 1 real time, 0.25 or 0.1 slow motion: the whole world slows together. */
  timeScale = 1
  paused = false
  time = 0
  /** Largest simulated time one `update` may run, s, so a stalled tab does not freeze the page catching up. */
  maxStep = 0.1

  private readonly lock: number
  private steerState: SteeringState
  private steerClock = 0
  private wheelAngle = 0
  private readonly tyre: TyreForce[] = [newTyreForce(), newTyreForce(), newTyreForce(), newTyreForce()]
  private readonly patch: Patch[] = [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]
  private readonly slip: Slip[] = [{ kappa: 0, tan: 0 }, { kappa: 0, tan: 0 }, { kappa: 0, tan: 0 }, { kappa: 0, tan: 0 }]
  private readonly sumFx = new Float64Array(4)
  private readonly sumFy = new Float64Array(4)
  private readonly brakeTorque = new Float64Array(4)
  private readonly brakeTemp = new Float64Array(4)
  private readonly airTime = new Float64Array(4)
  private readonly spin = new Float64Array(4)
  private readonly pedals: Pedals = { throttle: 0, clutch: 0, brake: 0 }
  private carry = 0
  private engineAngle = 0
  private inputAngle = 0
  private carrierAngle = 0
  private fuelUsed = 0
  /** Whole litres burnt that the car's mass has been lightened by. */
  private litresOff = 0
  private coolHeat = 0
  private coolTime = 0
  private readonly ambient: number
  private readonly flags = { stall: false, abs: false, fade: false, thermostat: false, fans: false, limiter: false, lugging: 0, spin: 0, understeer: 0 }
  private lastState: EngineState = 'off'

  constructor(geometry: VehicleGeometry, ground: Ground, options: TestDriveOptions = {}) {
    this.ground = ground
    this.movables = new Movables(ground.movables ?? [])
    this.vehicle = new Vehicle(geometry, options)
    const spec: DrivetrainSpec = geometry.gearbox ? { ...DEFAULT_SPEC, ...geometry.gearbox } : DEFAULT_SPEC
    this.drivetrain = new Drivetrain(spec, { differential: true })
    this.brakes = new BrakeSystem()
    this.ambient = options.ambient ?? BRAKE_HEAT.ambient
    this.cooling = new EngineCooling(this.ambient)
    this.brakeTemp.fill(this.ambient)
    this.lock = geometry.steering.maxTurns * 2 * Math.PI
    this.steerState = steer(geometry.steering, 0)
    this.frame = newFrame(this.steerState, this.vehicle.points.length)
    this.reset(options.x ?? 0, options.y ?? 0, options.heading ?? Math.PI / 2)
  }

  /** Puts the car at rest at (x, y) facing `heading`, and whatever it has knocked over back up; the engine and temperatures keep their state. */
  reset(x: number, y: number, heading: number) {
    this.vehicle.reset(this.ground, x, y, heading)
    this.movables.reset()
    this.stopWheels()
    this.publish()
  }

  /** Who and what rides along (mass.ts): the car's mass, centre and moments change with it, where it is, as it moves. */
  setLoad(load: Load) {
    const v = this.vehicle
    if (load === v.massState.load) return
    v.setMass({ fuel: v.massState.fuel, load })
    this.publish()
  }

  /** The front wheels belong to the driveline: stop them (and the gearbox) when the car is put back at rest. */
  private stopWheels() {
    const d = this.drivetrain
    d.wheelL = d.wheelR = d.wheel = 0
    if (d.reduction !== null) d.input = 0
    for (const p of this.patch) p.x = p.y = 0
    for (const s of this.slip) s.kappa = s.tan = 0
  }

  /**
   * Sets the car rolling straight ahead at `speed` m/s, wheels turning with it (a rolling start for tests and for
   * putting the car back on the road at speed). In gear the engine is brought to the matching speed.
   */
  setSpeed(speed: number) {
    const v = this.vehicle
    const R = v.R
    v.vel[0] = R[2] * speed
    v.vel[1] = R[5] * speed
    v.vel[2] = R[8] * speed
    const w = speed / TYRE.radius
    v.wheelSpeed.fill(w)
    const d = this.drivetrain
    d.wheelL = d.wheelR = d.wheel = w
    const reduction = d.reduction
    if (reduction !== null) {
      d.input = w * reduction
      if (this.pedals.clutch < 0.5 && d.state === 'running') d.engine = d.input
    }
    for (const p of this.patch) p.x = p.y = 0
    for (const s of this.slip) s.kappa = s.tan = 0
    this.publish()
  }

  /** Turns the key (as in the Drive view). */
  ignition() {
    this.syncPedals()
    this.drivetrain.ignition(this.pedals)
  }

  /** Moves the gear lever; false if refused (clutch up, or moving the wrong way). */
  selectGear(gear: Gear) {
    this.syncPedals()
    return this.drivetrain.selectGear(gear, this.pedals)
  }

  /**
   * Advances by `realDt` seconds of real time, scaled by `timeScale`, unless paused. Time never runs backwards: a step below zero,
   * or one that is not a number, is no step (added to the time still to run, it would stop the car for as long).
   */
  update(realDt: number) {
    this.frame.events.length = 0
    this.advance(this.paused || !(realDt > 0) ? 0 : Math.min(this.maxStep, realDt * this.timeScale))
  }

  /**
   * Runs `seconds` of simulated time in fixed steps (what remains short of a step is carried over), whatever the
   * time scale or pause, then publishes the frame. Events accumulate in the frame until the next `update`.
   */
  advance(seconds: number) {
    this.carry += seconds
    while (this.carry >= BODY_STEP * 0.999) {
      this.carry -= BODY_STEP
      this.step()
    }
    this.publish()
  }

  private syncPedals() {
    const i = this.inputs
    this.pedals.throttle = clamp01(i.throttle)
    this.pedals.clutch = clamp01(i.clutch)
    this.pedals.brake = clamp01(i.brake)
  }

  /** One body step: steering, contact, four driveline steps with the tyres and brakes, then the body. */
  private step() {
    const h = BODY_STEP
    const v = this.vehicle
    const d = this.drivetrain
    const inputs = this.inputs
    this.syncPedals()
    this.time += h

    // Steering: the wheel follows the input at a rate falling with speed (full lock in 0.7 s parked, 2 s at 100 km/h).
    const speed = Math.abs(v.forwardSpeed)
    const rate = this.lock / (0.7 + 1.3 * Math.min(1, speed / 27.8))
    const target = Math.max(-1, Math.min(1, inputs.steer)) * this.lock
    const angle = this.wheelAngle
    this.wheelAngle = angle + Math.max(-rate * h, Math.min(rate * h, target - angle))
    // The geometry is solved at 250 Hz while the wheel turns, and once more when it stops.
    if (this.wheelAngle !== this.steerState.wheelAngle && (--this.steerClock <= 0 || this.wheelAngle === target)) {
      this.steerState = steer(v.geometry.steering, this.wheelAngle, this.steerState)
      this.steerClock = 4
    }
    v.steer[0] = this.steerState.left
    v.steer[1] = this.steerState.right

    v.contact(this.ground)

    // Brakes: the master cylinder's pressure, each axle's through its ABS channel.
    const master = masterPressure(this.pedals.brake)
    const rearTarget = rearPressure(master)
    this.brakes.speed = speed
    const abs = this.brakes as unknown as AbsChannel
    const front = this.brakes.axles.front
    const rear = this.brakes.axles.rear
    const hd = h / SUBSTEPS
    this.sumFx.fill(0)
    this.sumFy.fill(0)
    for (let k = 0; k < SUBSTEPS; k++) {
      // Each axle's worst wheel decides its ABS channel, as one wheel speed sensor per axle would.
      front.slip = Math.max(this.brakeSlip(0, d.wheelL), this.brakeSlip(1, d.wheelR))
      rear.slip = Math.max(this.brakeSlip(2, v.wheelSpeed[2]), this.brakeSlip(3, v.wheelSpeed[3]))
      abs.antiLock(front, master, hd, inputs.abs)
      abs.antiLock(rear, rearTarget, hd, inputs.abs)
      const tf = frontBrake(front.pressure).torque
      const tr = rearBrake(rear.pressure).torque + BRAKE_HEAT.handbrake * clamp01(inputs.handbrake)
      // Front wheels through the driveline.
      const load = d.load
      this.wheelTorque(0, d.wheelL, tf, hd)
      load.torqueL = wheelOut.torque
      load.stiffL = wheelOut.stiff
      this.wheelTorque(1, d.wheelR, tf, hd)
      load.torqueR = wheelOut.torque
      load.stiffR = wheelOut.stiff
      d.update(DRIVELINE_STEP, this.pedals)
      this.brakeHeat(0, d.wheelL, hd)
      this.brakeHeat(1, d.wheelR, hd)
      // Rear wheels on their own.
      for (let i = 2; i < 4; i++) {
        this.wheelTorque(i, v.wheelSpeed[i], tr, hd)
        v.wheelSpeed[i] += (hd * wheelOut.torque) / (J_WHEEL + hd * wheelOut.stiff)
        this.brakeHeat(i, v.wheelSpeed[i], hd)
      }
      this.engineAngle += d.engine * hd
      this.inputAngle += d.input * hd
      this.carrierAngle += d.wheel * hd
    }
    v.wheelSpeed[0] = d.wheelL
    v.wheelSpeed[1] = d.wheelR
    for (let i = 0; i < 4; i++) {
      v.fx[i] = this.sumFx[i] / SUBSTEPS
      v.fy[i] = this.sumFy[i] / SUBSTEPS
      this.spin[i] += v.wheelSpeed[i] * h
      // Air cools the brakes, better when moving.
      const T = this.brakeTemp[i]
      this.brakeTemp[i] = T - (T - this.ambient) * h * (BRAKE_HEAT.cooling + BRAKE_HEAT.coolingPerSpeed * speed)
    }
    const resets = v.resets
    v.integrate(h, this.ground)
    if (v.resets !== resets) this.stopWheels()
    this.movables.step(h, v, this.ground)

    // Engine heat into the coolant: about as much as the useful work (TEST_DRIVE 4.8), so the combustion power.
    this.fuelUsed += d.fuelFlow * h
    // The car gets lighter by each whole litre burnt (not every step: a change of mass starts the watchdog's count again).
    if (this.fuelUsed >= (this.litresOff + 1) * FUEL.density * 1000) {
      this.litresOff = Math.floor(this.fuelUsed / (FUEL.density * 1000))
      v.setMass({ fuel: Math.max(0, FUEL.start - this.litresOff / FUEL.litres), load: v.massState.load })
    }
    this.coolHeat += Math.max(0, d.combustionTorque * d.engine) * h
    this.coolTime += h
    if (this.coolTime >= 0.05) {
      this.cooling.update(this.coolTime, {
        rpm: d.state === 'off' ? 0 : Math.max(0, d.rpm),
        speed: speed * 3.6,
        heat: this.coolHeat / this.coolTime,
        outside: this.ambient,
        heaterAir: 0,
        heaterAirIn: this.ambient,
      })
      this.coolHeat = 0
      this.coolTime = 0
    }
    this.watch(h, speed)
  }

  /** Slip the ABS sees on one wheel: positive when it turns slower than the road goes by, going either way. */
  private brakeSlip(i: number, omega: number) {
    const sign = this.vehicle.vx[i] < 0 ? -1 : 1
    const v = sign * this.vehicle.vx[i]
    const rim = sign * omega * TYRE.radius
    return Math.max(-1, Math.min(1, (v - rim) / Math.max(v, rim, 2)))
  }

  /**
   * Outside torque on wheel i at speed omega and its stiffness: the tyre (whose forces are summed for the body), the
   * brake and the rolling resistance. Brake and rolling resistance are friction, taken as a damper whose rate is
   * their torque over the wheel speed, so treated implicitly they bring a wheel to rest and hold it, never reverse it.
   */
  private wheelTorque(i: number, omega: number, brakeTorque: number, hd: number) {
    const v = this.vehicle
    const t = tyreForces(this.tyre[i], v.load[i], v.vx[i], v.vy[i], omega, v.surface[i], this.patch[i], hd, this.slip[i], v.grip[i])
    this.sumFx[i] += t.fx
    this.sumFy[i] += t.fy
    const r = TYRE.radius
    const braking = brakeTorque * fade(this.brakeTemp[i])
    this.brakeTorque[i] = braking
    const surface = v.surface[i]
    const rolling = (isLoose(surface) ? looseRolling(surface.rolling, v.load[i], slideShare(v.vx[i], v.vy[i], omega)) : surface.rolling) * v.load[i] * r
    // Rolling resistance holds at rest like a brake (it once faded out below 1 rad/s, which made it a damper: a car
    // in neutral rolled down any slope, 13 cm/s on the yard's 0.5 %, where a real one stands until the slope passes
    // the surface's rolling coefficient, 1.2 % on asphalt).
    const friction = (braking + rolling) / Math.max(Math.abs(omega), HOLD)
    wheelOut.torque = -r * t.fx - friction * omega
    wheelOut.stiff = r * t.dfx + friction
  }

  /** The brake's friction work goes into its disc or drum. */
  private brakeHeat(i: number, omega: number, hd: number) {
    const w = Math.abs(omega)
    const torque = Math.min(this.brakeTorque[i], (this.brakeTorque[i] / Math.max(w, HOLD)) * w)
    const capacity = (i < 2 ? BRAKE_SPEC.heatCapacity.front : BRAKE_SPEC.heatCapacity.rear) / 2
    this.brakeTemp[i] += (torque * w * hd) / capacity
  }

  private event(kind: TestDriveEventKind, index: number, value = 0) {
    this.frame.events.push({ kind, index, time: this.time, speedKmh: this.vehicle.forwardSpeed * 3.6, value })
  }

  /** Raw events for the moments watcher (TEST_DRIVE 6.3), each raised once as its condition starts. */
  private watch(h: number, speed: number) {
    const v = this.vehicle
    const d = this.drivetrain
    const f = this.flags
    for (const e of v.events) this.event(e.kind, e.index)
    v.events.length = 0
    if (this.lastState === 'running' && d.state === 'off' && d.gear !== 'N') this.event('stall', -1, this.frame.slope)
    this.lastState = d.state
    for (let i = 0; i < 4; i++) {
      this.airTime[i] = v.load[i] > 0 ? 0 : this.airTime[i] + h
      if (this.airTime[i] >= 0.2 && this.airTime[i] - h < 0.2) this.event('wheelInAir', i)
    }
    const spinning = Math.max(this.tyre[0].kappa, this.tyre[1].kappa) > 0.25 && d.gear !== 'N' && speed > 0.5
    f.spin = spinning ? f.spin + h : 0
    if (f.spin >= 0.1 && f.spin - h < 0.1) this.event('wheelspin', this.tyre[0].kappa > this.tyre[1].kappa ? 0 : 1, this.frame.slope)
    const absOn = this.brakes.axles.front.abs !== 'off' || this.brakes.axles.rear.abs !== 'off'
    if (absOn && !f.abs) this.event('abs', this.brakes.axles.front.abs !== 'off' ? 0 : 2)
    f.abs = absOn
    const hot = Math.max(this.brakeTemp[0], this.brakeTemp[1])
    if (hot > BRAKE_HEAT.fadeStart && !f.fade) this.event('fade', 0, hot)
    f.fade = hot > BRAKE_HEAT.fadeStart - (f.fade ? 20 : 0)
    if (this.cooling.opening > 0.1 && !f.thermostat) this.event('thermostat', -1, this.cooling.engine)
    f.thermostat = this.cooling.opening > (f.thermostat ? 0.05 : 0.1)
    if (this.cooling.fan && !f.fans) this.event('fans', -1, this.cooling.engine)
    f.fans = this.cooling.fan
    const limiter = d.rpm > 6380
    if (limiter && !f.limiter) this.event('revLimiter', -1, d.rpm)
    f.limiter = limiter
    const gear = d.gear
    const lugging = d.state === 'running' && typeof gear === 'number' && gear >= 3 && d.rpm < 1300 && this.pedals.throttle > 0.8
    f.lugging = lugging ? f.lugging + h : 0
    if (f.lugging >= 0.5 && f.lugging - h < 0.5) this.event('lugging', -1, d.rpm)
    // Understeer: the front tyres' slip angle well above the rear's (TEST_DRIVE 6.3), for 0.3 s at speed.
    const front = (Math.abs(this.tyre[0].alpha) + Math.abs(this.tyre[1].alpha)) / 2
    const rear = (Math.abs(this.tyre[2].alpha) + Math.abs(this.tyre[3].alpha)) / 2
    const wide = speed > 8 && front > UNDERSTEER.front && front - rear > UNDERSTEER.margin
    f.understeer = wide ? f.understeer + h : 0
    if (f.understeer >= 0.3 && f.understeer - h < 0.3) this.event('understeer', 0, (front * 180) / Math.PI)
  }

  /** Copies the state into `frame`. */
  private publish() {
    const fr = this.frame
    const v = this.vehicle
    const d = this.drivetrain
    fr.time = this.time
    v.origin(fr.position)
    const q = v.q
    fr.quaternion[0] = q[1]
    fr.quaternion[1] = q[2]
    fr.quaternion[2] = q[3]
    fr.quaternion[3] = q[0]
    fr.gltfPosition[0] = fr.position[0]
    fr.gltfPosition[1] = fr.position[2]
    fr.gltfPosition[2] = -fr.position[1]
    // (x, y, z) → (x, z, −y) is a −90° turn about X: q_gltf = q_c ⊗ q.
    const s = Math.SQRT1_2
    fr.gltfQuaternion[0] = s * (q[1] - q[0]) // x
    fr.gltfQuaternion[1] = s * (q[2] + q[3]) // y
    fr.gltfQuaternion[2] = s * (q[3] - q[2]) // z
    fr.gltfQuaternion[3] = s * (q[0] + q[1]) // w
    fr.velocity.set(v.vel)
    fr.speed = v.forwardSpeed
    fr.speedKmh = fr.speed * 3.6
    const R = v.R
    fr.heading = v.heading
    fr.pitch = Math.asin(Math.max(-1, Math.min(1, R[8])))
    fr.roll = Math.asin(Math.max(-1, Math.min(1, R[6])))
    // The ground's slope along the car: from the front and rear contact heights.
    const cp = v.contactPoint
    const dz = (cp[2] + cp[5]) / 2 - (cp[8] + cp[11]) / 2
    const dh = Math.hypot((cp[0] + cp[3]) / 2 - (cp[6] + cp[9]) / 2, (cp[1] + cp[4]) / 2 - (cp[7] + cp[10]) / 2)
    fr.slope = dh > 0.5 ? (100 * dz) / dh : 0
    fr.travel.set(v.travel)
    fr.travelRate.set(v.travelRate)
    fr.wheelSteer.set(v.steer)
    fr.wheelAngle.set(this.spin)
    fr.wheelSpeed.set(v.wheelSpeed)
    fr.load.set(v.load)
    for (let i = 0; i < 4; i++) {
      fr.forceAlong[i] = v.fx[i]
      fr.forceAcross[i] = v.fy[i]
      fr.slip[i] = this.tyre[i].kappa
      fr.slipAngle[i] = this.tyre[i].alpha
      fr.surface[i] = v.surface[i].id
      fr.grounded[i] = v.load[i] > 0 ? 1 : 0
      fr.brakeFade[i] = fade(this.brakeTemp[i])
    }
    fr.contact.set(v.contactPoint)
    fr.atStop.set(v.atStop)
    fr.brakeTorque.set(this.brakeTorque)
    fr.brakeTemp.set(this.brakeTemp)
    fr.pressure.front = this.brakes.axles.front.pressure / 1e5
    fr.pressure.rear = this.brakes.axles.rear.pressure / 1e5
    fr.abs.front = this.brakes.axles.front.abs
    fr.abs.rear = this.brakes.axles.rear.abs
    fr.steering = this.steerState
    fr.engineAngle = this.engineAngle
    fr.inputAngle = this.inputAngle
    fr.carrierAngle = this.carrierAngle
    fr.rpm = d.rpm
    fr.inputRpm = d.input * RPM
    fr.carrierRpm = d.wheel * RPM
    fr.gear = d.gear
    fr.engine = d.state
    fr.clutch = d.clutchState(this.pedals)
    fr.clutchTorque = d.clutchTorque
    fr.clutchHeat = d.clutchHeat
    fr.engineTorque = d.engineTorque
    fr.pedals.throttle = this.pedals.throttle
    fr.pedals.brake = this.pedals.brake
    fr.pedals.clutch = this.pedals.clutch
    fr.pedals.handbrake = clamp01(this.inputs.handbrake)
    fr.coolant = this.cooling.engine
    fr.radiator = this.cooling.radiator
    fr.thermostat = this.cooling.opening
    fr.fan = this.cooling.fan
    fr.fuelFlow = d.fuelFlow
    fr.fuelUsed = this.fuelUsed
    fr.mass = v.mass
    fr.carLoad = v.massState.load
    fr.underbody.set(v.underbodyLoad)
    fr.solidForce = v.solidForce
    fr.message = d.message
    fr.messageTime = d.messageTime
    fr.paused = this.paused
    fr.timeScale = this.timeScale
    fr.righting = v.isRighting
  }
}

/** Shared result of `wheelTorque`. */
const wheelOut = { torque: 0, stiff: 0 }

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

function newFrame(steering: SteeringState, underbody: number): TestDriveFrame {
  const f4 = () => new Float64Array(4)
  return {
    time: 0,
    position: new Float64Array(3),
    quaternion: new Float64Array([0, 0, 0, 1]),
    gltfPosition: new Float64Array(3),
    gltfQuaternion: new Float64Array([0, 0, 0, 1]),
    velocity: new Float64Array(3),
    speed: 0,
    speedKmh: 0,
    heading: 0,
    pitch: 0,
    roll: 0,
    slope: 0,
    travel: f4(),
    travelRate: f4(),
    wheelSteer: f4(),
    wheelAngle: f4(),
    wheelSpeed: f4(),
    load: f4(),
    forceAlong: f4(),
    forceAcross: f4(),
    slip: f4(),
    slipAngle: f4(),
    surface: new Int32Array(4),
    grounded: new Uint8Array(4),
    contact: new Float64Array(12),
    atStop: new Int8Array(4),
    brakeTorque: f4(),
    brakeTemp: f4(),
    brakeFade: f4(),
    pressure: { front: 0, rear: 0 },
    abs: { front: 'off', rear: 'off' },
    steering,
    engineAngle: 0,
    inputAngle: 0,
    carrierAngle: 0,
    rpm: 0,
    inputRpm: 0,
    carrierRpm: 0,
    gear: 'N',
    engine: 'off',
    clutch: 'engaged',
    clutchTorque: 0,
    clutchHeat: 0,
    engineTorque: 0,
    pedals: { throttle: 0, brake: 0, clutch: 0, handbrake: 0 },
    coolant: 20,
    radiator: 20,
    thermostat: 0,
    fan: false,
    fuelFlow: 0,
    fuelUsed: 0,
    mass: VEHICLE.mass,
    carLoad: 'driver',
    underbody: new Float64Array(underbody),
    solidForce: 0,
    message: '',
    messageTime: 0,
    events: [],
    paused: false,
    timeScale: 1,
    righting: false,
  }
}

export { OPEN_START, VEHICLE }
