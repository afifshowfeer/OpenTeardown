/**
 * The turbocharger (TRUCK.md 2.2, 3.1): boost, and the air it lets the engine burn fuel with.
 *
 * Boost follows a first-order lag towards the boost the exhaust can make for the fuel asked for at this rpm (full boost at
 * full fuel, spec TURBO.boostFull), with a time constant that shrinks as the exhaust flow grows with rpm (TURBO.tau). The
 * engine may burn only as much fuel as the air allows (the smoke limit): 45 % of full torque with no boost, all of it at full
 * boost. So floor the accelerator at 1,000 rpm and the torque comes in over about 1.2 s: turbo lag.
 *
 * The target is the boost for the fuel *asked for*, not the fuel burnt: the time constant then alone sets the lag, which is
 * how spec.ts's figures were stated (time to 90 % torque). provisional
 *
 * State lives in the truck's buffer (contracts.ts StateLayout). No allocation in `step`.
 */

import { TURBO } from '../spec.ts'
import { lookup } from './table.ts'
import type { StateLayout, StateSlice } from './contracts.ts'

/** Boost at full load in steady running, bar. */
export function boostFull(rpm: number) {
  return lookup(TURBO.boostFull.rpm, TURBO.boostFull.bar, rpm)
}

/** The boost's time constant at an rpm, s. */
export function boostTau(rpm: number) {
  return lookup(TURBO.tau.rpm, TURBO.tau.s, rpm)
}

/** Share of full-load torque the air allows at a boost and rpm (the smoke limit). */
export function smokeShare(boost: number, rpm: number) {
  const full = boostFull(rpm)
  const b = full > 0 ? Math.min(1, Math.max(0, boost / full)) : 1
  return TURBO.smokeFloor + (1 - TURBO.smokeFloor) * b
}

const BOOST = 0

export class Turbo {
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(1)

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('turbo', 1)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  /** Boost above the air, bar. */
  get boost() {
    return this.s[BOOST]
  }

  set boost(bar: number) {
    this.s[BOOST] = bar
  }

  /** Moves the boost by h towards what `fuelShare` (0 to 1 of full fuel) at `rpm` makes. */
  step(h: number, rpm: number, fuelShare: number) {
    const target = boostFull(rpm) * Math.min(1, Math.max(0, fuelShare))
    const k = Math.min(1, h / boostTau(rpm))
    this.s[BOOST] += (target - this.s[BOOST]) * k
  }
}
