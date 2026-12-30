/**
 * The climate system as a whole: the air conditioning (aircon.ts) and the engine's coolant (cooling.ts), joined where they meet
 * in the car. At the heater core: it only warms the air once the engine has warmed the coolant, and every watt it gives the
 * cabin comes out of the coolant. At the radiator: the condenser in front of it warms the air that comes through. And at the
 * belt: the compressor takes its power from the engine (beltEngine.ts), which burns more fuel for it and so warms the coolant
 * more. The Climate and the Cooling view both run this.
 */
import { AirCon, type AcInputs } from './aircon.ts'
import { BeltEngine } from './beltEngine.ts'
import { EngineCooling } from './cooling.ts'

/** Heat the engine gives its coolant at an engine speed, W, and the road speed that goes with it, km/h. */
export const engineHeat = (rpm: number) => (rpm <= 0 ? 0 : Math.max(0, 4000 + (rpm - 850) * 5.7))
export const roadSpeed = (rpm: number) => (rpm <= 900 ? 0 : (rpm - 850) / 31.5)

export class Climate {
  air: AirCon
  coolant: EngineCooling
  /** The engine at the other end of the belt; only `run` turns it. */
  engine: BeltEngine

  /** A car that has stood outside: in the sun on a warm day the cabin is hotter than the air. */
  constructor(outside: number, { cabin = outside + (outside > 15 ? 10 : 3), rpm = 0 } = {}) {
    this.air = new AirCon(outside, cabin)
    this.coolant = new EngineCooling(outside)
    this.engine = new BeltEngine(rpm)
  }

  /**
   * One frame of the Climate view: the engine, held at `input.engineRpm`, feels the compressor and turns it at the speed it
   * really has. The engine runs in real time, like the clutch; pressures and temperatures `timeScale` times faster.
   */
  run(dt: number, timeScale: number, input: AcInputs) {
    this.engine.update(dt, input.engineRpm, this.air.power)
    this.update(dt * timeScale, { ...input, ac: input.ac && this.engine.running, engineRpm: this.engine.rpm })
  }

  /** `driving` says how fast the car goes and what heat the engine makes, where that does not follow from the engine's speed (the Cooling view). */
  update(dt: number, input: AcInputs, driving?: { speed: number; heat: number }) {
    const steps = Math.max(1, Math.ceil(dt / 0.05))
    const h = dt / steps
    const rpm = input.engineRpm
    const speed = driving ? driving.speed : roadSpeed(rpm)
    const heat = driving ? driving.heat : engineHeat(rpm)
    for (let i = 0; i < steps; i++) {
      this.coolant.step(h, {
        rpm, speed, outside: input.outside,
        // Of the fuel burnt to turn the compressor, about as much heat goes into the coolant as work into the belt.
        heat: heat + this.air.power,
        heaterAir: this.air.heaterAir, heaterAirIn: this.air.afterEvap,
        airCon: input.ac && input.fan > 0, condenser: this.air.shed,
      })
      this.air.step(h, { ...input, core: this.coolant.heater })
    }
  }
}
