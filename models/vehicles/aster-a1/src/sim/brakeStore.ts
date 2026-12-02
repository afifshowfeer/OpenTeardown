import { create } from 'zustand'
import type { AbsMode, Axle } from './braking.ts'

/** What the brake view's camera looks at. */
export type BrakeLook = 'all' | 'pedal' | 'front' | 'rear' | 'above'

export interface BrakeReadout {
  pedal: number
  /** Pedal moving down (1), up (-1) or still (0). */
  pedalMoving: number
  speedKmh: number
  wheelRpm: Record<Axle, number>
  /** Bar. */
  master: number
  pressure: Record<Axle, number>
  slip: Record<Axle, number>
  abs: Record<Axle, AbsMode>
  absActive: boolean
  /** Newtons. */
  foot: number
  servo: number
  clamp: Record<Axle, number>
  /** N·m per wheel. */
  torque: Record<Axle, number>
  decelG: number
  /** Degrees above the air. */
  heat: Record<Axle, number>
  stop: { fromKmh: number; distance: number; done: boolean } | null
  /** Clearance closed, 0 to 1. */
  contact: Record<Axle, number>
}

const axles = <T,>(value: T): Record<Axle, T> => ({ front: value, rear: value })

export const EMPTY_READOUT: BrakeReadout = {
  pedal: 0, pedalMoving: 0, speedKmh: 0, wheelRpm: axles(0), master: 0, pressure: axles(0), slip: axles(0),
  abs: axles<AbsMode>('off'), absActive: false, foot: 0, servo: 0, clamp: axles(0), torque: axles(0), decelG: 0,
  heat: axles(0), stop: null, contact: axles(0),
}

interface BrakeState {
  active: boolean
  look: BrakeLook
  xray: boolean
  abs: boolean
  /** Speed held when off the brake, km/h. */
  cruise: number
  /** The whole car runs this many times slower than real time, so the fluid and ABS can be followed. */
  slowMotion: number
  /** Pedal position set by pointer; it stays where it is left. */
  pointer: number
  /** The brake key is held. */
  held: boolean
  readout: BrakeReadout
  open: () => void
  close: () => void
  setLook: (look: BrakeLook) => void
  setXray: (xray: boolean) => void
  setAbs: (abs: boolean) => void
  setCruise: (kmh: number) => void
  setSlowMotion: (factor: number) => void
  setPointer: (value: number) => void
  hold: (down: boolean) => void
  publish: (readout: BrakeReadout) => void
}

/** How fast a held key pushes the pedal down and lets it back up, per second. */
export const BRAKE_KEY_RATE = { down: 1.4, up: 2.5 }

export const useBrake = create<BrakeState>((set) => ({
  active: false,
  look: 'all',
  xray: true,
  abs: true,
  cruise: 50,
  slowMotion: 4,
  pointer: 0,
  held: false,
  readout: EMPTY_READOUT,
  open: () => set({ active: true, look: 'all', pointer: 0 }),
  close: () => set({ active: false, held: false, pointer: 0 }),
  setLook: (look) => set({ look }),
  setXray: (xray) => set({ xray }),
  setAbs: (abs) => set({ abs }),
  setCruise: (cruise) => set({ cruise }),
  setSlowMotion: (slowMotion) => set({ slowMotion }),
  // The last few per cent snap to the stops, so a pedal let up is really up.
  setPointer: (value) => set({ pointer: value < 0.03 ? 0 : value > 0.97 ? 1 : value }),
  hold: (held) => set((s) => (s.held === held ? s : { held })),
  publish: (readout) => set({ readout }),
}))
