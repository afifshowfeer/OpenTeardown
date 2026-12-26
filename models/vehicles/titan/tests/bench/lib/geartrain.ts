/**
 * Phase 2's bench: the engine, clutch, gear lever and 18-speed gearbox on a rolling road. The truck's mass is reflected
 * at the gearbox's output through the axle ratio (until phase 7 joins the real driveline), with the grade, air drag,
 * rolling resistance and the service brakes at the wheels; the axles' and hubs' losses are one efficiency (provisional,
 * bench only: phase 3 models them). The driver works a Controls record, as every driver and assist does.
 *
 * One step is DRIVELINE_STEP. Everything that changes lives in one buffer.
 */

import { AERO, AXLE_RATIO, G, TYRE } from '../../../src/spec.ts'
import { DRIVELINE_STEP, StateLayout, newControls, type Controls } from '../../../src/sim/contracts.ts'
import { Engine } from '../../../src/sim/engine.ts'
import { Clutch, clutchEngagement } from '../../../src/sim/clutch.ts'
import { Gearbox, type OutputLoad } from '../../../src/sim/gearbox.ts'
import { Shifter, selection } from '../../../src/sim/shifter.ts'
import { RPM } from '../../../src/sim/table.ts'

export interface RoadSetup {
  mass: number
  /** Rise over run, positive uphill. */
  grade?: number
  /** Axles' and hubs' efficiency (drive and overrun). */
  eta?: number
  rolling?: number
  /** Air pressure for the range and splitter, bar. */
  air?: number
}

const R = TYRE.rollingRadius

export class Geartrain {
  readonly layout = new StateLayout()
  readonly engine: Engine
  readonly clutch: Clutch
  readonly shifter: Shifter
  readonly gearbox: Gearbox
  readonly buffer: Float64Array
  readonly controls: Controls = newControls()
  readonly road: Required<RoadSetup>
  time = 0
  private readonly load: OutputLoad = { inertia: 0, torque: 0, stiff: 0 }

  constructor(road: RoadSetup) {
    this.road = { grade: 0, eta: 0.93, rolling: 0.006, air: 8, ...road }
    this.engine = new Engine(this.layout)
    this.clutch = new Clutch(this.layout)
    this.shifter = new Shifter(this.layout)
    this.gearbox = new Gearbox(this.layout)
    this.buffer = this.layout.allocate()
    this.engine.bind(this.layout, this.buffer)
    this.clutch.bind(this.layout, this.buffer)
    this.shifter.bind(this.layout, this.buffer)
    this.gearbox.bind(this.layout, this.buffer)
    this.engine.reset()
    this.clutch.reset()
    this.shifter.reset()
    this.gearbox.reset()
    this.controls.key = 1
    this.controls.parkBrake = 0
  }

  get speed() { return (this.gearbox.output / AXLE_RATIO) * R }
  get speedKmh() { return this.speed * 3.6 }

  /**
   * Starts with the engine running, in a gear (0 neutral) at a road speed, the lever, switch and button where that gear
   * puts them and every shaft turning together (the engine with the input when in gear; at idle in neutral).
   */
  start(gear: number, kmh = 0) {
    const outW = ((kmh / 3.6) / R) * AXLE_RATIO
    this.gearbox.setGear(gear, outW)
    const sel = selection(gear)
    this.shifter.setNow(sel.main)
    this.controls.range = sel.range
    this.controls.split = sel.split
    this.engine.startRunning()
    if (gear === 0) this.gearbox.input = this.engine.omega
    else if (kmh > 0) this.engine.omega = this.gearbox.input
    else this.controls.clutch = 1 // in gear at a standstill: the clutch held down
  }

  step(h = DRIVELINE_STEP) {
    const c = this.controls
    const e = this.engine
    const box = this.gearbox
    e.computeTorque(h, {
      throttle: c.throttle, stalk: c.engineBrake, key: c.key, handThrottle: c.handThrottle,
      clutchEngagement: clutchEngagement(c.clutch), speedKmh: this.speedKmh,
    })
    const we = e.omega
    const wi = box.input
    const tc = this.clutch.computeTorque(c.clutch, we, wi)
    const brakeCap = this.clutch.brakeCapacity(c.clutch, box.neutral)
    this.shifter.step(h, c, box)

    // The road at the output.
    const road = this.road
    const theta = Math.atan(road.grade)
    const v = this.speed
    const resist = road.mass * G * Math.sin(theta) + 0.5 * AERO.density * AERO.cda * v * Math.abs(v)
    // Losses: pushing the truck the drive loses (1 − eta); the road pushing back through them loses too.
    const atOut = (resist * R) / AXLE_RATIO
    this.load.torque = -(atOut >= 0 ? atOut / road.eta : atOut * road.eta)
    this.load.inertia = (road.mass * R * R + 8 * TYRE.wheelInertia) / (AXLE_RATIO * AXLE_RATIO)
    const friction = (road.rolling * road.mass * G * Math.cos(theta) * R + c.brake) / AXLE_RATIO
    this.load.stiff = friction / Math.max(Math.abs(box.output), 1e-4)

    box.step(h, { clutchTorque: tc, clutchBrake: brakeCap, want: this.shifter.want, range: c.range, split: c.split, air: road.air, heading: this.shifter.heading }, this.load)
    e.integrate(h, tc)
    this.clutch.heat(h, we, wi, brakeCap, Math.abs(v) > 0.3)
    this.time += h
  }

  /** Engine, input, mainshaft and output speeds, rpm. */
  get rpm() { return this.engine.rpm }
  get inputRpm() { return this.gearbox.input * RPM }
  get mainRpm() { return this.gearbox.mainshaft * RPM }
  get outputRpm() { return this.gearbox.output * RPM }
}
