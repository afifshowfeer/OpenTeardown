import { create } from 'zustand'

export type AcLook = 'all' | 'compressor' | 'front' | 'cabin' | 'heater'
export type EngineSpeed = 'off' | 'idle' | 'cruise' | 'high'
export const ENGINE_RPM: Record<EngineSpeed, number> = { off: 0, idle: 850, cruise: 2500, high: 4000 }

export interface AcReadout {
  clutch: boolean
  stopped: '' | 'cold' | 'pressure'
  wanted: boolean
  engineRpm: number
  /** The engine's throttle, and where it would stand without the compressor, 0 to 1. */
  throttle: number
  throttleFree: number
  /** What the compressor takes from the crankshaft, N·m, and how far the revs fell when it last came in, rpm. */
  drag: number
  fall: number
  compressorRpm: number
  /** bar gauge, and the temperatures the refrigerant boils or condenses at there. */
  high: number
  low: number
  condensing: number
  boiling: number
  evaporator: number
  intake: number
  vent: number
  cabin: number
  outside: number
  cooling: number
  power: number
  cycles: number
  sections: Record<'discharge' | 'condenser' | 'liquid' | 'evaporator' | 'suction', number>
  /** Blend door position, air after the evaporator and after the heater core, °C. */
  blend: number
  afterEvap: number
  heaterOut: number
  /** Heater core and the coolant leaving the engine, °C, and the heat the heater gives the air, W. */
  core: number
  coolant: number
  heating: number
  /** Seconds of simulated time since the view opened. */
  time: number
}

interface AcState {
  active: boolean
  look: AcLook
  xray: boolean
  ac: boolean
  fan: number
  recirculate: boolean
  outside: number
  engine: EngineSpeed
  /** Spinning parts are drawn this many times slower than they really turn. */
  slowMotion: number
  /** Temperatures and pressures run this many times faster than real time, so the cabin can be watched cooling. */
  timeScale: number
  /** The temperature knob, 0 full cold to 1 full hot: it moves the blend door. */
  temperature: number
  /** Bumped to start again: the car standing in today's weather, engine cold. */
  restarts: number
  readout: AcReadout | null
  open: () => void
  close: () => void
  set: (patch: Partial<Pick<AcState, 'look' | 'xray' | 'ac' | 'fan' | 'recirculate' | 'outside' | 'engine' | 'slowMotion' | 'timeScale' | 'temperature'>>) => void
  restart: () => void
  publish: (readout: AcReadout) => void
}

export const useAc = create<AcState>((set) => ({
  active: false,
  look: 'all',
  xray: true,
  ac: false,
  fan: 3,
  recirculate: false,
  outside: 35,
  engine: 'idle',
  slowMotion: 5,
  timeScale: 1,
  temperature: 0,
  restarts: 0,
  readout: null,
  open: () => set((s) => ({ active: true, look: 'all', ac: false, readout: null, restarts: s.restarts + 1 })),
  close: () => set({ active: false, ac: false }),
  set: (patch) => set(patch),
  restart: () => set((s) => ({ restarts: s.restarts + 1, readout: null })),
  publish: (readout) => set({ readout }),
}))
