import { create } from 'zustand'
import type { Driving } from './cooling.ts'

export type CoolLook = 'all' | 'engine' | 'radiator' | 'heater'

export interface CoolReadout {
  driving: Driving
  rpm: number
  speed: number
  outside: number
  /** Coolant leaving the engine, the radiator and the heater core, °C. */
  engine: number
  radiator: number
  heater: number
  /** Thermostat opening, 0 to 1. */
  opening: number
  /** The fans turn, and whether that is for the coolant (or only for the air conditioning). */
  fan: boolean
  fanHot: boolean
  fanCycles: number
  /** The air conditioning is on; its condenser, °C, the heat it gives the air, and the power the compressor takes, W. */
  ac: boolean
  condenser: number
  condenserHeat: number
  acPower: number
  /** kg/s */
  pumpFlow: number
  radiatorFlow: number
  bypassFlow: number
  heaterFlow: number
  air: number
  /** The air as it reaches the radiator, behind the condenser, and as it leaves, °C. */
  airIn: number
  airOut: number
  /** W: from the engine; to the air at the radiator, to the cabin, straight from the engine's outside, and into warming it all up. */
  heatIn: number
  heatRadiator: number
  heatHeater: number
  heatLost: number
  heatStored: number
  pressure: number
  boilingPoint: number
  sections: { engine: number; radiatorOut: number; lower: number; heaterOut: number }
  /** Seconds of simulated time since the engine was started cold. */
  time: number
}

interface CoolState {
  active: boolean
  look: CoolLook
  xray: boolean
  driving: Driving
  outside: number
  /** Heater on: the blend door to hot and the blower on, so the heater core takes heat from the coolant. */
  heater: boolean
  /** Air conditioning on: its condenser, in front of the radiator, warms the air that cools it. */
  ac: boolean
  /** Spinning parts and the flow are drawn this many times slower than they really move. */
  slowMotion: number
  /** Temperatures run this many times faster than real time, so the warm-up can be watched. */
  timeScale: number
  /** Bumped to start again from cold. */
  restarts: number
  readout: CoolReadout | null
  open: () => void
  close: () => void
  set: (patch: Partial<Pick<CoolState, 'look' | 'xray' | 'driving' | 'outside' | 'heater' | 'ac' | 'slowMotion' | 'timeScale'>>) => void
  restart: () => void
  publish: (readout: CoolReadout) => void
}

export const useCool = create<CoolState>((set) => ({
  active: false,
  look: 'all',
  xray: true,
  driving: 'idle',
  outside: 20,
  heater: false,
  ac: false,
  slowMotion: 10,
  timeScale: 10,
  restarts: 0,
  readout: null,
  open: () => set((s) => ({ active: true, look: 'all', driving: 'idle', readout: null, restarts: s.restarts + 1 })),
  close: () => set({ active: false }),
  set: (patch) => set(patch),
  restart: () => set((s) => ({ restarts: s.restarts + 1, readout: null })),
  publish: (readout) => set({ readout }),
}))
