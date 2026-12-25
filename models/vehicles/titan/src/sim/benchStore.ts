import { create, type StoreApi, type UseBoundStore } from 'zustand'
import { Bench, type BenchSetup, type Course } from './bench.ts'
import { AXLES, WHEELS } from './contracts.ts'
import { LOCK_TURNS } from './steering.ts'
import { GEAR_MESSAGES, GearEvent } from './gearbox.ts'
import { AIR_MESSAGES } from './air.ts'
import { BRAKE_MESSAGES } from './brakes.ts'
import { DRIVE_MESSAGES } from './driveline.ts'
import { ENGINE_MESSAGES } from './engine.ts'
import { readout as driveReadout, type Readout } from './driveStore.ts'
import { CYLINDERS } from './crank.ts'
import { newLevels, truckLevels, type LampLevels } from './lamps.ts'
import { newOil, steeringOil, type SteeringOil } from './hydraulics.ts'
import { strokeOf, valveLift } from './valves.ts'
import { GEAR_TEETH } from '../spec.ts'

/**
 * The stores of the truck's working views (TRUCK.md phase 11), one per view, made here alike: what the explorer reads
 * (`active`, `look`, `xray`, `open`, `close`), slow motion, the view's options, and a readout of its bench published a few
 * times a second for the controls and readouts. The bench itself (bench.ts) is made when the view opens and dropped when it
 * closes; the rig steps it each frame. No 3D code.
 */

const RPM = 60 / (2 * Math.PI)

/** What a view's controls and readouts show, copied from its bench's truck. */
export interface BenchReadout {
  time: number
  kmh: number
  rpm: number
  running: boolean
  /** Engine mode: 0 off, 1 cranking, 2 running. */
  mode: number
  gear: number
  /** The main box's gear (shifter.ts index) and whether its collar is in; the range and splitter as they are. */
  main: number
  engaged: boolean
  range: number
  split: number
  rangeShifting: boolean
  splitShifting: boolean
  /** Speed across the teeth of the gear the lever heads for, rpm (the match meter), and at the last engagement. */
  match: number
  engagedAt: number
  /** Shaft speeds, rpm. */
  input: number
  countershaft: number
  mainshaft: number
  output: number
  /** Lever in the gate, −1 to 1. */
  leverX: number
  leverY: number
  /** Pedals as the parts feel them, 0 to 1. */
  clutch: number
  throttle: number
  brake: number
  clutchBrake: boolean
  /** Air, bar: the four circuits and the gallery; the compressor; the low warning. */
  air: { leaks: boolean[]; front: number; rear: number; parking: number; aux: number; gallery: number; loaded: boolean; purging: boolean; low: boolean }
  /** Brakes: service demand 0 to 1, each chamber's pressure (bar), each drum's temperature (°C), the spring brakes. */
  service: number
  chambers: number[]
  /** The foot valve's pressure asked for, its signal pipes, the relays' pipes (front and rear); the springs' chambers; the push rods, mm. */
  demand: number[]
  signal: number[]
  line: number[]
  springs: number[]
  rods: number[]
  drums: number[]
  springOn: boolean
  park: number
  abs: boolean
  /** Each wheel: speed (rpm), force along the road (kN), load (kN), grip set, slip ratio. */
  wheelRpm: number[]
  fx: number[]
  load: number[]
  grip: number[]
  slip: number[]
  /** Lock lamps (bits), the lock switch, front drive in. */
  lockLamps: number
  locks: number
  frontIn: boolean
  frontDrive: number
  /** Axles: heave (m) and roll (rad); the frame's tilt (rad); how far the truck has gone (m). */
  heave: number[]
  roll: number[]
  tilt: number
  travel: number
  /** The engine: each cylinder's stroke and its valves' lift (mm); boost (bar), torque at the flywheel and power, fuel; its brake. */
  engine: {
    crank: number
    strokes: string[]
    lifts: [exhaust: number, intake: number][]
    boost: number
    torque: number
    power: number
    fuel: number
    brakeStage: number
    braking: boolean
    clutch: number
  }
  /** The steering's oil and the wheels' angles, rad (positive to the left); the handwheel's share of full lock, −1 to 1. */
  steering: SteeringOil & { angles: number[]; share: number }
  /** The test drive's own readout of the same truck (its drawer's match meter, driveline and wheels draw from it). */
  drive: Readout
  /** The lamps' switches (bits) and what is lit now (sim/lamps.ts). */
  lamps: number
  lit: LampLevels
  /** A word on the last thing that happened (a refused gear), or ''. */
  note: string
}

export function readBench(b: Bench, note = '', dark = false): BenchReadout {
  const t = b.truck, box = t.gearbox, line = t.driveline, ch = t.chassis, air = t.air, br = t.brakes, d = t.drive
  const stage = t.engine.brakeActive ? Math.round(d.engineBrake) : 0
  const oil = steeringOil(t, b.handRate, newOil())
  const counter = (-box.input * GEAR_TEETH.input[0]) / GEAR_TEETH.input[1]
  return {
    time: t.time, kmh: t.speedKmh, rpm: t.rpm, running: t.engine.running, mode: t.engine.mode,
    gear: box.gear, main: box.main.gear, engaged: box.main.engaged, range: box.range.actual, split: box.split.actual,
    rangeShifting: box.range.shifting, splitShifting: box.split.shifting, match: box.match, engagedAt: box.engagedAt,
    input: box.input * RPM, countershaft: counter * RPM, mainshaft: box.mainshaft * RPM, output: box.output * RPM,
    leverX: t.shifter.x, leverY: t.shifter.y,
    clutch: t.clutchPedal, throttle: d.throttle, brake: d.brake, clutchBrake: t.clutch.brakeTorque > 1,
    air: {
      leaks: [0, 1, 2, 3].map((c) => air.leak(c) > 0), front: air.frontService, rear: air.rearService, parking: air.parking, aux: air.auxiliary, gallery: air.gallery,
      loaded: air.loaded, purging: air.purging, low: air.lowWarning,
    },
    service: br.service, chambers: Array.from({ length: WHEELS }, (_, i) => br.chamber(i)),
    demand: [br.demand(0), br.demand(1)], signal: [br.signal(0), br.signal(1)], line: [br.line(0), br.line(1)],
    springs: Array.from({ length: WHEELS }, (_, i) => br.springChamber(i)), rods: Array.from({ length: WHEELS }, (_, i) => br.stroke(i) * 1000),
    drums: Array.from({ length: WHEELS }, (_, i) => br.drumTemp(i)), springOn: br.springLamp, park: d.parkBrake, abs: br.absActive,
    wheelRpm: Array.from({ length: WHEELS }, (_, i) => line.wheelSpeed(i) * RPM),
    fx: Array.from(ch.fx, (f) => f / 1000), load: Array.from(ch.load, (f) => f / 1000),
    grip: Array.from({ length: WHEELS }, (_, i) => b.ground.grip(i)),
    slip: Array.from({ length: WHEELS }, (_, i) => ch.tyre[i].kappa ?? 0),
    lockLamps: line.lockLamps, locks: d.locks, frontIn: line.frontIn, frontDrive: d.frontDrive,
    heave: Array.from({ length: AXLES }, (_, a) => ch.axles.heave[a]), roll: Array.from({ length: AXLES }, (_, a) => ch.axles.roll[a]),
    tilt: ch.tilt, travel: b.travel,
    engine: {
      crank: t.engine.crank, strokes: CYLINDERS.map((c) => strokeOf(c, t.engine.crank)),
      lifts: CYLINDERS.map((c) => [valveLift(c, 'exhaust', t.engine.crank, stage) * 1000, valveLift(c, 'intake', t.engine.crank) * 1000]),
      boost: t.engine.turbo.boost, torque: t.engine.torque, power: t.engine.power / 1000, fuel: t.engine.fuelRate, brakeStage: Math.round(d.engineBrake),
      braking: t.engine.brakeActive, clutch: t.clutch.torque,
    },
    steering: { ...oil, angles: Array.from({ length: 4 }, (_, i) => ch.steerAngle[i]), share: oil.turns / LOCK_TURNS },
    drive: driveReadout(t), lamps: b.driver.sw.lamps, lit: truckLevels(t, dark, newLevels()), note,
  }
}

/** The view's own choices, kept while it is closed. */
export interface BenchOptions {
  assist: number
  course: Course
  ballast: number
  startCold: boolean
  /** Keep the truck crawling at about `CRAWL_KMH` (the Suspension view drives itself over the course). */
  crawl: boolean
  /** The parts that carry torque lit (Engine and Driveline views). */
  torqueLight: boolean
  /** The yard dark (the Lights view). */
  night: boolean
  /** The guards fitted. */
  guards: boolean
}

/** The Suspension view's crawl, km/h. */
export const CRAWL_KMH = 3

/** A leaking circuit's loss in the Air view, bar·l a second (a pipe off: the 60 l service tank empty in about half a minute). */
export const LEAK_RATE = 20

/** Slow motion: the truck's time per real second (the test drive's steps). */
export const BENCH_SCALES = [1, 0.25, 0.1, 0.02] as const

export interface BenchState<L extends string> {
  active: boolean
  look: L
  xray: boolean
  /** Simulated seconds per real second. */
  scale: number
  paused: boolean
  options: BenchOptions
  readout: BenchReadout | null
  /** A word for the driver and when it goes, s (performance.now() / 1000). */
  note: string
  noteUntil: number
  open: () => void
  close: () => void
  setLook: (look: L) => void
  setXray: (xray: boolean) => void
  setScale: (scale: number) => void
  togglePause: () => void
  /** Changes an option; those that need a new truck (course, ballast, start cold, assist) start one. */
  setOption: <K extends keyof BenchOptions>(key: K, value: BenchOptions[K]) => void
  /** A new truck as the view starts it. */
  restart: () => void
  setGrip: (wheel: number, grip: number) => void
  /** Lets a circuit leak, or mends it (the Air view). */
  toggleLeak: (circuit: number) => void
  say: (text: string, seconds?: number) => void
  publish: () => void
}

export interface BenchView<L extends string> {
  useStore: UseBoundStore<StoreApi<BenchState<L>>>
  /** The open view's bench, or null. */
  bench: () => Bench | null
}

/** Makes a view's store: `setup` says how its truck starts from the options. */
export function benchView<L extends string>(o: { look: L; options: BenchOptions; setup: (options: BenchOptions) => BenchSetup }): BenchView<L> {
  let bench: Bench | null = null
  const useStore = create<BenchState<L>>((set, get) => ({
    active: false,
    look: o.look,
    xray: true,
    scale: 1,
    paused: false,
    options: { ...o.options },
    readout: null,
    note: '',
    noteUntil: 0,
    open: () => {
      bench = new Bench(o.setup(get().options))
      set({ active: true, look: o.look, paused: false, readout: readBench(bench) })
    },
    close: () => {
      bench = null
      set({ active: false, readout: null, note: '' })
    },
    setLook: (look) => set({ look }),
    setXray: (xray) => set({ xray }),
    setScale: (scale) => set({ scale }),
    togglePause: () => set((s) => ({ paused: !s.paused })),
    setOption: (key, value) => {
      set((s) => ({ options: { ...s.options, [key]: value } }))
      if (key === 'crawl' || key === 'torqueLight' || key === 'night') return
      if (key === 'assist' && bench) bench.driver.setAssist(value as number)
      else get().restart()
    },
    restart: () => {
      if (!bench) return
      bench.start(o.setup(get().options))
      set({ readout: readBench(bench), note: '' })
    },
    setGrip: (wheel, grip) => {
      bench?.ground.setGrip(wheel, grip)
      get().publish()
    },
    toggleLeak: (circuit) => {
      const air = bench?.truck.air
      if (!air) return
      air.setLeak(circuit, air.leak(circuit) > 0 ? 0 : LEAK_RATE)
      get().publish()
    },
    say: (text, seconds = 5) => set({ note: text, noteUntil: performance.now() / 1000 + seconds }),
    publish: () => {
      if (!bench) return
      const s = get()
      // The parts' words (as the test drive says them), and the driver's.
      const e = bench.events
      if (e.gear) s.say(GEAR_MESSAGES[e.gear] ?? '', e.gear === GearEvent.knock ? 3 : 5)
      for (const m of [AIR_MESSAGES[e.air], BRAKE_MESSAGES[e.brake], DRIVE_MESSAGES[e.drive], ENGINE_MESSAGES[e.engine]]) {
        if (m) s.say(m)
      }
      e.gear = e.air = e.brake = e.drive = e.engine = 0
      if (bench.driver.note) {
        s.say(bench.driver.note)
        bench.driver.note = ''
      }
      const now = performance.now() / 1000
      const said = get()
      const note = said.note && said.noteUntil > now ? said.note : ''
      set({ readout: readBench(bench, note, get().options.night), note })
    },
  }))
  return { useStore, bench: () => bench }
}
