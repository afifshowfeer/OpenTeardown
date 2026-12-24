/**
 * Phase 3's bench rig: engine, clutch, gear lever and the whole driveline (gearbox, transfer case, differentials, locks,
 * propshafts, hub reductions) on the eight-wheel ground (lib/eightWheels.ts). The driver works a Controls record, as every
 * driver and assist does; the phase 2 scripted drivers (drivers.ts) drive it as they drive the gearbox bench.
 *
 * Without air (phase 3's rig, the default), as on the gearbox bench, `controls.brake` is the service brakes' whole torque at
 * the wheels, N·m, shared by the eight; `parkBrake` puts the spring brakes on axles 3 and 4; `air` is the pressure the
 * range, splitter and locks see. With `{ airBrakes: true }` (phase 4) the air system (air.ts) and the brakes (brakes.ts)
 * join: `controls.brake` is the pedal (0 to 1), `parkBrake` the hand valve, the engine brake stalk is blended with the
 * pedal, the compressor turns with the crank, and the gearbox, locks and clutch assist work on the auxiliary circuit's air.
 * The ground's tyres then stick when a slide ends (`stickAfterSlide`), so a braked truck stays where it stopped.
 * The air and the chambers move once per body step (every SUBSTEPS driveline steps), the brakes' torque every step. One
 * step is DRIVELINE_STEP. Everything that changes lives in one buffer.
 */

import { BRAKES, TYRE } from '../../../src/spec.ts'
import {
  BODY_STEP, DRIVELINE_STEP, StateLayout, SUBSTEPS, WHEELS, addFriction, newControls, newDrivelineOutput, newWheelLoads,
  type Controls,
} from '../../../src/sim/contracts.ts'
import { Air, Circuit } from '../../../src/sim/air.ts'
import { Brakes, retarderReady, type BrakeInputs } from '../../../src/sim/brakes.ts'
import { Engine } from '../../../src/sim/engine.ts'
import { Clutch, clutchEngagement } from '../../../src/sim/clutch.ts'
import { Driveline, type DriveInputs } from '../../../src/sim/driveline.ts'
import { Shifter, selection } from '../../../src/sim/shifter.ts'
import { RPM } from '../../../src/sim/table.ts'
import { EightWheelGround, type GroundSetup } from './eightWheels.ts'

export interface RigOptions {
  /** Phase 4: the air system and air brakes (see above). */
  airBrakes?: boolean
  /** With air: start with every tank empty ("start cold"); else full. */
  startCold?: boolean
}

export class DriveRig {
  readonly layout = new StateLayout()
  readonly engine: Engine
  readonly clutch: Clutch
  readonly shifter: Shifter
  readonly driveline: Driveline
  readonly ground: EightWheelGround
  readonly buffer: Float64Array
  readonly controls: Controls = newControls()
  readonly loads = newWheelLoads()
  readonly out = newDrivelineOutput()
  /** Without the air system: air for the range, splitter and locks, bar. */
  air = 8
  /** With it (options.airBrakes): the air system and the brakes; else null. */
  readonly airSystem: Air | null = null
  readonly brakes: Brakes | null = null
  /** Each wheel's spin and the ground's speed under it, for the brakes' ABS. */
  private readonly omega = new Float64Array(WHEELS)
  private readonly groundSpeed = new Float64Array(WHEELS)
  private readonly brakeInputs: BrakeInputs = { pedal: 0, park: 0, stalk: 0, retarderReady: false }
  private sub = 0
  time = 0
  private readonly inputs: DriveInputs = {
    clutchTorque: 0, clutchBrake: 0, want: 0, range: 0, split: 0, air: 8, heading: 0, locks: 0, frontDrive: 0,
  }

  constructor(setup: GroundSetup, options: RigOptions = {}) {
    this.engine = new Engine(this.layout)
    this.clutch = new Clutch(this.layout)
    this.shifter = new Shifter(this.layout)
    this.driveline = new Driveline(this.layout)
    this.ground = new EightWheelGround(this.layout, setup)
    if (options.airBrakes) {
      this.ground.stickAfterSlide = true
      this.airSystem = new Air(this.layout)
      this.brakes = new Brakes(this.layout)
    }
    this.buffer = this.layout.allocate()
    this.engine.bind(this.layout, this.buffer)
    this.clutch.bind(this.layout, this.buffer)
    this.shifter.bind(this.layout, this.buffer)
    this.driveline.bind(this.layout, this.buffer)
    this.ground.bind(this.layout, this.buffer)
    this.airSystem?.bind(this.layout, this.buffer)
    this.brakes?.bind(this.layout, this.buffer)
    this.airSystem?.reset(!options.startCold)
    // Not parked: the spring chambers hold the brakes off with what the parking tank has.
    this.brakes?.reset(false, this.airSystem ? this.airSystem.parking : 0)
    this.engine.reset()
    this.clutch.reset()
    this.shifter.reset()
    this.driveline.reset()
    this.controls.key = 1
    this.controls.parkBrake = 0
  }

  get gearbox() { return this.driveline.gearbox }
  /** The clutch's torque into the gearbox this step, N·m. */
  get clutchTorque() { return this.inputs.clutchTorque }
  /** The truck's speed (at the bogie's middle), m/s and km/h. */
  get speed() { return this.ground.speed }
  get speedKmh() { return this.ground.speed * 3.6 }

  /**
   * Starts with the engine running, in a gear (0 neutral) at a road speed, the front drive in or out, every shaft turning
   * with the wheels (the engine with the input when in gear; at idle in neutral), the lever, switch and button where that
   * gear puts them. In gear at a standstill the clutch is held down.
   */
  start(gear: number, kmh = 0, frontDrive = 1) {
    this.driveline.setRolling(gear, kmh, frontDrive)
    this.ground.speed = kmh / 3.6
    const sel = selection(gear)
    this.shifter.setNow(sel.main)
    this.controls.range = sel.range
    this.controls.split = sel.split
    this.controls.frontDrive = frontDrive
    this.engine.startRunning()
    if (gear === 0) this.gearbox.input = this.engine.omega
    else if (kmh > 0) this.engine.omega = this.gearbox.input
    else this.controls.clutch = 1
    this.driveline.sys.invalidate()
  }

  /** The clutch pedal's travel: the driver's foot, less without the air's assist. */
  get clutchPedal() { return this.airSystem ? this.airSystem.clutchPedal(this.controls.clutch) : this.controls.clutch }

  step(h = DRIVELINE_STEP) {
    const c = this.controls
    const e = this.engine
    const line = this.driveline
    const box = line.gearbox
    const air = this.airSystem, brakes = this.brakes
    const pedal = this.clutchPedal
    const engagement = clutchEngagement(pedal)
    if (air && brakes && this.sub === 0) {
      // Once per body step: the brakes (blending, valve, ABS, chambers), then the compressor and valves.
      const bi = this.brakeInputs
      bi.pedal = c.brake
      bi.park = c.parkBrake
      bi.stalk = c.engineBrake
      bi.retarderReady = retarderReady(e, c.throttle, engagement)
      for (let i = 0; i < WHEELS; i++) {
        this.omega[i] = line.wheelSpeed(i)
        this.groundSpeed[i] = this.ground.contactSpeed(i)
      }
      brakes.step(BODY_STEP, bi, air, this.omega, this.groundSpeed)
      air.step(BODY_STEP, { rpm: e.rpm, horn: c.horn, clutch: c.clutch })
    }
    e.computeTorque(h, {
      throttle: c.throttle, stalk: brakes ? brakes.stalk : c.engineBrake, key: c.key, handThrottle: c.handThrottle,
      clutchEngagement: engagement, speedKmh: this.speedKmh,
    })
    const we = e.omega
    const wi = box.input
    const tc = this.clutch.computeTorque(pedal, we, wi)
    const brakeCap = this.clutch.brakeCapacity(pedal, box.neutral)
    this.shifter.step(h, c, box)

    // The tyres, then the brakes, on each wheel.
    const g = this.ground, loads = this.loads
    for (let i = 0; i < WHEELS; i++) {
      const w = line.wheelSpeed(i)
      g.tyre(i, w, h, loads)
      if (brakes) brakes.apply(loads, i, w, h)
      else {
        let cap = c.brake / WHEELS
        if (c.parkBrake > 0.5 && i >= 4) cap += BRAKES.springTorque
        if (cap > 0) addFriction(loads, i, cap, w)
      }
    }
    const inp = this.inputs
    inp.clutchTorque = tc
    inp.clutchBrake = brakeCap
    inp.want = this.shifter.want
    inp.range = c.range
    inp.split = c.split
    inp.air = air ? air.pressure(Circuit.auxiliary) : this.air
    inp.heading = this.shifter.heading
    inp.locks = c.locks
    inp.frontDrive = c.frontDrive
    line.step(h, inp, loads, this.out)
    for (let i = 0; i < WHEELS; i++) g.settle(i, line.wheelSpeed(i), h)
    g.advance(h)
    e.integrate(h, tc)
    this.clutch.heat(h, we, wi, brakeCap, Math.abs(this.speed) > 0.3)
    this.sub = (this.sub + 1) % SUBSTEPS
    if (air && this.sub === 0) air.watch(box, line)
    this.time += h
  }

  /** Runs for `seconds`, calling `each` after every step if given. */
  run(seconds: number, each?: () => void) {
    const end = this.time + seconds - 1e-9
    while (this.time < end) {
      this.step()
      each?.()
    }
  }

  get rpm() { return this.engine.rpm }
  get inputRpm() { return this.gearbox.input * RPM }
  get mainRpm() { return this.gearbox.mainshaft * RPM }
  get outputRpm() { return this.gearbox.output * RPM }
  /** Wheel i's surface speed less the ground's under it, m/s. */
  slipSpeed(i: number) { return this.driveline.wheelSpeed(i) * TYRE.rollingRadius - this.ground.contactSpeed(i) }
}
