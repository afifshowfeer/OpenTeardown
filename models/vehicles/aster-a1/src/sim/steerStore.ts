import { create } from 'zustand'

/** What the steering view's camera looks at. */
export type SteerLook = 'all' | 'top' | 'rack' | 'wheel' | 'driver'

export interface SteerReadout {
  /** Steering wheel angle, degrees, positive = left. */
  wheel: number
  /** Rack shift, millimetres, positive = towards the car's left. */
  rack: number
  /** Road wheel angles, degrees, positive = pointing left. */
  left: number
  right: number
  /** Turning circle in metres; Infinity going straight. */
  circle: number
  maxDegrees: number
}

interface SteerState {
  active: boolean
  look: SteerLook
  xray: boolean
  /** Where the steering wheel has been turned to, radians, positive = left. */
  target: number
  /** Arrow keys held: the wheel keeps turning while they are down. */
  held: { left: boolean; right: boolean }
  readout: SteerReadout
  open: () => void
  close: () => void
  setLook: (look: SteerLook) => void
  setXray: (xray: boolean) => void
  setTarget: (angle: number) => void
  hold: (side: 'left' | 'right', down: boolean) => void
  publish: (readout: SteerReadout) => void
}

export const useSteer = create<SteerState>((set) => ({
  active: false,
  look: 'all',
  xray: true,
  target: 0,
  held: { left: false, right: false },
  readout: { wheel: 0, rack: 0, left: 0, right: 0, circle: Infinity, maxDegrees: 540 },
  open: () => set({ active: true, look: 'all', target: 0 }),
  close: () => set({ active: false, target: 0, held: { left: false, right: false } }),
  setLook: (look) => set({ look }),
  setXray: (xray) => set({ xray }),
  setTarget: (target) => set({ target }),
  hold: (side, down) => set((s) => (s.held[side] === down ? s : { held: { ...s.held, [side]: down } })),
  publish: (readout) => set({ readout }),
}))
