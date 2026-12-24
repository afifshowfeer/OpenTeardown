/**
 * Phase 3's bench rig: engine, clutch, gear lever and the whole driveline (gearbox, transfer case, differentials, locks,
 * propshafts, hub reductions) on the eight-wheel ground (lib/eightWheels.ts). The driver works a Controls record, as every
 * driver and assist does; the phase 2 scripted drivers (drivers.ts) drive it as they drive the gearbox bench.
 *
 * On this bench, as on the gearbox bench, `controls.brake` is the service brakes' whole torque at the wheels, N·m, shared
 * by the eight (phase 4 makes it a pedal with air); `parkBrake` puts the spring brakes on axles 3 and 4. One step is
 * DRIVELINE_STEP. Everything that changes lives in one buffer.
 */

import { BRAKES, TYRE } from '../../../src/spec.ts'
import {
  DRIVELINE_STEP, StateLayout, WHEELS, addFriction, newControls, newDrivelineOutput, newWheelLoads, type Controls,
} from '../../../src/sim/contracts.ts'
import { Engine } from '../../../src/sim/engine.ts'
import { Clutch, clutchEngagement } from '../../../src/sim/clutch.ts'
import { Driveline, type DriveInputs } from '../../../src/sim/driveline.ts'
import { Shifter, selection } from '../../../src/sim/shifter.ts'
import { RPM } from '../../../src/sim/table.ts'
import { EightWheelGround, type GroundSetup } from './eightWheels.ts'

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
  /** Air for the range, splitter and locks, bar. */
  air = 8
  time = 0
  private readonly inputs: DriveInputs = {
    clutchTorque: 0, clutchBrake: 0, want: 0, range: 0, split: 0, air: 8, heading: 0, locks: 0, frontDrive: 0,
  }

  constructor(setup: GroundSetup) {
    this.engine = new Engine(this.layout)
    this.clutch = new Clutch(this.layout)
    this.shifter = new Shifter(this.layout)
    this.driveline = new Driveline(this.layout)
    this.ground = new EightWheelGround(this.layout, setup)
    this.buffer = this.layout.allocate()
    this.engine.bind(this.layout, this.buffer)
    this.clutch.bind(this.layout, this.buffer)
    this.shifter.bind(this.layout, this.buffer)
    this.driveline.bind(this.layout, this.buffer)
    this.ground.bind(this.layout, this.buffer)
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

  step(h = DRIVELINE_STEP) {
    const c = this.controls
    const e = this.engine
    const line = this.driveline
    const box = line.gearbox
    e.computeTorque(h, {
      throttle: c.throttle, stalk: c.engineBrake, key: c.key, handThrottle: c.handThrottle,
      clutchEngagement: clutchEngagement(c.clutch), speedKmh: this.speedKmh,
    })
    const we = e.omega
    const wi = box.input
    const tc = this.clutch.computeTorque(c.clutch, we, wi)
    const brakeCap = this.clutch.brakeCapacity(c.clutch, box.neutral)
    this.shifter.step(h, c, box)

    // The tyres, then the brakes, on each wheel.
    const g = this.ground, loads = this.loads
    for (let i = 0; i < WHEELS; i++) {
      const w = line.wheelSpeed(i)
      g.tyre(i, w, h, loads)
      let cap = c.brake / WHEELS
      if (c.parkBrake > 0.5 && i >= 4) cap += BRAKES.springTorque
      if (cap > 0) addFriction(loads, i, cap, w)
    }
    const inp = this.inputs
    inp.clutchTorque = tc
    inp.clutchBrake = brakeCap
    inp.want = this.shifter.want
    inp.range = c.range
    inp.split = c.split
    inp.air = this.air
    inp.heading = this.shifter.heading
    inp.locks = c.locks
    inp.frontDrive = c.frontDrive
    line.step(h, inp, loads, this.out)
    for (let i = 0; i < WHEELS; i++) g.settle(i, line.wheelSpeed(i), h)
    g.advance(h)
    e.integrate(h, tc)
    this.clutch.heat(h, we, wi, brakeCap, Math.abs(this.speed) > 0.3)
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
