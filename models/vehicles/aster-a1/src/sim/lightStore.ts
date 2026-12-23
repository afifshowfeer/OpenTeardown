import { create } from 'zustand'
import type { EngineState } from './drivetrain.ts'
import {
  Lights, newTelltales, viewLights, type CabinOutput, type FuseId, type HeadSwitch, type LampOutput, type LightsView, type Side,
} from './lights.ts'

export type LightLook = 'all' | 'front' | 'rear' | 'dash' | 'wall'

/**
 * The lights view: the same lamps and rules as the test drive's (lights.ts), worked by hand on a car standing in a dark
 * garage. The rig steps it every frame with `stepLights`.
 */
interface LightState {
  active: boolean
  look: LightLook
  xray: boolean
  lights: LightsView
  engine: EngineState
  brake: number
  reverse: boolean
  night: boolean
  /** Headlamps with a card held in front, to see what the other one does. */
  covered: Record<Side, boolean>
  /** Fuses pulled, and the side whose rear indicator lamp has failed. */
  pulled: FuseId[]
  failed: Side | null
  slowMotion: number
  open: () => void
  close: () => void
  setLook: (look: LightLook) => void
  turnKey: () => void
  setBrake: (brake: number) => void
  setReverse: (reverse: boolean) => void
  setNight: (night: boolean) => void
  setHead: (head: HeadSwitch) => void
  setMain: (on: boolean) => void
  flash: (down: boolean) => void
  indicate: (side: Side) => void
  toggleHazards: () => void
  setFog: (on: boolean) => void
  setCabin: (on: boolean) => void
  cover: (side: Side, on: boolean) => void
  pull: (fuse: FuseId, out: boolean) => void
  fail: (side: Side | null) => void
  setSlowMotion: (factor: number) => void
}

/** How long the starter turns the engine here, s. */
export const CRANKS = 0.9

const bench = new Lights()
const now = { time: 0, brake: 0, gear: 'N' as 'N' | 'R', engine: 'off' as EngineState, steeringWheel: 0, speed: 0, night: true }
let cranked = 0

const start = () => ({
  look: 'all' as LightLook, engine: 'off' as EngineState, brake: 0, reverse: false, night: true, covered: { left: false, right: false },
  pulled: [] as FuseId[], failed: null, slowMotion: 1,
})

export const useLights = create<LightState>((set, get) => {
  /** Does something to the switches and shows what came of it. */
  const work = (act: () => void) => {
    act()
    stepLights(0)
  }
  return {
    active: false,
    xray: false,
    lights: viewLights(bench, null),
    ...start(),
    // It opens with the key turned, so there is something to see: at night Auto has the headlamps on.
    open: () => {
      bench.reset()
      cranked = 0
      set({ ...start(), engine: 'cranking', active: true })
      stepLights(0)
    },
    close: () => {
      bench.reset()
      set({ active: false, engine: 'off' })
    },
    setLook: (look) => set({ look }),
    turnKey: () => {
      cranked = 0
      work(() => set({ engine: get().engine === 'off' ? 'cranking' : 'off' }))
    },
    setBrake: (brake) => work(() => set({ brake })),
    setReverse: (reverse) => work(() => set({ reverse })),
    setNight: (night) => work(() => set({ night })),
    setHead: (head) => work(() => bench.setHead(head)),
    setMain: (on) => work(() => bench.setMain(on)),
    flash: (down) => work(() => { bench.switches.flash = down }),
    indicate: (side) => work(() => bench.indicate(side)),
    toggleHazards: () => work(() => bench.toggleHazards()),
    setFog: (on) => work(() => bench.setFog(on)),
    setCabin: (on) => work(() => { bench.switches.cabin = on }),
    cover: (side, on) => set((s) => ({ covered: { ...s.covered, [side]: on } })),
    pull: (fuse, out) => work(() => {
      if (out) bench.pulled.add(fuse)
      else bench.pulled.delete(fuse)
      set({ pulled: [...bench.pulled] })
    }),
    fail: (failed) => work(() => {
      bench.failed = failed
      set({ failed })
    }),
    setSlowMotion: (slowMotion) => set({ slowMotion }),
  }
})

/** The lamps as they are now, for the garage's lights. */
export const lampOnBench = (): LampOutput => bench.out

const benchCabin: CabinOutput = { indicator: null, hazards: false, telltales: newTelltales() }
/** The stalk, the hazard button and the telltales as they are now. The car here has no handbrake on. */
export const cabinOnBench = (): CabinOutput => bench.cabin(0, benchCabin)

/** Moves the bench on by `dt` s of real time and publishes the lamps when they changed. */
export function stepLights(dt: number): LampOutput {
  const s = useLights.getState()
  const step = dt / s.slowMotion
  if (s.engine === 'cranking' && (cranked += step) >= CRANKS) useLights.setState({ engine: 'running' })
  now.time += step
  now.brake = s.brake
  now.gear = s.reverse ? 'R' : 'N'
  now.engine = useLights.getState().engine
  now.night = s.night
  const out = bench.update(now)
  const lights = viewLights(bench, s.lights)
  if (lights !== s.lights) useLights.setState({ lights })
  return out
}
