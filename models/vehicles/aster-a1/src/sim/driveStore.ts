import { create } from 'zustand'
import { Drivetrain, type ClutchState, type EngineState, type Gear, type Pedals } from './drivetrain.ts'

/** The one simulated car. The 3D rig steps it every frame; the controls talk to it directly. */
export const car = new Drivetrain()

export type PedalName = keyof Pedals

/** How fast a held key pushes a pedal down and lets it back up, per second. */
export const KEY_RATES: Record<PedalName, { down: number; up: number }> = {
  throttle: { down: 1.6, up: 3 },
  clutch: { down: 4, up: 0.9 }, // lets the clutch up slowly, so a key can feed it in
  brake: { down: 2.5, up: 4 },
}

export interface Readout {
  rpm: number
  inputRpm: number
  outputRpm: number
  wheelRpm: number
  speedKmh: number
  gear: Gear
  engine: EngineState
  clutch: ClutchState
  /** At the crankshaft, what the burning leaves after the engine's own friction, and what the clutch passes on, N·m. */
  engineTorque: number
  clutchTorque: number
  brakeTorque: number
  /** ABS is letting pressure out to keep the wheels turning. */
  abs: boolean
  /** Front brake discs, K above the air. */
  brakeHeat: number
  /** 0 = cold, 1 = glowing. */
  clutchHeat: number
  /** Petrol to the engine, g/s; the in-tank pump runs whenever the engine is cranking or running. */
  fuelFlow: number
  pumpOn: boolean
  pedals: Pedals
  message: string
}

/** What the drive view's camera looks at. */
export type Look = 'all' | 'engine' | 'clutch' | 'gearbox' | 'wheel' | 'fuel'

interface DriveState {
  /** The drive view is open. */
  active: boolean
  /** Casings are see-through, so the moving parts inside show. */
  xray: boolean
  /** Parts are drawn this many times slower than they really turn; the physics stays real time. */
  slowMotion: number
  /** A clutch let up by key or click waits at the biting point rather than stall the engine. */
  antiStall: boolean
  setAntiStall: (on: boolean) => void
  /** Pedal positions set by pointer or touch; they stay where they are left. */
  pointer: Pedals
  /** Pedals whose key is held down. */
  held: Record<PedalName, boolean>
  look: Look
  readout: Readout
  setLook: (look: Look) => void
  open: () => void
  close: () => void
  setXray: (xray: boolean) => void
  setSlowMotion: (factor: number) => void
  setPointer: (pedal: PedalName, value: number) => void
  hold: (pedal: PedalName, down: boolean) => void
  publish: (readout: Readout) => void
}

const RPM = 60 / (2 * Math.PI)

export function readCar(pedals: Pedals): Readout {
  return {
    rpm: car.rpm,
    inputRpm: car.input * RPM,
    outputRpm: car.outputShaft * RPM,
    wheelRpm: car.wheel * RPM,
    speedKmh: car.speedKmh,
    gear: car.gear,
    engine: car.state,
    clutch: car.clutchState(pedals),
    engineTorque: car.engineTorque,
    clutchTorque: car.clutchTorque,
    brakeTorque: car.brakeTorque,
    abs: !!car.brakes && Math.min(car.brakes.axles.front.absQuiet, car.brakes.axles.rear.absQuiet) < 0.15,
    brakeHeat: car.brakeHeat,
    clutchHeat: car.clutchHeat,
    fuelFlow: car.fuelFlow,
    pumpOn: car.state !== 'off',
    pedals: { ...pedals },
    message: car.messageTime > 0 ? car.message : '',
  }
}

const none: Pedals = { throttle: 0, clutch: 0, brake: 0 }

export const useDrive = create<DriveState>((set) => ({
  active: false,
  xray: true,
  slowMotion: 5,
  antiStall: true,
  setAntiStall: (antiStall) => set({ antiStall }),
  pointer: { ...none },
  held: { throttle: false, clutch: false, brake: false },
  look: 'all',
  readout: readCar(none),
  setLook: (look) => set({ look }),
  open: () => set({ active: true, look: 'all' }),
  close: () => set({ active: false, held: { throttle: false, clutch: false, brake: false } }),
  setXray: (xray) => set({ xray }),
  setSlowMotion: (slowMotion) => set({ slowMotion }),
  setPointer: (pedal, value) =>
    // The last few per cent snap to the stops, so a pedal let up is really up.
    set((s) => ({ pointer: { ...s.pointer, [pedal]: value < 0.04 ? 0 : value > 0.97 ? 1 : value } })),
  hold: (pedal, down) => set((s) => (s.held[pedal] === down ? s : { held: { ...s.held, [pedal]: down } })),
  publish: (readout) => set({ readout }),
}))
