/**
 * The climate system as a whole: the air conditioning (aircon.ts) and the engine's coolant
 * (cooling.ts), joined at the heater core. The heater only warms the air once the engine has warmed
 * the coolant, and every watt it gives the cabin comes out of the coolant.
 */
import { AirCon, type AcInputs } from './aircon.ts'
import { EngineCooling } from './cooling.ts'

/** Heat the engine gives its coolant at an engine speed, W, and the road speed that goes with it, km/h. */
export const engineHeat = (rpm: number) => (rpm <= 0 ? 0 : 4000 + (rpm - 850) * 5.7)
export const roadSpeed = (rpm: number) => (rpm <= 900 ? 0 : (rpm - 850) / 31.5)

export class Climate {
  air: AirCon
  coolant: EngineCooling

  /** A car that has stood outside: in the sun on a warm day the cabin is hotter than the air. */
  constructor(outside: number) {
    this.air = new AirCon(outside, outside + (outside > 15 ? 10 : 3))
    this.coolant = new EngineCooling(outside)
  }

  update(dt: number, input: AcInputs) {
    const steps = Math.max(1, Math.ceil(dt / 0.05))
    const h = dt / steps
    const rpm = input.engineRpm
    for (let i = 0; i < steps; i++) {
      this.coolant.step(h, {
        rpm, speed: roadSpeed(rpm), heat: engineHeat(rpm), outside: input.outside,
        heaterAir: this.air.heaterAir, heaterAirIn: this.air.afterEvap,
      })
      this.air.step(h, { ...input, core: this.coolant.heater })
    }
  }
}
