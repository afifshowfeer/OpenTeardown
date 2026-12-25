/**
 * Phase 6's bench rig: the chassis with the driveline replaced by free-rolling wheels (TRUCK.md phase 6). Each wheel is its own
 * inertia (spec TYRE.wheelInertia) turned by its tyre, held back by rolling resistance and a brake of its own; the housings and
 * the frame take no torque from a driveline. As the car's testDrive.ts does it: the tyres at 4 kHz, each wheel stepped implicitly
 * so friction brings it to rest and holds it, the body at 1 kHz.
 */

import type { Ground } from '../../../../aster-a1/src/world/ground.ts'
import { TYRE } from '../../../src/spec.ts'
import { Chassis } from '../../../src/sim/chassis.ts'
import {
  BODY_STEP, SUBSTEPS, WHEELS, addFriction, newDrivelineOutput, newExternalLoad, newWheelLoads, type ExternalLoad,
} from '../../../src/sim/contracts.ts'

export class FreeWheels {
  readonly chassis: Chassis
  readonly loads = newWheelLoads()
  readonly out = newDrivelineOutput()
  /** Each wheel's brake, N·m of friction capacity (a parked truck: every wheel). */
  readonly brake = new Float64Array(WHEELS)
  /** Where the steering is wanted, −1 full right to 1 full left. */
  steer = 0
  /** A pull or push on the frame (truck frame), or null. */
  external: ExternalLoad | null = null
  time = 0

  constructor(chassis: Chassis) {
    this.chassis = chassis
  }

  /** A steady force (truck frame, N) at a point of the frame (truck frame, m), from now on. */
  push(point: readonly number[], force: readonly number[]) {
    const e = this.external ?? (this.external = newExternalLoad())
    e.point.set(point)
    e.force.set(force)
    return e
  }

  step(ground: Ground, h = BODY_STEP) {
    const c = this.chassis
    c.steer(h, this.steer)
    c.contact(ground)
    const hd = h / SUBSTEPS
    // The wheels' speeds are the chassis's (its state: a restored chassis goes on as it was).
    const w = this.out.wheelSpeed
    w.set(c.wheelSpeed)
    const L = this.loads
    for (let k = 0; k < SUBSTEPS; k++) {
      for (let i = 0; i < WHEELS; i++) {
        c.tyreTorque(i, w[i], hd, L)
        addFriction(L, i, c.rollingCapacity(i) + this.brake[i], w[i])
        w[i] += (hd * L.torque[i]) / (TYRE.wheelInertia + hd * L.stiff[i])
      }
    }
    c.wheelSpeed.set(w)
    c.integrate(h, ground, this.out, this.external)
    this.time += h
  }

  run(ground: Ground, seconds: number, each?: (t: number) => void) {
    const n = Math.round(seconds / BODY_STEP)
    for (let s = 0; s < n; s++) {
      this.step(ground)
      if (each) each(this.time)
    }
  }

  /** Stops the wheels (after a reset). */
  stopWheels() {
    this.out.wheelSpeed.fill(0)
    this.chassis.wheelSpeed.fill(0)
  }
}
