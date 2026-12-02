import { create } from 'zustand'
import type { P2, WiperMode } from './wipers.ts'

export type WiperLook = 'all' | 'linkage' | 'motor' | 'front'

export interface WiperReadout {
  mode: WiperMode
  /** The motor is running only to bring the blades home after being switched off. */
  parking: boolean
  pausing: boolean
  crankRpm: number
  motorRpm: number
  /** Degrees swung up from parked, and the most so far. */
  sweep: number
  wipes: number
  /** The linkage's joints, for the diagram. */
  pin: P2
  driverEnd: P2
  passengerEnd: P2
  theta: number
}

interface WiperState {
  active: boolean
  look: WiperLook
  xray: boolean
  mode: WiperMode
  slowMotion: number
  readout: WiperReadout | null
  open: () => void
  close: () => void
  setLook: (look: WiperLook) => void
  setXray: (xray: boolean) => void
  setMode: (mode: WiperMode) => void
  setSlowMotion: (factor: number) => void
  publish: (readout: WiperReadout) => void
}

export const useWipers = create<WiperState>((set) => ({
  active: false,
  look: 'all',
  xray: true,
  mode: 'off',
  slowMotion: 1,
  readout: null,
  open: () => set({ active: true, look: 'all', mode: 'off' }),
  close: () => set({ active: false, mode: 'off' }),
  setLook: (look) => set({ look }),
  setXray: (xray) => set({ xray }),
  setMode: (mode) => set({ mode }),
  setSlowMotion: (slowMotion) => set({ slowMotion }),
  publish: (readout) => set({ readout }),
}))
