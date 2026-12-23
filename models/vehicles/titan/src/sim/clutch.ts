/**
 * The Titan's clutch (TRUCK.md 2.3, 3.2): twin dry plates, 430 mm, air-assisted pedal, and the clutch brake.
 *
 * - **Clamp** from the pedal as the car's (`clutchEngagement`): nothing above 85 % travel, a long gentle build to full
 *   clamp at 10 %. The air assist only lightens the pedal; it changes nothing here.
 * - **Friction torque** from the crank to the gearbox's input shaft: the clamp's capacity (3,200 N·m, 1.4 times the
 *   engine's) times tanh(slip / 3 rad/s), as the car's. Past 350 °C the facings' friction falls (fade).
 * - **Heat:** the slipping work goes into the plates (18 kJ/K); they cool towards the air. Warning at 250 °C.
 * - **Clutch brake:** in the last 5 % of the pedal's travel, with the main box in neutral, the release bearing presses a
 *   small friction disc against the input shaft (80 N·m), so the shafts stop and a gear can be selected at a standstill.
 *   Floored while the truck rolls in neutral it stops the input shaft anyway (the next gear then cannot be matched), heats
 *   and is reported ("The clutch brake is for a standstill").
 *
 * State lives in the truck's buffer (contracts.ts). No allocation in a step.
 */

import { CLUTCH } from '../spec.ts'
import type { StateLayout, StateSlice } from './contracts.ts'

/** Share of full clamp at a pedal position (0 up, 1 floored). */
export function clutchEngagement(pedal: number) {
  const e = Math.min(1, Math.max(0, (CLUTCH.biteStart - pedal) / CLUTCH.biteSpan))
  return e * e
}

/** The facings' friction share at a temperature, °C. */
export function clutchFade(celsius: number) {
  if (celsius <= CLUTCH.damageC) return 1
  return Math.max(CLUTCH.fadeMin, 1 - ((1 - CLUTCH.fadeMin) * (celsius - CLUTCH.damageC)) / 150)
}

export const ClutchEvent = { none: 0, hot: 1, clutchBrakeMoving: 2 } as const

export const CLUTCH_MESSAGES: Record<number, string> = {
  [ClutchEvent.hot]: 'The clutch is hot: slipping it heats the plates. Use a lower gear, L on a hill.',
  [ClutchEvent.clutchBrakeMoving]: 'The clutch brake is for a standstill: press the clutch only to the floor when stopped.',
}

const TEMP = 0
const BRAKE_TEMP = 1
const TORQUE = 2
const BRAKE_TORQUE = 3
const EVENT = 4
const HOT_LATCH = 5
const BRAKE_LATCH = 6
const SIZE = 7

export class Clutch {
  readonly slice: StateSlice
  private s: Float64Array = new Float64Array(SIZE)

  constructor(layout: StateLayout) {
    this.slice = layout.reserve('clutch', SIZE)
  }

  bind(layout: StateLayout, buffer: Float64Array) {
    this.s = layout.view(buffer, this.slice)
  }

  /** Cold, at the air's temperature: a new drive. */
  reset() {
    this.s.fill(0)
    this.s[TEMP] = CLUTCH.ambientC
    this.s[BRAKE_TEMP] = CLUTCH.ambientC
  }

  /** Plates' temperature, °C; the clutch brake's. */
  get temperature() { return this.s[TEMP] }
  set temperature(c: number) { this.s[TEMP] = c }
  get brakeTemperature() { return this.s[BRAKE_TEMP] }
  /** Torque passed from crank to input shaft this step, N·m; the clutch brake's on the input, N·m (≥ 0). */
  get torque() { return this.s[TORQUE] }
  get brakeTorque() { return this.s[BRAKE_TORQUE] }
  /** This step's event (ClutchEvent), 0 when none. */
  get event() { return this.s[EVENT] }

  /** The friction torque from the crank (engineOmega) to the input shaft (inputOmega) at a pedal position, N·m. */
  computeTorque(pedal: number, engineOmega: number, inputOmega: number) {
    const capacity = CLUTCH.capacity * clutchEngagement(pedal) * clutchFade(this.s[TEMP])
    const t = capacity * Math.tanh((engineOmega - inputOmega) / CLUTCH.slipScale)
    this.s[TORQUE] = t
    return t
  }

  /** The clutch brake's friction capacity on the input shaft, N·m: only with the pedal in its last 5 % and the main box in neutral. */
  brakeCapacity(pedal: number, neutral: boolean) {
    return neutral && pedal >= CLUTCH.brakeFrom ? CLUTCH.brakeTorque : 0
  }

  /**
   * Heat for one step of h: the plates take the clutch's slipping work, the brake disc takes `brakeTorque` × the input
   * shaft's speed. `moving` says the truck is rolling (the brake's use then is reported).
   */
  heat(h: number, engineOmega: number, inputOmega: number, brakeTorque: number, moving: boolean) {
    const s = this.s
    s[EVENT] = ClutchEvent.none
    s[BRAKE_TORQUE] = brakeTorque
    const slipPower = Math.abs(s[TORQUE] * (engineOmega - inputOmega))
    s[TEMP] += h * (slipPower / CLUTCH.heatCapacity - CLUTCH.cooling * (s[TEMP] - CLUTCH.ambientC))
    const brakePower = Math.abs(brakeTorque * inputOmega)
    s[BRAKE_TEMP] += h * (brakePower / CLUTCH.brakeHeatCapacity - CLUTCH.brakeCooling * (s[BRAKE_TEMP] - CLUTCH.ambientC))
    // Each report once as its condition starts, again only after it has cleared.
    if (s[TEMP] > CLUTCH.warnC && !s[HOT_LATCH]) {
      s[HOT_LATCH] = 1
      s[EVENT] = ClutchEvent.hot
    } else if (s[TEMP] < CLUTCH.warnC - 30) s[HOT_LATCH] = 0
    const misuse = moving && brakeTorque > 0
    if (misuse && !s[BRAKE_LATCH]) {
      s[BRAKE_LATCH] = 1
      if (s[EVENT] === ClutchEvent.none) s[EVENT] = ClutchEvent.clutchBrakeMoving
    } else if (!misuse) s[BRAKE_LATCH] = 0
  }
}
