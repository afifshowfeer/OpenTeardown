/**
 * A small model of the engine's cooling system.
 *
 * The belt-driven pump pushes coolant round the water jacket in the block and head, where it picks up
 * the heat the engine does not turn into work. From the thermostat housing it has three ways back to
 * the pump: through the radiator (only once the thermostat opens), through the bypass (while it is
 * shut, so the engine warms up quickly and evenly), and through the heater core (always). The radiator
 * hands the heat to the air that the car's speed or the electric fans push through it.
 *
 * Lumped heat balances: the engine with the coolant in it, the radiator, and the heater core, each with
 * a heat capacity, joined by the coolant flows. Temperatures °C, flows kg/s, powers W. Illustrative
 * values: the car is fictional.
 */

import { HEATER_EFFECTIVENESS } from './aircon.ts'

export const CP_COOLANT = 3500 // J/(kg K): half water, half glycol
const CP_AIR = 1005
const C_ENGINE = 30000 // J/K: about 3 litres of coolant and the iron and aluminium round it
const C_RADIATOR = 6000
const C_HEATER = 1500
const ENGINE_LOSS = 8 // W/K straight from the engine's outside to the air under the bonnet
const RADIATOR_UA = 700 // W/K at 1.5 kg/s of air

/** The wax thermostat starts to open here and is fully open by the second temperature. */
export const OPEN_START = 88
export const OPEN_FULL = 100
const WAX_LAG = 15 // s: the wax takes time to melt and swell
/** The engine control unit runs the fans above the first temperature and stops them below the second. */
export const FAN_ON = 99
export const FAN_OFF = 94
export const CAP_PRESSURE = 1.1 // bar: the pressure cap lets coolant out to the expansion tank above this
export const PUMP_FLOW = 0.42 // kg/s per 1000 rpm
const HEATER_SHARE = 0.25 // of the pump's flow, through the heater core whatever the thermostat does
const RADIATOR_SHARE = 0.72 // of the pump's flow, through the radiator with the thermostat fully open
const FAN_AIR = 0.9 // kg/s that the two fans draw through the radiator with the car standing
const STILL_AIR = 0.06 // kg/s that drifts through with the car standing and the fans off
/** With the air conditioning on the fans also run for its condenser, up to this speed, km/h: above it the car pushes enough air through. */
export const FAN_SPEED = 80

export type Driving = 'off' | 'idle' | 'town' | 'motorway' | 'hill'

/** What the engine is doing: its speed, the road speed, and the heat it gives the coolant. */
export const DRIVING: Record<Driving, { label: string; rpm: number; speed: number; heat: number }> = {
  off: { label: 'Engine off', rpm: 0, speed: 0, heat: 0 },
  idle: { label: 'Idling, parked', rpm: 850, speed: 0, heat: 4000 },
  town: { label: 'Town, 50 km/h', rpm: 2000, speed: 50, heat: 9000 },
  motorway: { label: 'Motorway, 120 km/h', rpm: 3000, speed: 120, heat: 22000 },
  hill: { label: 'Towing uphill, 60 km/h', rpm: 4000, speed: 60, heat: 36000 },
}

export interface CoolInputs {
  rpm: number
  /** Road speed, km/h: it pushes air through the radiator. */
  speed: number
  /** Heat from the burning fuel into the coolant, W. */
  heat: number
  outside: number
  /** Air through the heater core (kg/s), and its temperature on the way in. */
  heaterAir: number
  heaterAirIn: number
  /** The air conditioning is on, and the heat its condenser gives the air on its way to the radiator, W. Left out: none fitted. */
  airCon?: boolean
  condenser?: number
}

/** Boiling point of the coolant at a gauge pressure, °C: pressure raises it, which is why the system is sealed. */
export const boilingPoint = (bar: number) => 107 + 17 * Math.max(0, bar)

/** Share of the thermostat's full opening that the wax is trying to reach at a temperature. */
export const thermostatTarget = (celsius: number) => Math.min(1, Math.max(0, (celsius - OPEN_START) / (OPEN_FULL - OPEN_START)))

export class EngineCooling {
  /** Coolant in the engine (as it leaves the head), in the radiator (as it leaves) and in the heater core. */
  engine: number
  radiator: number
  heater: number
  /** How far the thermostat is open, 0 to 1. */
  opening = 0
  /** The coolant is hot enough to want the fans; and whether they turn, for that or for the air conditioning. */
  fan = false
  fansTurn = false
  pumpFlow = 0
  radiatorFlow = 0
  bypassFlow = 0
  heaterFlow = 0
  /** Air through the radiator, kg/s, and its temperature as it comes in (behind the condenser) and as it leaves. */
  air = 0
  airIn: number
  airOut: number
  heatIn = 0
  heatRadiator = 0
  heatHeater = 0
  /** Heat the engine's outside gives the air under the bonnet, W. */
  heatLost = 0
  /** Air leaving the heater core, °C. */
  heaterAirOut: number
  /** Fan cycles so far. */
  fanCycles = 0

  constructor(start = 20) {
    this.engine = this.radiator = this.heater = this.airIn = this.airOut = this.heaterAirOut = start
  }

  /** Gauge pressure, bar: the coolant expands as it warms, up to what the cap allows. */
  get pressure() {
    return Math.min(CAP_PRESSURE, Math.max(0, (this.engine - 25) / 75) * CAP_PRESSURE)
  }

  get boiling() {
    return this.engine >= boilingPoint(this.pressure)
  }

  /** Heat that goes into warming the engine, the coolant, the radiator and the heater core up, W: below 0 they give it back. */
  get heatStored() {
    return this.heatIn - this.heatRadiator - this.heatHeater - this.heatLost
  }

  update(dt: number, input: CoolInputs) {
    const steps = Math.max(1, Math.ceil(dt / 0.05))
    for (let i = 0; i < steps; i++) this.step(dt / steps, input)
  }

  step(dt: number, input: CoolInputs) {
    const running = input.rpm > 0
    // The wax follows the coolant round it, slowly.
    this.opening += (thermostatTarget(this.engine) - this.opening) * Math.min(1, dt / WAX_LAG)
    if (!running) this.fan = false
    else if (!this.fan && this.engine > FAN_ON) {
      this.fan = true
      this.fanCycles++
    } else if (this.fan && this.engine < FAN_OFF) this.fan = false
    this.fansTurn = this.fan || (running && !!input.airCon && input.speed < FAN_SPEED)

    // Flows: the pump's output divides at the thermostat housing.
    this.pumpFlow = PUMP_FLOW * (input.rpm / 1000)
    this.heaterFlow = HEATER_SHARE * this.pumpFlow
    this.radiatorFlow = RADIATOR_SHARE * this.opening * this.pumpFlow
    this.bypassFlow = this.pumpFlow - this.heaterFlow - this.radiatorFlow

    // Air through the radiator: pushed by the car's speed, pulled by the fans, and warmed on the way by the condenser in front.
    const ram = 0.25 * 0.3 * 1.2 * (input.speed / 3.6)
    this.air = STILL_AIR + ram + (this.fansTurn ? FAN_AIR * Math.max(0, 1 - ram / 3) : 0)
    const cAir = this.air * CP_AIR
    const k = cAir * (1 - Math.exp(-(RADIATOR_UA * (this.air / 1.5) ** 0.6) / cAir))
    this.airIn = input.outside + (input.condenser ?? 0) / cAir
    this.heatRadiator = k * (this.radiator - this.airIn)
    this.airOut = this.airIn + this.heatRadiator / cAir

    // Heater core: coolant in from the engine, heat out to the cabin air.
    this.heatHeater = input.heaterAir * CP_AIR * HEATER_EFFECTIVENESS * (this.heater - input.heaterAirIn)
    this.heaterAirOut = input.heaterAirIn + HEATER_EFFECTIVENESS * (this.heater - input.heaterAirIn)

    this.heatIn = running ? input.heat : 0
    const toRadiator = this.radiatorFlow * CP_COOLANT * (this.engine - this.radiator)
    const toHeater = this.heaterFlow * CP_COOLANT * (this.engine - this.heater)
    this.heatLost = ENGINE_LOSS * (this.engine - input.outside)
    this.engine += ((this.heatIn - toRadiator - toHeater - this.heatLost) / C_ENGINE) * dt
    this.radiator += ((toRadiator - this.heatRadiator) / C_RADIATOR) * dt
    this.heater += ((toHeater - this.heatHeater) / C_HEATER) * dt
  }

  /** Coolant temperature along each stretch of the circuit, for colouring it. */
  sections() {
    const heaterOut = this.heater
    // Where the heater's return joins the radiator's outflow, before the pump.
    const back = this.radiatorFlow + this.heaterFlow
    const lower = back > 1e-6 ? (this.radiatorFlow * this.radiator + this.heaterFlow * heaterOut) / back : this.radiator
    return {
      engine: this.engine,
      upper: this.engine,
      radiatorIn: this.engine,
      radiatorOut: this.radiator,
      lower,
      bypass: this.engine,
      heaterIn: this.engine,
      heaterOut,
    }
  }
}
