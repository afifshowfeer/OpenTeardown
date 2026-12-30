/**
 * A small model of the air conditioning, R134a vapour-compression.
 *
 * The compressor raises the refrigerant's pressure so that it condenses at a temperature above the
 * outside air (and can shed heat there), then the expansion valve drops the pressure so that it boils
 * below the cabin air's temperature (and takes heat from it). Pressures follow the refrigerant's
 * saturation curve at the condenser and evaporator temperatures. Lumped heat balances with time
 * constants: evaporator seconds, cabin minutes. Temperatures °C, pressures bar gauge, powers W.
 * Illustrative values: the car is fictional.
 */

/** R134a saturation: °C, bar absolute. */
const SATURATION: [number, number][] = [
  [-20, 1.33], [-10, 2.01], [0, 2.93], [10, 4.15], [20, 5.72], [30, 7.7], [40, 10.17], [50, 13.18], [60, 16.82], [70, 21.17], [80, 26.33],
]
const ATM = 1.013

/** Linear interpolation in a table whose columns both rise, looked up by either column. */
function interpolate(table: [number, number][], x: number, from: 0 | 1) {
  const to = from === 0 ? 1 : 0
  let i = 1
  while (i < table.length - 1 && table[i][from] < x) i++
  const [a, b] = [table[i - 1], table[i]]
  return a[to] + ((b[to] - a[to]) * (x - a[from])) / (b[from] - a[from])
}

/** Gauge pressure at which R134a boils at a temperature. */
export const saturationPressure = (celsius: number) => interpolate(SATURATION, celsius, 0) - ATM
/** Temperature at which R134a boils at a gauge pressure. */
export const saturationTemperature = (bar: number) => interpolate(SATURATION, bar + ATM, 1)

export const FAN_FLOW = [0, 0.035, 0.06, 0.09, 0.12] // air through the evaporator, kg/s, for fan settings 0 to 4
const CP_AIR = 1005
const EFFECTIVENESS = 0.85 // how close the air leaving the evaporator gets to its temperature
const C_EVAPORATOR = 5000 // J/K: fins, tubes and the refrigerant in them
const C_CABIN = 45000 // J/K: air, seats and trim
const CABIN_LOSS = 40 // W/K through glass and body
const SUN = 450 // W of sunshine through the glass
export const PULLEY_RATIO = 1.127
/** The thermostat on the evaporator stops the compressor below this, to keep it from icing, and starts it above the second. */
export const CUT_OUT = 1
export const CUT_IN = 4
export const HIGH_CUT_OUT = 28 // bar: a pressure switch stops the compressor if the condenser cannot shed the heat

export interface AcInputs {
  ac: boolean
  /** Blower setting, 0 off to 4 full. */
  fan: number
  /** Recirculate cabin air instead of drawing in outside air. */
  recirculate: boolean
  outside: number
  engineRpm: number
  /** The temperature knob: where the blend door sits, 0 sending all the air past the heater core (full
   * cold) to 1 sending it all through (full hot). */
  blend?: number
  /** Temperature of the heater core, from the engine's coolant, °C. */
  core?: number
}

/** How close the air leaving the heater core gets to the core's temperature. */
export const HEATER_EFFECTIVENESS = 0.65

export class AirCon {
  cabin: number
  evaporator: number
  condenser: number
  high: number
  low: number
  clutch = false
  /** Why the clutch is off while cooling is wanted, if it is. */
  stopped: '' | 'cold' | 'pressure' = ''
  /** Heat taken from the air and power the compressor draws from the engine, W. */
  cooling = 0
  power = 0
  /** Heat the condenser gives the outside air, W: the cabin's and the compressor's work. It goes on to the radiator behind it. */
  shed = 0
  /** Air leaving the vents and entering the evaporator, °C. */
  vent: number
  intake: number
  /** Air after the evaporator, and after the heater core for the share that goes through it, °C. */
  afterEvap: number
  heaterOut: number
  /** Air through the heater core, kg/s, and the heat it picks up there, W. */
  heaterAir = 0
  heating = 0
  /** Refrigerant flow, kg/s. */
  flow = 0
  cycles = 0

  constructor(outside = 35, cabin = outside + 10) {
    this.cabin = cabin
    this.evaporator = cabin
    this.condenser = outside
    this.high = this.low = saturationPressure(outside)
    this.vent = this.intake = this.afterEvap = this.heaterOut = cabin
  }

  update(dt: number, input: AcInputs) {
    const steps = Math.max(1, Math.ceil(dt / 0.05))
    for (let i = 0; i < steps; i++) this.step(dt / steps, input)
  }

  step(dt: number, input: AcInputs) {
    const compressorRpm = input.engineRpm * PULLEY_RATIO
    const wanted = input.ac && input.fan > 0 && input.engineRpm > 0
    // The thermostat and the pressure switch decide whether the clutch is energised.
    if (!wanted) {
      this.clutch = false
      this.stopped = ''
    } else if (this.clutch && this.evaporator < CUT_OUT) {
      this.clutch = false
      this.stopped = 'cold'
    } else if (this.clutch && this.high > HIGH_CUT_OUT) {
      this.clutch = false
      this.stopped = 'pressure'
    } else if (!this.clutch && this.evaporator > CUT_IN && this.high < HIGH_CUT_OUT - 6) {
      if (this.stopped === 'cold') this.cycles++
      this.clutch = true
      this.stopped = ''
    }

    // Compressor: more capacity at higher speed and with warmer gas coming in.
    const speed = Math.min(1.3, compressorRpm / 1500) ** 0.5
    const capacity = this.clutch ? 4200 * speed * Math.max(0.3, 1 + 0.03 * (this.evaporator - 5)) : 0
    this.flow = this.clutch ? 0.028 * speed : 0

    // Evaporator: the air brings heat in, the boiling refrigerant takes it away.
    const air = FAN_FLOW[input.fan] ?? 0
    this.intake = input.recirculate ? this.cabin : input.outside
    const conductance = air * CP_AIR * EFFECTIVENESS + 6
    const fromAir = conductance * (this.intake - this.evaporator)
    this.evaporator += ((fromAir - capacity) / C_EVAPORATOR) * dt
    this.afterEvap = air > 0 ? this.intake - EFFECTIVENESS * (this.intake - this.evaporator) : this.intake
    this.cooling = air * CP_AIR * (this.intake - this.afterEvap)

    // Heater core: the blend door sends a share of the air through it and the rest over it; the two
    // streams mix again before the vents.
    const blend = input.blend ?? 0
    const core = input.core ?? this.afterEvap
    this.heaterAir = air * blend
    this.heaterOut = this.afterEvap + HEATER_EFFECTIVENESS * (core - this.afterEvap)
    this.heating = this.heaterAir * CP_AIR * (this.heaterOut - this.afterEvap)
    this.vent = this.afterEvap + blend * (this.heaterOut - this.afterEvap)

    // Condenser: it sheds the cabin's heat plus the compressor's work, so it runs well above the outside air.
    const cop = Math.min(4, Math.max(1.5, 3 - 0.04 * (this.condenser - this.evaporator - 35)))
    this.power = capacity / cop
    const toAir = 320 + 0.04 * input.engineRpm
    const condenserTarget = input.outside + (capacity + this.power) / toAir
    this.condenser += (condenserTarget - this.condenser) * Math.min(1, dt / 4)
    this.shed = toAir * (this.condenser - input.outside)

    // Pressures follow saturation while running; stopped, they even out through the expansion valve.
    if (this.clutch) {
      this.high += (saturationPressure(this.condenser) - this.high) * Math.min(1, dt / 1.2)
      this.low += (saturationPressure(this.evaporator - 3) - this.low) * Math.min(1, dt / 1.2)
    } else {
      const settle = saturationPressure(Math.min(this.evaporator, this.condenser) + 0.3 * Math.abs(this.condenser - this.evaporator))
      this.high += (Math.max(settle, this.low) - this.high) * Math.min(1, dt / 12)
      this.low += (Math.min(settle, this.high) - this.low) * Math.min(1, dt / 4)
    }

    // Cabin: the vents' air replaces cabin air; heat leaks in from outside and the sun.
    const supply = air * CP_AIR * (this.vent - this.cabin)
    this.cabin += ((supply + CABIN_LOSS * (input.outside - this.cabin) + SUN) / C_CABIN) * dt
  }

  /** Refrigerant temperature in each section of the loop, for colouring it. */
  sections() {
    const boiling = saturationTemperature(this.low)
    const condensing = saturationTemperature(this.high)
    const running = this.clutch
    return {
      discharge: running ? condensing + 28 : this.condenser,
      condenser: running ? condensing + 8 : this.condenser,
      liquid: running ? condensing - 4 : this.condenser,
      evaporator: running ? boiling : this.evaporator,
      suction: running ? boiling + 6 : this.evaporator,
    }
  }
}
