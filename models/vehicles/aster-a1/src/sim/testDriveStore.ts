import { create } from 'zustand'
import type { WorldStatus } from '@openteardown/drive/drive/driveVehicle.ts'
import { PLACES, type Place } from '@openteardown/drive/drive/places.ts'
import { releaseClutch, GEARS, type Gear } from './drivetrain.ts'
import type { TestDrive, TestDriveFrame } from './testDrive.ts'
import { CarLink, MOST_FRAME, type CarSim, type Port } from './carLink.ts'
import type { Recording } from './bugRecorder.ts'
import type { WatchEvent } from './watchdog.ts'
import { Challenges, challengeSpecs, type ChallengeResult, type ChallengeSpec, type ChallengeStatus } from './challenges.ts'
import type { Feature } from '@openteardown/drive/world/terrainTypes.ts'
import type { VehicleGeometry } from './vehicle.ts'
import type { Load } from './mass.ts'
import type { Ground } from '@openteardown/drive/world/ground.ts'
import { loadFailure } from '@openteardown/drive/world/loadFailure.ts'
import type { RoadPlace } from '@openteardown/drive/world/terrain.ts'
import { StepBudget } from '@openteardown/drive/sim/stepBudget.ts'
import { WorkerRest } from '@openteardown/drive/sim/workerRest.ts'
import {
  combineInputs, compassFromSim, eventMessage, followHeight, nextTimeScale, newHeightFollow, newHeld, newKeys, newPointer,
  rampKeys, simFromCompass, updateMessages, momentCamera, newPad, MOMENT_LEAD, MOMENT_REPLAY_SPEED, STATUS_EVENTS,
  type Held, type KeyControls, type Message, type MomentReplay, type PadControls, type PointerControls,
} from './testDriveLogic.ts'
import { Replay, copyFrame, type ReplayCar } from './replay.ts'
import { retryFound, watchFound, type FoundSight } from './found.ts'
import { SightReactions, setSightReactions, sightReactions } from './sightReactions.ts'
import { noteProblem } from '@openteardown/drive/ui/loadWatch.ts'
import { loadJson, WORLD_URL, worldFetch } from '../scene/worldFetch.ts'
import {
  Lights, newOutput, newTelltales, packLamps, telltales, unpackLamps, viewLights, type CabinOutput, type HeadSwitch, type LampOutput, type LightsView, type Side,
} from './lights.ts'

/**
 * The test drive view's store (docs/TEST_DRIVE.md 8.1): opens the view, loads the island's ground for the physics,
 * runs the vehicle simulation (`TestDrive`) a frame at a time, and holds what the controls, cameras and readouts
 * share. The simulation itself lives outside React state (`testDrive()`); the 3D rig steps it from `useFrame` with
 * `tick(dt)`, which moves `car` in place every frame (the world drawing reads it with `getState()`), and publishes
 * the readouts about ten times a second.
 *
 * Axes: the world export's build axes, X east, Y north, Z up, metres. `heading` is the compass heading in radians:
 * 0 faces north (+Y), PI/2 faces east (+X), as `heading_deg` in world/export/features.json. The simulation measures
 * its heading from +X towards +Y; `compassFromSim` and `simFromCompass` (testDriveLogic.ts) turn one into the other.
 */

/** A place the car can be put down, for looking round and for screenshots (the island's: packages/drive places.ts). */
export type Spot = Place

const deg = (d: number) => (d * Math.PI) / 180

/** Named spots (`?testdrive=<id>` opens the view there; the keys 1 to 8 jump between them): the island's places, a copy (an address can add one). */
export const SPOTS: Record<string, Spot> = { ...PLACES }

/** Driving cameras (`V` cycles) and the cameras fixed to the car that look at one system (`C` cycles). */
export const DRIVING_CAMERAS = ['chase', 'bonnet', 'driver', 'orbit', 'trackside'] as const
export const SYSTEM_CAMERAS = ['suspension', 'frontLeft', 'frontRight', 'rear', 'antiRollBar', 'steering', 'engine', 'gearbox', 'differential', 'brakes', 'cooling'] as const
export type DrivingCamera = (typeof DRIVING_CAMERAS)[number]
export type SystemCamera = (typeof SYSTEM_CAMERAS)[number]
export type CameraMode = DrivingCamera | SystemCamera
export const isSystemCamera = (mode: CameraMode): mode is SystemCamera => (SYSTEM_CAMERAS as readonly string[]).includes(mode)

export const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase', bonnet: 'Bonnet', driver: "Driver's seat", orbit: 'Orbit', trackside: 'Trackside',
  suspension: 'Suspension, all four', frontLeft: 'Suspension, front left', frontRight: 'Suspension, front right',
  rear: 'Suspension, rear', antiRollBar: 'Anti-roll bar', steering: 'Steering', engine: 'Engine', gearbox: 'Clutch and gearbox',
  differential: 'Differential', brakes: 'Brakes', cooling: 'Cooling',
}

/** The camera: which one, and the mouse's orbit round its aim point (the orbit camera's, or a system camera's nudge). */
export interface CameraState {
  mode: CameraMode
  /** Angle round the aim from the camera's own direction, radians (positive to the car's left). */
  yaw: number
  /** Angle above the camera's own direction (orbit: above level), radians. */
  pitch: number
  /** Orbit: distance from the car's middle, m. System cameras: a scale on their own distance. */
  distance: number
}

/** What the world drawing reports back (packages/drive driveVehicle.ts). */
export type { WorldStatus }

/** The figures the side panel and the dock show, published about ten times a second. */
export interface TestDriveReadout {
  speedKmh: number
  rpm: number
  gear: Gear
  engine: TestDriveFrame['engine']
  clutch: TestDriveFrame['clutch']
  pedals: { throttle: number; brake: number; clutch: number; handbrake: number; steer: number }
  /** Steering wheel angle, degrees (+ left), and the road wheels', degrees. */
  steeringWheel: number
  roadWheels: [number, number]
  slope: number
  pitch: number
  roll: number
  coolant: number
  radiator: number
  thermostat: number
  fan: boolean
  brakeTemp: [number, number, number, number]
  clutchHeat: number
  fuelUsed: number
  /** The whole car's mass, kg. */
  mass: number
  travel: [number, number, number, number]
  load: [number, number, number, number]
  atStop: [number, number, number, number]
  surface: [string, string, string, string]
  abs: { front: string; rear: string }
  message: string
  /** Physics time per frame, ms (smoothed), and the share of the simulated time actually run. */
  physicsMs: number
  /** Where the car is, for the panel. */
  x: number
  y: number
  z: number
  heading: number
  road: string | null
  /** Metres along that road. */
  roadS: number
}

/**
 * The zone challenges as the view shows them (TEST_DRIVE 6.4): the run in progress for the HUD line, the result just
 * finished (shown briefly before its card), the card itself, the session's results, and the boards to draw.
 */
export interface ChallengeView {
  run: ChallengeStatus | null
  /** The newest result while the pause before its card runs. */
  finished: ChallengeResult | null
  /** The result card on screen, or null. */
  card: ChallengeResult | null
  /** Every result this session, newest last. */
  results: ChallengeResult[]
  /** The challenge features (their boards are drawn with the island); empty until the ground has loaded. */
  boards: ChallengeSpec[]
}

/**
 * Seconds a finished run's result stays in the HUD line, with a button that opens its card (2026-12-17: 1.5 s was
 * too short to see; the card itself still does not cover the road unasked).
 */
export const CARD_PAUSE = 8

/** A replay in progress (TEST_DRIVE 4.9): the simulated time shown and the span held, s. */
export interface ReplayView {
  t: number
  start: number
  end: number
}

export interface SimStatus {
  state: 'idle' | 'loading' | 'ready' | 'error'
  /** In plain words, for the visitor. */
  message: string
  /** With 'error': the error itself, as the browser gave it. */
  cause?: string
}

interface TestDriveState {
  active: boolean
  look: string
  xray: boolean
  /** Where the car is drawn: moved in place every frame by `tick` (no re-render); read it with `getState()`. */
  car: { x: number; y: number; z: number; heading: number }
  camera: CameraState
  world: WorldStatus
  sim: SimStatus
  readout: TestDriveReadout | null
  challenge: ChallengeView
  messages: Message[]
  /** Keys held, and positions set on screen. Mutated in place; `hold` and `setPointer` keep them current. */
  held: Held
  pointer: PointerControls
  timeScale: number
  paused: boolean
  /**
   * Picture in picture (TEST_DRIVE 5.3): with `on`, `inset` is drawn in a corner window over the main camera (the
   * driving camera, unless swapped with `Tab`).
   */
  pip: { on: boolean; inset: CameraState }
  /** Moments (TEST_DRIVE 6.3) on: events worth explaining, kept quietly for the Readouts panel (not shown over the road). */
  moments: boolean
  /** How many moments this drive has kept (changes when one is added, so the panel redraws). */
  momentCount: number
  /** The newest moment with a replay (its camera and start), until it has been replayed: the Replay button offers it. */
  lastMoment: { text: string; replay: MomentReplay } | null
  /**
   * Off the course: `off` far from every road for a while, `stuck` not moving although driven (wedged, beached, on the
   * sills); null while all is well. The HUD then offers Reset.
   */
  offCourse: OffCourse
  /** The handbrake switched on: a tap puts it on or off; a long press works it only while held. */
  handbrakeOn: boolean

  /** The replay being shown, or null while driving. During a replay `paused` and `timeScale` work its playback. */
  replay: ReplayView | null
  abs: boolean
  antiStall: boolean
  /** The first drive, with the anti-stall on for it: the line that says so shows until the car is under way (ui/FirstDriveNote.tsx). */
  firstDrive: boolean
  /** Who and what rides along: the driver alone, a passenger, or five people and luggage (mass.ts). */
  carLoad: Load
  /** The car's sound (engine, tyres, road and wind) on or off. */
  sound: boolean
  /** The lamps' switches and which are lit (lights.ts), for the controls; the rig reads `lampOutput()`. */
  lights: LightsView
  /** Night on the island (kept between visits): the switch on Auto then has the headlamps on. */
  night: boolean
  /** Opens the drive at the yard. While it is open (Retry): starts again what failed, and leaves the rest as it is. */
  open: () => void
  close: () => void
  /** Puts the car down at a named spot (and the simulation with it). */
  jumpTo: (spot: string) => void
  setCar: (car: Partial<TestDriveState['car']>) => void
  setCamera: (camera: Partial<CameraState>) => void
  setWorld: (world: Partial<WorldStatus>) => void
  hold: (control: keyof Held, down: boolean) => void
  setPointer: (control: Exclude<keyof PointerControls, 'direct'>, value: number | null) => void
  /** The on-screen 900° wheel's position (−1 full right to 1 full left, one to one), or null when let go. */
  setWheel: (value: number | null) => void
  /**
   * The on-screen clutch let go: it comes up through the keys' ramp (and the anti-stall) from where it was, as a
   * foot easing off, rather than snapping up.
   */
  letGoClutch: () => void
  /** Picture in picture showing `mode` in the corner, or off (null). */
  setPip: (mode: CameraMode | null) => void
  /** Moves the corner window's camera (dragged or pinched inside the window). */
  setPipCamera: (camera: Partial<CameraState>) => void
  releaseAll: () => void
  ignition: () => void
  selectGear: (gear: Gear) => void
  /** One place up (+1) or down (−1) the lever's order: R, N, 1 to 5. */
  shift: (by: number) => void
  setAbs: (on: boolean) => void
  setAntiStall: (on: boolean) => void
  setCarLoad: (load: Load) => void
  setSound: (on: boolean) => void
  setNight: (night: boolean) => void
  setHeadlamps: (head: HeadSwitch) => void
  /** Main beam and the rear fog lamp need the dipped beam: without it a message says so. */
  setMainBeam: (on: boolean) => void
  setFogLamp: (on: boolean) => void
  /** Main beam while held. */
  flashMain: (down: boolean) => void
  /** The indicator stalk to one side, or back if it is there already. */
  indicate: (side: Side) => void
  toggleHazards: () => void
  /** A short status message (a gamepad connected, say), as the events' own. */
  notify: (kind: string, text: string) => void
  setTimeScale: (scale: number) => void
  cycleTimeScale: () => void
  togglePause: () => void
  setMoments: (on: boolean) => void
  /** `B`: picture in picture on or off (on: the driving camera fills the screen, the system camera goes in the corner). */
  togglePip: () => void
  /** `Tab`: the main and the corner camera change places. */
  swapPip: () => void
  /**
   * Plays back the recording (the physics stands still meanwhile): from simulated time `at` (default: the oldest held),
   * through `camera` (default: the one in use), at `speed` (default 1). Nothing happens when nothing is recorded.
   */
  startReplay: (at?: number, camera?: CameraMode, speed?: number) => void
  /** Back to driving, where the replay was started. */
  stopReplay: () => void
  /** `Z`: starts a replay of everything held, or ends the one showing. */
  toggleReplay: () => void
  /**
   * The small Replay button: the newest moment, slowly from its camera, if there is one not yet seen and it is still
   * held; otherwise everything held (the last 12 s). Ends a replay that is showing.
   */
  replayRecent: () => void
  /** Moves the replay to simulated time t. */
  scrubReplay: (t: number) => void
  /**
   * Reset: the car back on its wheels, at rest. On a road (or on made ground: the yard, the ramp, a gravel area) it
   * stays where it is, facing along the road; anywhere else it goes to the nearest road (2026-12-17).
   */
  recover: () => void
  setXray: (xray: boolean) => void
  /** Picks a camera, with its own starting orbit (system cameras: straight on). */
  pickCamera: (mode: CameraMode) => void
  /** `V`: the next driving camera (from a system camera, back to the last driving one). */
  cycleDriving: () => void
  /** `C`: the next system camera. */
  cycleSystem: () => void
  /** Closes the result card (it stays in the session's results). */
  dismissCard: () => void
  /** Shows a result of this session again. */
  showCard: (index: number) => void
}

const NIGHT_KEY = 'openteardown-night'
/** Day unless the last visit ended by night. */
function rememberedNight() {
  try {
    return typeof window !== 'undefined' && localStorage.getItem(NIGHT_KEY) === '1'
  } catch {
    return false
  }
}

const STALL_KEY = 'openteardown-anti-stall'
/** Driven this far, m, the first drive is under way: its line goes, and the next drive is no longer the first. */
export const FIRST_DRIVE_M = 20
/**
 * What is remembered of the anti-stall: the visitor's own choice ('1' on, '0' off); 'had' once they have driven with it the first
 * time without choosing; null before that. (No window: the tests, which have driven before.)
 */
let stall: string | null = 'had'
try {
  if (typeof window !== 'undefined') stall = localStorage.getItem(STALL_KEY)
} catch {
  stall = null
}
function keepStall(value: string) {
  stall = value
  try {
    if (typeof window !== 'undefined') localStorage.setItem(STALL_KEY, value)
  } catch { /* no storage here, or it is blocked: kept as long as the visit */ }
}

export const CHASE: CameraState = { mode: 'chase', yaw: 0, pitch: 0.2, distance: 6.2 }

const atSpot = (id: string) => {
  const s = SPOTS[id] ?? SPOTS.yard
  return { x: s.x, y: s.y, z: s.z, heading: s.heading }
}

// The simulation and what it needs, outside React state.
let geometry: VehicleGeometry | null = null
let ground: (Ground & { nearestRoad?: (x: number, y: number) => RoadPlace | null; road?: (name: string) => RoadLike | undefined;
  startPosition?: [number, number, number] | null; waterLevel?: (x: number, y: number, reach?: number) => number }) | null = null
let sim: CarSim | null = null
let challenges: Challenges | null = null
/** The ground on its way, and the first simulation with it; null again if the ground does not come. */
let loading: Promise<void> | null = null
/** The simulation being made (its worker starting); null when none is. */
let building: Promise<void> | null = null
/** Stops the physics worker a minute after the drive closes (`stopWorker`). */
const rest = new WorkerRest(() => stopWorker())
let simClock = 0
let messageId = 0
const keys: KeyControls = newKeys()
const pad: PadControls = newPad()
/** Tilt steering's position (−1 to 1), or null when tilt is off (ui/tilt.ts sets it). */
let tilt: number | null = null
/** Controller buttons bound on/off, held (kept apart from the keyboard's so letting go of one never lets go of the other). */
const padHeld: Held = newHeld()
const anyHeld: Held = newHeld()
const HELD_KEYS = Object.keys(anyHeld) as (keyof Held)[]
const follow = newHeightFollow()
const lastShown = new Map<string, number>()
const recording = new Replay()
let replayFrame: TestDriveFrame | null = null
let replayPlaces: Float64Array | null = null
const replayCar: ReplayCar = { x: 0, y: 0, z: 0, heading: 0, lift: 0, lights: 0 }
const recordCar: ReplayCar = { x: 0, y: 0, z: 0, heading: 0, lift: 0, lights: 0 }
/** The lamps, and what a replay shows of them. */
const lights = new Lights()
const replayLamps = newOutput()
const lightInputs = { time: 0, brake: 0, gear: 'N' as Gear, engine: 'off' as TestDriveFrame['engine'], steeringWheel: 0, speed: 0, night: false }
/** Where a replay was started from, to go back to. */
const beforeReplay = { camera: null as CameraState | null, timeScale: 1, paused: false }
/** Zone visits, for showing each moment once per visit. */
const visit = { zone: null as number | null, id: 0 }
const live = { cardAt: Infinity, runKey: '', jumps: 0, resets: 0, physicsMs: 0, poseMs: 0, published: -1, lastRoad: null as string | null, driving: 'chase' as DrivingCamera, parked: false,
  offRoadFor: 0, stuckFor: 0, braked: 0, handbrakeLatchHint: 0,
  /** With the physics in the worker: the count of its moves the camera waits for (0: none). */
  moveAwaited: 0,
  /** The last place the simulation's numbers were all sound, for the guard in `tick`. */
  good: { x: 0, y: 0, heading: 0 } }
/**
 * A scripted driver for timing runs (`__testDrive.autodrive`, docs/performance/mainthread.mjs): sets the inputs and runs
 * the simulation for the frame in place of the player's controls; null for the player.
 */
let driver: ((dt: number) => void) | null = null
/** The handbrake switch: when it was last pressed, whether it was on then, and whether it is pressed now. */
const handbrakeSwitch = { pressed: false, at: 0, before: false }
/** This drive, for the Readouts panel. */
const session: SessionLog = newSession()
const inputs = { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }

/** A road's centre line, as terrain.ts keeps it. */
interface RoadLike { name: string; n: number; x: Float64Array; y: Float64Array; s: Float64Array; h?: Float64Array }

/** How the ground is loaded: the island's terrain in the browser; tests put a flat ground here. */
type GroundLoader = () => Promise<NonNullable<typeof ground>>
let loadGround: GroundLoader = async () => {
  const { loadTerrain } = await import('@openteardown/drive/world/terrain.ts')
  return loadTerrain(WORLD_URL, worldFetch)
}
/** sights.json, for being found (found.ts). */
const loadSights = async () => {
  const doc = await loadJson<{ sights?: FoundSight[]; things?: { g: string; sight: string; p: number[] }[] }>('sights.json')
  // What reacts at the sights (sightReactions.ts): glTF axes to the island's.
  const g = ground
  if (g && doc.things) {
    setSightReactions(new SightReactions(doc.things.map((t, index) => ({ index, sight: t.sight, g: t.g, x: t.p[0], y: -t.p[2] })),
      (x, y, r) => g.solidsNear(x, y, r), 5, (x, y) => g.height(x, y)))
  }
  return doc
}
/** The simulation class, loaded with the ground (it is only needed once the view opens). */
let makeSim: (g: VehicleGeometry, ground: Ground, x: number, y: number, heading: number) => Promise<CarSim> = async (g, gr, x, y, heading) => {
  if (physicsInWorker()) {
    try {
      const worker = new Worker(new URL('./carWorker.ts', import.meta.url), { type: 'module' })
      const link = await CarLink.open(worker as unknown as Port, g, { x, y, heading, load: useTestDrive.getState().carLoad, bugs: bugsRecorded() },
        new URL(WORLD_URL, document.baseURI).href)
      link.onBug = (rec, event, asked) => bugSink?.(rec, event, asked)
      link.onError = (message) => console.error('The physics worker stopped:', message)
      return link
    } catch (e) {
      console.warn('The physics run on the page this visit:', e)
    }
  }
  const { TestDrive } = await import('./testDrive.ts')
  return new TestDrive(g, gr, { x, y, heading })
}

/**
 * The physics run in a worker (perf revamp phase 6) wherever the browser has workers, unless the address says
 * `?physics=main`; on the page in the tests (no `Worker` in Node) and where the worker would not start.
 */
export function physicsInWorker() {
  if (workerGaveUp || typeof Worker === 'undefined' || typeof location === 'undefined') return false
  return new URLSearchParams(location.search).get('physics') !== 'main'
}
/** The worker failed or went quiet this visit: the physics run on the page from then on. */
let workerGaveUp = false
/** After one that went quiet (a phone may put it aside) the next opening of the drive tries another, once a visit. */
let tryAgain = false, triedAgain = false
/** A worker that has not answered a frame for this long is given up, ms (*provisional*: a phone may drop a worker unannounced). */
const WORKER_QUIET_MS = 3000
/**
 * A worker that failed or went quiet after it started: the physics go on on the page, the car put back where it was
 * last seen (its speed is lost), rather than the car standing still for ever. True when it was given up.
 */
function giveUpQuietWorker(s: CarSim) {
  if (!(s instanceof CarLink) || (!s.failed && s.quietMs < WORKER_QUIET_MS)) return false
  console.warn('The physics worker stopped answering; the physics run on the page from now on.')
  workerGaveUp = true
  tryAgain = !s.failed && !triedAgain
  s.close()
  sim = null
  void build()
  return true
}
/** A body step, s (testDrive.ts `BODY_STEP`; that file is only loaded where the physics run). */
const BODY_STEP = 1 / 1000
/** How many of them a frame runs where they run on the page: no more than the picture can bear, the car slows down instead. */
const budget = new StepBudget()
/** For tests: a clock of their own for the page's physics; null runs every step, as without a page. */
export function setPhysicsClock(clock: (() => number) | null) {
  budget.clock = clock
}
/** The bug recorder's flag (ui/bugReport.ts): a dev build or `?debug`. */
const bugsRecorded = () => Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV) ||
  (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug'))
/** Where the worker's bug recordings go (ui/bugReport.ts sends them to the dev server). */
let bugSink: ((rec: Recording, event: WatchEvent | undefined, asked: boolean) => void) | null = null
export function setBugSink(fn: typeof bugSink) { bugSink = fn }
/** "Report a bug" with the physics in the worker: asks its recorder (the recording comes to the sink); false on the page. */
export function askWorkerBug(kind: string, extra: Record<string, unknown>) {
  if (!(sim instanceof CarLink)) return false
  sim.takeBug(kind, extra)
  return true
}
/**
 * With the physics in the worker, the frames after the store put the car somewhere new (afterReset) still show the old
 * place until the worker's frame from the new one is in (carLink.ts): the chase camera then starts again behind it.
 */
function cameraAfterWorkerMove() {
  if (!(sim instanceof CarLink) || live.moveAwaited === 0 || sim.movesSeen < live.moveAwaited) return
  live.moveAwaited = 0
  follow.ready = false
  live.jumps++
}

/** The running simulation, once the ground and the model's geometry are in (the rig reads its frame). */
export const testDrive = (): CarSim | null => sim
/** The simulation when it runs on the page (the collision overlay's contact dots, tests); null while it is in the worker. */
export const pageSim = (): TestDrive | null => (sim instanceof CarLink ? null : (sim as TestDrive | null))
/** Called after each step of the simulation, before the store's own guard (the bug recorder's watchdog, dev builds and `?debug`). */
const simWatchers = new Set<(sim: TestDrive) => void>()
export function watchSim(fn: (sim: TestDrive) => void) {
  simWatchers.add(fn)
  return () => { simWatchers.delete(fn) }
}
/** The ground the simulation drives on, once loaded (the island's terrain in the browser): for the phone report and the bug recorder. */
export const currentGround = () => ground

/** For tests: replaces the ground loader (and drops any loaded ground and simulation: the next `open` is a new drive). */
export function setGroundLoader(loader: GroundLoader) {
  loadGround = loader
  ground = null
  sim = null
  challenges = null
  loading = null
  building = null
  rest.cancel()
  useTestDrive.setState({ active: false })
}

/** The zone challenges, once the ground (and its features) has loaded. */
export const challengeWatcher = () => challenges

export const useTestDrive = create<TestDriveState>((set, get) => ({
  active: false,
  look: 'chase',
  xray: false,
  car: atSpot('yard'),
  camera: CHASE,
  world: { state: 'idle', message: '', stats: null },
  sim: { state: 'idle', message: '' },
  readout: null,
  challenge: { run: null, finished: null, card: null, results: [], boards: [] },
  messages: [],
  held: newHeld(),
  pointer: newPointer(),
  timeScale: 1,
  paused: false,
  moments: true,
  offCourse: null,
  handbrakeOn: false,
  momentCount: 0,
  lastMoment: null,
  pip: { on: false, inset: { mode: 'suspension', yaw: 0, pitch: 0, distance: 1 } },
  replay: null,
  abs: true,
  // Off by default: the clutch is the driver's own (2026-12-16); Settings turns the anti-stall's foot on, and `open` for a first drive.
  antiStall: false,
  firstDrive: false,
  carLoad: 'driver',
  sound: true,
  lights: viewLights(lights, null),
  night: rememberedNight(),
  open: () => {
    rest.cancel()
    if (get().active) return startSim()
    const car = get().car
    Object.assign(car, atSpot('yard'))
    follow.ready = false
    Object.assign(session, newSession())
    lights.reset()
    set({ lights: viewLights(lights, null), active: true, look: 'chase', camera: CHASE, xray: false, messages: [], momentCount: 0, lastMoment: null, offCourse: null,
      antiStall: stall === '1' || stall === null, firstDrive: stall === null })
    if (tryAgain && !building) {
      tryAgain = workerGaveUp = false
      triedAgain = true
      sim = null
    }
    if (sim) {
      sim.reset(car.x, car.y, simFromCompass(car.heading))
      afterReset()
    }
    startSim()
  },
  close: () => {
    get().stopReplay()
    get().releaseAll()
    set({ active: false })
    if (sim instanceof CarLink) rest.wait()
  },
  jumpTo: (spot) => {
    const s = SPOTS[spot] ?? SPOTS.yard
    const car = get().car
    Object.assign(car, atSpot(spot))
    follow.ready = false
    if (sim) {
      sim.reset(s.x, s.y, simFromCompass(s.heading))
      afterReset()
    } else live.jumps++
    // A new object, so anything watching the car (the side panel) hears of the move.
    set({ car: { ...car } })
  },
  setCar: (car) => set((s) => ({ car: { ...s.car, ...car } })),
  // A system camera looks through the body (TEST_DRIVE 5.2); the driving cameras show it solid.
  setCamera: (camera) => set((s) => {
    const next = { ...s.camera, ...camera }
    return { camera: next, xray: isSystemCamera(next.mode) }
  }),
  setWorld: (world) => set((s) => ({ world: { ...s.world, ...world } })),
  hold: (control, down) => {
    get().held[control] = down
    if (control === 'handbrake') handbrakeButton(simClock)
  },
  setPointer: (control, value) => {
    const p = get().pointer
    if (control === 'steer') {
      p.steer = value
      p.direct = false
    } else p[control] = value ?? 0
    if (control === 'handbrake') handbrakeButton(simClock)
    set({ pointer: { ...p } })
  },
  setWheel: (value) => {
    const p = get().pointer
    p.steer = value
    p.direct = value !== null
    set({ pointer: { ...p } })
  },
  letGoClutch: () => {
    const p = get().pointer
    keys.clutch = Math.max(keys.clutch, p.clutch)
    p.clutch = 0
    set({ pointer: { ...p } })
  },
  setPip: (mode) => {
    const s = get()
    if (mode === null) return set({ pip: { ...s.pip, on: false } })
    const inset = isSystemCamera(mode) ? { mode, yaw: 0, pitch: 0, distance: 1 } : mode === 'orbit' ? { ...CHASE, mode } : { ...s.camera, mode }
    set({ pip: { on: true, inset } })
  },
  setPipCamera: (camera) => set((s) => ({ pip: { ...s.pip, inset: { ...s.pip.inset, ...camera } } })),
  releaseAll: () => {
    Object.assign(get().held, newHeld())
    Object.assign(keys, newKeys())
    Object.assign(pad, newPad())
    Object.assign(padHeld, newHeld())
    tilt = tilt === null ? null : 0
    lights.switches.flash = false
    // Let go without a press counted: the switch stays as it is.
    handbrakeSwitch.pressed = false
    set({ pointer: newPointer() })
  },
  ignition: () => {
    if (!sim) return
    applyInputs(0)
    sim.ignition()
  },
  selectGear: (gear) => {
    if (!sim) return
    applyInputs(0)
    sim.selectGear(gear)
  },
  shift: (by) => {
    if (!sim) return
    const gear = GEARS[GEARS.indexOf(sim.drivetrain.gear) + by]
    if (gear !== undefined) get().selectGear(gear)
  },
  setAbs: (abs) => set({ abs }),
  setAntiStall: (antiStall) => {
    keepStall(antiStall ? '1' : '0')
    set({ antiStall, firstDrive: false })
  },
  setCarLoad: (carLoad) => {
    set({ carLoad })
    sim?.setLoad(carLoad)
  },
  setSound: (sound) => set({ sound }),
  setNight: (night) => {
    set({ night })
    try {
      localStorage.setItem(NIGHT_KEY, night ? '1' : '0')
    } catch { /* no storage here, or it is blocked: night lasts as long as the visit */ }
  },
  setHeadlamps: (head) => {
    lights.setHead(head)
    publishLights()
  },
  setMainBeam: (on) => {
    if (!lights.setMain(on)) get().notify('mainBeam', needsDipped('Main beam'))
    publishLights()
  },
  setFogLamp: (on) => {
    if (!lights.setFog(on)) get().notify('fogLamp', needsDipped('The rear fog lamp'))
    publishLights()
  },
  flashMain: (down) => {
    lights.switches.flash = down
    publishLights()
  },
  indicate: (side) => {
    lights.indicate(side)
    publishLights()
  },
  toggleHazards: () => {
    lights.toggleHazards()
    publishLights()
  },
  notify: (kind, text) =>
    set((s) => ({ messages: updateMessages(s.messages, simClock, { kind, text }, lastShown, () => ++messageId) })),
  setTimeScale: (timeScale) => set({ timeScale }),
  cycleTimeScale: () => set((s) => ({ timeScale: nextTimeScale(s.timeScale) })),
  togglePause: () => set((s) => ({ paused: !s.paused })),
  setMoments: (moments) => set({ moments }),
  togglePip: () => {
    const s = get()
    if (s.pip.on) {
      set({ pip: { ...s.pip, on: false } })
      return
    }
    // The system camera in use (or the last one) goes in the corner; the driving camera fills the screen.
    const inset = isSystemCamera(s.camera.mode) ? s.camera : isSystemCamera(s.pip.inset.mode) ? s.pip.inset
      : { mode: 'suspension' as CameraMode, yaw: 0, pitch: 0, distance: 1 }
    set({ pip: { on: true, inset } })
    if (isSystemCamera(s.camera.mode)) get().pickCamera(live.driving)
  },
  swapPip: () => {
    const s = get()
    if (!s.pip.on) return
    const main = s.camera
    set({ pip: { on: true, inset: main } })
    get().setCamera(s.pip.inset)
  },
  startReplay: (at, camera, speed) => {
    if (!sim || !recording.count) return
    const s = get()
    if (!s.replay) {
      beforeReplay.camera = s.camera
      beforeReplay.timeScale = s.timeScale
      beforeReplay.paused = s.paused
      get().releaseAll()
    }
    replayFrame ??= copyFrame(sim.frame)
    const t = Math.min(Math.max(at ?? recording.start, recording.start), recording.end)
    set({ replay: { t, start: recording.start, end: recording.end }, paused: false, timeScale: speed ?? 1 })
    if (camera) get().pickCamera(camera)
    live.jumps++
  },
  stopReplay: () => {
    if (!get().replay) return
    set({ replay: null, timeScale: beforeReplay.timeScale, paused: beforeReplay.paused })
    if (beforeReplay.camera) get().setCamera(beforeReplay.camera)
    follow.ready = false
    live.jumps++
    if (sim) writeCar(sim.frame, 0)
  },
  toggleReplay: () => (get().replay ? get().stopReplay() : get().startReplay()),
  replayRecent: () => {
    const s = get()
    if (s.replay) return s.stopReplay()
    const m = s.lastMoment
    set({ lastMoment: null })
    if (m && m.replay.at + MOMENT_LEAD >= recording.start) s.startReplay(m.replay.at, m.replay.camera as CameraMode, MOMENT_REPLAY_SPEED)
    else s.startReplay()
  },
  scrubReplay: (t) => {
    const r = get().replay
    if (r) set({ replay: { ...r, t: Math.min(Math.max(t, r.start), r.end) } })
  },
  recover: () => {
    if (!sim) return
    if (get().replay) get().stopReplay()
    const f = sim.frame
    const x = Number.isFinite(f.position[0]) ? f.position[0] : live.good.x
    const y = Number.isFinite(f.position[1]) ? f.position[1] : live.good.y
    const heading = Number.isFinite(f.heading) ? f.heading : live.good.heading
    const place = resetHere(x, y, heading) ?? roadPlace(x, y, heading, true)
    sim.reset(place.x, place.y, place.heading)
    afterReset()
  },
  setXray: (xray) => set({ xray }),
  pickCamera: (mode) => {
    if (!isSystemCamera(mode)) live.driving = mode
    get().setCamera(isSystemCamera(mode) || mode === 'driver' ? { mode, yaw: 0, pitch: 0, distance: 1 } : mode === 'orbit' ? { ...CHASE, mode } : { mode })
  },
  cycleDriving: () => {
    const mode = get().camera.mode
    const next = isSystemCamera(mode) ? live.driving : DRIVING_CAMERAS[(DRIVING_CAMERAS.indexOf(mode) + 1) % DRIVING_CAMERAS.length]
    get().pickCamera(next)
  },
  cycleSystem: () => {
    const mode = get().camera.mode
    const at = isSystemCamera(mode) ? SYSTEM_CAMERAS.indexOf(mode) + 1 : 0
    get().pickCamera(SYSTEM_CAMERAS[at % SYSTEM_CAMERAS.length])
  },
  dismissCard: () => {
    live.cardAt = Infinity
    set((s) => ({ challenge: { ...s.challenge, card: null, finished: null } }))
  },
  showCard: (index) => set((s) => ({ challenge: { ...s.challenge, card: s.challenge.results[index] ?? null } })),
}))

/** Why main beam or the fog lamp did not come on. */
const needsDipped = (what: string) => lights.switches.head === 'dipped'
  ? `${what} needs the engine running: the headlamps are off with the key.`
  : `${what} needs the dipped headlamps: turn the headlamp switch to Dipped.`

/** The switches and lit lamps, for the controls, when something in them changed. */
function publishLights(bits?: number) {
  const before = useTestDrive.getState().lights
  const now = viewLights(lights, before, bits)
  if (now !== before) useTestDrive.setState({ lights: now })
}

/** The lamps as they are now, or as the replay showing had them. */
export const lampOutput = (): LampOutput => (useTestDrive.getState().replay ? replayLamps : lights.out)

const cabinNow: CabinOutput = { indicator: null, hazards: false, telltales: newTelltales() }
/**
 * The indicator stalk, the hazard button and the telltales (CAR_REVAMP.md phase 9), live or as a replay shows them. A replay
 * keeps the lamps but not the switches, so there the stalk and the button rest while the telltales follow the lamps.
 * `handbrake` is the lever's travel, 0 to 1; `keyOn` whether the frame's engine is cranking or running.
 */
export function cabinOutput(handbrake: number, keyOn: boolean): CabinOutput {
  if (!useTestDrive.getState().replay) return lights.cabin(handbrake, cabinNow)
  cabinNow.indicator = null
  cabinNow.hazards = false
  telltales(replayLamps, handbrake, keyOn, cabinNow.telltales)
  return cabinNow
}

/** Works the lamps from the frame. They only read it: nothing here reaches the simulation. */
function workLights(f: TestDriveFrame) {
  const i = lightInputs
  i.time = f.time
  i.brake = f.pedals.brake
  i.gear = f.gear
  i.engine = f.engine
  i.steeringWheel = f.steering.wheelAngle
  i.speed = f.speed
  i.night = useTestDrive.getState().night
  lights.update(i)
  recordCar.lights = packLamps(lights.out)
  publishLights(recordCar.lights)
}

/** After the simulation was put somewhere new: the floating origin and the chase camera jump with it. */
function afterReset() {
  if (sim instanceof CarLink) live.moveAwaited = sim.movesSent
  live.resets++
  lights.moved()
  follow.ready = false
  live.jumps++
  live.parked = true
  live.offRoadFor = 0
  live.stuckFor = 0
  // The parking hold stands in for the handbrake switch (a tap then lets both go).
  if (useTestDrive.getState().offCourse || useTestDrive.getState().handbrakeOn) useTestDrive.setState({ offCourse: null, handbrakeOn: false })
  recording.clear()
  if (useTestDrive.getState().replay) useTestDrive.setState({ replay: null })
  // A car put somewhere new ends any run without a result.
  challenges?.abort()
  if (useTestDrive.getState().challenge.run) setChallenge({ run: null })
  live.runKey = ''
  if (!sim) return
  writeCar(sim.frame, 0)
}

/**
 * Loads the ground (once) and builds the simulation, when the model's geometry is in too. Called again, it starts only what
 * failed: a ground that is there or on its way, and a simulation that runs, are left alone.
 */
function startSim() {
  retryFound()
  if (sim) return
  if (loading) return void build()
  useTestDrive.setState({ sim: { state: 'loading', message: 'Loading the ground for the physics…' } })
  loading = loadGround().then((g) => {
    ground = g
    // The challenges read the same features.json the physics loaded (one download).
    const features = (g as { features?: Feature[] }).features
    if (features) {
      challenges = new Challenges(features)
      setChallenge({ boards: challengeSpecs(features) })
    }
    if (g.startPosition) Object.assign(SPOTS.yard, { x: g.startPosition[0], y: g.startPosition[1], z: g.startPosition[2] })
  }).then(build, (e: unknown) => {
    loading = null
    simFailed(loadFailure(e), e)
  })
}

/** Builds the simulation, one at a time, once the ground and the geometry are in: only for an open drive (a closed one needs no worker). */
async function build() {
  if (sim || !geometry || !ground || !useTestDrive.getState().active) return
  await (building ??= buildSim(geometry, ground).catch((e: unknown) => simFailed('The physics could not be started.', e)).finally(() => { building = null }))
}

async function buildSim(g: VehicleGeometry, on: Ground) {
  useTestDrive.setState({ sim: { state: 'loading', message: 'Starting the physics…' } })
  const { x, y, heading } = useTestDrive.getState().car
  const made = await makeSim(g, on, x, y, simFromCompass(heading))
  const { car, carLoad, active } = useTestDrive.getState()
  // Sent somewhere else while the physics were starting.
  if (car.x !== x || car.y !== y || car.heading !== heading) made.reset(car.x, car.y, simFromCompass(car.heading))
  sim = made
  sim.setLoad(carLoad)
  afterReset()
  useTestDrive.setState({ sim: { state: 'ready', message: '' } })
  // Closed while it was starting.
  if (!active && sim instanceof CarLink) rest.wait()
}

/** The physics did not start: plain words for the visitor, the error in the console and in `cause`. `open()` tries again. */
function simFailed(message: string, e: unknown) {
  console.error(message, e)
  useTestDrive.setState({ sim: { state: 'error', message, cause: String(e) } })
}

/** The drive has been closed for a minute: its worker stops. The next opening starts one as the first did. */
function stopWorker() {
  if (!(sim instanceof CarLink) || useTestDrive.getState().active) return
  sim.close()
  sim = null
  useTestDrive.setState({ sim: { state: 'idle', message: '' } })
}

/** The rig hands over the model's geometry (from its node extras) when it mounts. */
export function attachGeometry(g: VehicleGeometry) {
  geometry = g
  void build()
}

/** Lets the clutch key up as the Drive view does (its anti-stall holds the pedal while the revs are low). */
const letClutchUp = (value: number, rate: number, h: number) =>
  sim
    ? releaseClutch(sim.drivetrain, value, rate, h, useTestDrive.getState().antiStall, stopping())
    : Math.max(0, value - rate * h)

/** Brake or handbrake on with the accelerator off: a driver coming to a stop (for the anti-stall). */
function stopping() {
  const { pointer } = useTestDrive.getState()
  return Math.max(keys.brake, keys.handbrake, pointer.brake, pointer.handbrake, pad.brake, pad.handbrake) > 0.05 &&
    Math.max(keys.throttle, pointer.throttle, pad.throttle) < 0.05
}

/**
 * The controller's analogue controls and its on/off ones held (ui/gamepad.ts reads them each frame through the
 * bindings; its other buttons run the store's actions).
 */
export function setPad(controls: PadControls, held?: Held) {
  Object.assign(pad, controls)
  if (held) Object.assign(padHeld, held)
}

/** Tilt steering's position, or null when it is off. */
export function setTilt(value: number | null) {
  tilt = value
}

/** The clutch pedal (1 = down) below which, with a gear in, the parking brake lets go: as the clutch starts to bite (0.9). */
const PARK_RELEASE_CLUTCH = 0.85

/** A press of the handbrake shorter than this switches it on or off; a longer one works it only while held, s. */
export const HANDBRAKE_TAP = 0.35

/**
 * The handbrake as a switch (2026-12-16): the key or the on-screen button pressed briefly turns it on, or off when it
 * was on (also the parking hold a new place puts on); held longer it works only while held, as a lever pulled for a
 * turn and let go, and afterwards it is as it was. A controller's handbrake stays a plain lever (analogue).
 */
function handbrakeButton(now: number) {
  // Called as the key or button goes down and up (not once a frame): a quick tap can begin and end between frames.
  const s = useTestDrive.getState()
  const pressed = s.held.handbrake || s.pointer.handbrake > 0.5
  const hb = handbrakeSwitch
  if (pressed === hb.pressed) return
  hb.pressed = pressed
  if (pressed) {
    hb.at = now
    hb.before = s.handbrakeOn || live.parked
    live.parked = false
    return
  }
  const on = now - hb.at < HANDBRAKE_TAP ? !hb.before : hb.before
  if (on !== s.handbrakeOn) useTestDrive.setState({ handbrakeOn: on })
}

/** Where the store's inputs go into the simulation; `speed` (m/s) limits the steering. */
function applyInputs(speed: number) {
  if (!sim) return
  const { pointer, abs } = useTestDrive.getState()
  combineInputs(inputs, keys, pointer, speed, pad, tilt)
  // A control that is not at a number (a touch on a box of no size, a sensor) would make the whole car one, for good.
  for (const k of ['throttle', 'brake', 'clutch', 'handbrake', 'steer'] as const) {
    if (Number.isFinite(inputs[k])) continue
    noteProblem(`input ${k}`, `Input not a number: ${k} (pointer ${pointer[k]}, keys ${keys[k]}, pad ${pad[k]})`)
    inputs[k] = 0
  }
  const i = sim.inputs
  i.throttle = inputs.throttle
  i.brake = inputs.brake
  i.clutch = inputs.clutch
  // A car put down somewhere (a place, Back on the road) stands on its parking brake until the driver drives off,
  // as an electric parking brake lets go: the accelerator, a gear in with the clutch coming up (pulling away on the
  // clutch alone), or the handbrake worked by hand. On a slope it would otherwise roll off before a hand is on the
  // controls (2026-12-16: 9 km/h within 2.5 s at the forest trail). It never holds a car that is already moving.
  if (live.parked && (inputs.throttle > 0.05 || speed > 1 ||
    (sim.frame.gear !== 'N' && inputs.clutch < PARK_RELEASE_CLUTCH))) live.parked = false
  i.handbrake = live.parked || useTestDrive.getState().handbrakeOn ? 1 : inputs.handbrake
  i.steer = inputs.steer
  i.abs = abs
}

/** Copies the simulated car into the store's `car` (in place) for the world drawing and cameras. */
function writeCar(f: TestDriveFrame, dt: number) {
  const car = useTestDrive.getState().car
  car.x = f.position[0]
  car.y = f.position[1]
  car.z = followHeight(follow, f.position[2], f.velocity[2], dt)
  car.heading = compassFromSim(f.heading)
}

/** Counts the times the car was put somewhere new (the chase camera then starts again behind it). */
export const jumps = () => live.jumps

/** How much higher the car's origin is than the height the world follows, m: drawn on the model as bounce. */
export function bodyLift() {
  if (useTestDrive.getState().replay) return replayCar.lift
  return sim ? sim.frame.position[2] - useTestDrive.getState().car.z : 0
}

/** Where the cones and light props are drawn (movables.ts), replays included; null when there are none. */
export function movablePlaces(): Float64Array | null {
  if (!sim?.movables.count) return null
  const r = useTestDrive.getState().replay
  if (!r) return sim.movables.place
  replayPlaces ??= sim.movables.home.slice()
  return recording.samplePlaces(r.t, replayPlaces) ? replayPlaces : sim.movables.place
}

/** The recording replays play from (for tests and the timeline). */
export const replayRecording = () => recording

/**
 * One frame: held keys move the controls, the inputs go in, the simulation runs `dt` seconds of real time (scaled
 * and paused as set), the car is copied out, events become messages and the readouts are published now and then.
 * Returns the frame, or null while the simulation is not ready. Allocates nothing unless something is published.
 */
export function tick(dt: number): TestDriveFrame | null {
  const state = useTestDrive.getState()
  if (!sim || !state.active) return null
  if (giveUpQuietWorker(sim)) return null
  if (state.replay) return replayTick(dt, state)
  for (const k of HELD_KEYS) anyHeld[k] = state.held[k] || padHeld[k]
  rampKeys(keys, anyHeld, dt, letClutchUp)
  applyInputs(Math.abs(sim.frame.speed))
  sim.timeScale = state.timeScale
  sim.paused = state.paused
  const t0 = performance.now()
  // `ran`: the part of `dt` that was run, on the page itself (stepBudget.ts).
  let ran = dt
  if (driver) driver(dt)
  else if (sim instanceof CarLink || state.paused) sim.update(dt)
  else {
    const wanted = Math.min(MOST_FRAME, dt * state.timeScale) / BODY_STEP
    const steps = budget.allow(wanted, dt)
    if (steps < wanted) ran = (steps * BODY_STEP) / state.timeScale
    sim.update(ran)
    budget.ran(steps)
  }
  cameraAfterWorkerMove()
  if (!(sim instanceof CarLink)) for (const w of simWatchers) w(sim as TestDrive)
  guardNumbers(sim)
  const ms = performance.now() - t0
  live.physicsMs += (ms - live.physicsMs) * 0.05
  const f = sim.frame
  writeCar(f, state.paused ? 0 : ran * state.timeScale)
  if (!state.paused) {
    session.distance += Math.abs(f.speed) * ran * state.timeScale
    session.seconds += ran * state.timeScale
    session.topKmh = Math.max(session.topKmh, Math.abs(f.speedKmh))
    if (state.firstDrive && session.distance > FIRST_DRIVE_M) {
      keepStall('had')
      useTestDrive.setState({ firstDrive: false })
    }
  }
  simClock += dt
  const car = state.car
  recordCar.x = car.x
  recordCar.y = car.y
  recordCar.z = car.z
  recordCar.heading = car.heading
  recordCar.lift = f.position[2] - car.z
  workLights(f)
  recording.record(f, recordCar, sim.movables)

  let messages = state.messages
  for (const e of f.events) {
    const text = eventMessage(e)
    if (!text) continue
    if (STATUS_EVENTS.has(e.kind)) {
      messages = updateMessages(messages, simClock, { kind: e.kind, text }, lastShown, () => ++messageId)
      continue
    }
    // A moment (TEST_DRIVE 6.3) is not shown while driving (2026-12-16: the pop-ups got in the way); it is kept for
    // the Readouts panel, once per kind and end of the car, with how often it happened.
    if (state.moments) {
      const camera = momentCamera(e)
      logMoment(e.kind, e.index < 2 ? 'f' : 'r', text, camera ? { at: e.time - MOMENT_LEAD, camera } : null)
    }
  }
  if (e0Sea(f)) recoverFromSea()
  // Set upright where the ground is too steep to drive (a cliff, a bank): it would only tumble again. To a road.
  else if (f.events.some((e) => e.kind === 'righted') && !standable(f.position[0], f.position[1])) state.recover()
  messages = updateMessages(messages, simClock, null, lastShown, () => ++messageId)
  if (messages !== state.messages) useTestDrive.setState({ messages })

  if (challenges) watchChallenges(challenges, f, sim)
  if (!state.paused) watchCourse(f, dt)
  // The sights, found on the island's own ground (task 10 phase 3; not on the tests' flat ground).
  if (!state.paused && !state.replay && ground?.nearestRoad) {
    watchFound(f.position[0], f.position[1], dt, loadSights)
    sightReactions?.step(f.position[0], f.position[1], f.velocity[0], f.velocity[1], f.events.some((e) => e.kind === 'solid'), dt)
  }

  if (simClock - live.published > 0.1) {
    live.published = simClock
    useTestDrive.setState({ readout: readout(f, state) })
    publishRun()
  }
  return f
}

/** A replay frame: no physics, the recording sampled at the replay's time, which runs at `timeScale` unless paused. */
function replayTick(dt: number, state: TestDriveState): TestDriveFrame | null {
  const r = state.replay!
  if (!replayFrame) return null
  let t = r.t
  if (!state.paused) t = Math.min(r.end, t + dt * state.timeScale)
  if (!recording.sample(t, replayFrame, replayCar)) return null
  const car = state.car
  car.x = replayCar.x
  car.y = replayCar.y
  car.z = replayCar.z
  car.heading = replayCar.heading
  unpackLamps(replayCar.lights ?? 0, replayLamps)
  publishLights(replayCar.lights)
  simClock += dt
  if (t !== r.t) {
    r.t = t
    if (t >= r.end) useTestDrive.setState({ paused: true })
  }
  if (simClock - live.published > 0.1) {
    live.published = simClock
    useTestDrive.setState({ replay: { ...r }, readout: readout(replayFrame, state) })
  }
  return replayFrame
}

function setChallenge(part: Partial<ChallengeView>) {
  useTestDrive.setState((s) => ({ challenge: { ...s.challenge, ...part } }))
}

/** Feeds the frame to the challenges; a result shows in the HUD for `CARD_PAUSE`, its card from the Readouts panel. */
function watchChallenges(c: Challenges, f: TestDriveFrame, s: CarSim) {
  const done = c.update(f, s.vehicle.contactPoint)
  if (done.length) {
    const last = done[done.length - 1]
    const ch = useTestDrive.getState().challenge
    setChallenge({ finished: last, run: c.status(), results: [...ch.results, ...done] })
    live.runKey = ''
    // The result shows in the HUD's line for a moment; its card is in the Readouts panel's results rather than
    // covering the road (2026-12-16).
    live.cardAt = simClock + CARD_PAUSE
  }
  if (simClock >= live.cardAt) {
    live.cardAt = Infinity
    setChallenge({ finished: null })
  }
}

/** The run in progress for the HUD, published with the readouts (only when its tenth of a second or note changed). */
function publishRun() {
  const run = challenges?.status() ?? null
  const key = run ? `${run.zone} ${Math.floor(run.elapsed * 10)} ${run.note}` : ''
  if (key === live.runKey) return
  live.runKey = key
  setChallenge({ run })
}

/** Height of the ground at (x, y) in build axes, or NaN before it has loaded (the cameras keep above it). */
export const groundHeight = (x: number, y: number) => (ground ? ground.height(x, y) : NaN)

/** Half a tyre's footprint, m: where water is looked for round a contact point. */
const FOOT = 0.1

/**
 * Depth of standing water (a puddle) a tyre at (x, y, z) runs through, build axes, m; 0 where dry (for splashes). A tyre
 * bridges a small puddle's hollow, so its contact point can sit above the water while its footprint is in it: the deepest
 * water over the ground at the contact point and four points round it counts.
 */
export const waterDepth = (x: number, y: number, z: number) => {
  const g = ground
  if (!g?.waterLevel || g.waterLevel(x, y, FOOT) === -Infinity) return 0
  let deepest = g.waterLevel(x, y) - Math.min(z, g.height(x, y))
  for (let k = 0; k < 4; k++) {
    const px = x + (k === 0 ? FOOT : k === 1 ? -FOOT : 0), py = y + (k === 2 ? FOOT : k === 3 ? -FOOT : 0)
    deepest = Math.max(deepest, g.waterLevel(px, py) - g.height(px, py))
  }
  return deepest > 0 ? deepest : 0
}

/** Times the car has been put somewhere new (a spot, Reset, the sea): what cleans it. */
export const resets = () => live.resets

/** The physics' share of the frame, ms (smoothed), for the debug readout and timing scripts. */
export const physicsMs = () => live.physicsMs

/** The rig reports how long posing the car took, ms; smoothed here for timing scripts. */
export function reportPoseMs(ms: number) {
  live.poseMs += (ms - live.poseMs) * 0.05
}
export const poseMs = () => live.poseMs

function readout(f: TestDriveFrame, state: TestDriveState): TestDriveReadout {
  const DEG = 180 / Math.PI
  const four = <T,>(a: ArrayLike<T>) => [a[0], a[1], a[2], a[3]] as [T, T, T, T]
  const surf = (id: number) => (ground && 'grips' in ground ? (ground as { grips: { name: string }[] }).grips[id]?.name : undefined) ?? String(id)
  const place = ground?.nearestRoad?.(f.position[0], f.position[1])
  if (place) live.lastRoad = place.road
  const zone = place ? (ground?.road?.(place.road) as { zone?: number | null } | undefined)?.zone ?? null : null
  if (zone !== visit.zone) {
    visit.zone = zone
    visit.id++
  }
  return {
    speedKmh: f.speedKmh,
    rpm: f.rpm,
    gear: f.gear,
    engine: f.engine,
    clutch: f.clutch,
    pedals: { ...f.pedals, steer: inputs.steer },
    steeringWheel: f.steering.wheelAngle * DEG,
    roadWheels: [f.wheelSteer[0] * DEG, f.wheelSteer[1] * DEG],
    slope: f.slope,
    pitch: f.pitch * DEG,
    roll: f.roll * DEG,
    coolant: f.coolant,
    radiator: f.radiator,
    thermostat: f.thermostat,
    fan: f.fan,
    brakeTemp: four(f.brakeTemp),
    clutchHeat: f.clutchHeat,
    fuelUsed: f.fuelUsed,
    mass: f.mass,
    travel: four(f.travel),
    load: four(f.load),
    atStop: four(f.atStop),
    surface: [surf(f.surface[0]), surf(f.surface[1]), surf(f.surface[2]), surf(f.surface[3])],
    abs: { front: f.abs.front, rear: f.abs.rear },
    message: f.messageTime > 0 ? f.message : '',
    physicsMs: Math.round(live.physicsMs * 100) / 100,
    x: state.car.x,
    y: state.car.y,
    z: f.position[2],
    heading: state.car.heading,
    road: place ? place.road : null,
    roadS: place ? place.s : 0,
  }
}

/**
 * The nearest road's centre line near (x, y), facing along it the way nearest `simHeading`; else (x, y) itself.
 * `anywhere`: past the lookup's reach (15 m beyond a road's edge) search every road's centre line instead, so Reset
 * works from the middle of a field or a beach (it used to set the car down where it was).
 */
function roadPlace(x: number, y: number, simHeading: number, anywhere = false) {
  const place = ground?.nearestRoad?.(x, y) ?? (anywhere ? nearestCentre(x, y) : null)
  const road = place && ground?.road?.(place.road)
  if (!place || !road) return { x, y, heading: simHeading }
  let i = 0
  while (i < road.n - 2 && road.s[i + 1] < place.s) i++
  const ds = road.s[i + 1] - road.s[i] || 1
  const t = Math.max(0, Math.min(1, (place.s - road.s[i]) / ds))
  const dx = road.x[i + 1] - road.x[i]
  const dy = road.y[i + 1] - road.y[i]
  let heading = Math.atan2(dy, dx)
  if (Math.cos(heading - simHeading) < 0) heading += Math.PI
  return { x: road.x[i] + dx * t, y: road.y[i] + dy * t, heading }
}

/** Roads a car is not put back on: an escape lane's arrester bed, the rock garden's rocks. */
const NOT_FOR_RESET = /escape|rock_garden/

/** The nearest point of any road's centre line (all roads searched): its road and distance along it. */
export function nearestCentre(x: number, y: number): RoadPlace | null {
  const roads = (ground as { roads?: RoadLike[] } | null)?.roads
  if (!roads) return null
  let best: RoadPlace | null = null
  let bestD = Infinity
  for (const r of roads) {
    if (NOT_FOR_RESET.test(r.name)) continue
    for (let i = 0; i < r.n - 1; i++) {
      const bx = r.x[i + 1] - r.x[i], by = r.y[i + 1] - r.y[i]
      const len = bx * bx + by * by || 1
      const t = Math.max(0, Math.min(1, ((x - r.x[i]) * bx + (y - r.y[i]) * by) / len))
      const d = Math.hypot(x - r.x[i] - t * bx, y - r.y[i] - t * by)
      if (d < bestD) {
        bestD = d
        best = { road: r.name, s: r.s[i] + t * (r.s[i + 1] - r.s[i]), offset: 0 }
      }
    }
  }
  return best
}

/** Made ground off the roads (the yard, the hill-start ramp, gravel areas): the course as much as a road is. */
const MADE_GROUND = new Set(['asphalt', 'asphalt_worn', 'concrete', 'broken_asphalt', 'gravel', 'pavement'])
/** Steeper than this (rise over run, across the car's length) is no place to set a car down: it would slide or tumble. */
export const RESET_STEEPEST = 0.35

/** On the course: within reach of a road, or on made ground. */
export function onCourse(x: number, y: number) {
  if (!ground) return true
  return !!ground.nearestRoad?.(x, y) || MADE_GROUND.has(ground.surface(x, y).name)
}

/** The ground's steepest rise over run within 2 m of (x, y). */
function steepness(x: number, y: number) {
  if (!ground) return 0
  const d = 2
  const gx = (ground.height(x + d, y) - ground.height(x - d, y)) / (2 * d)
  const gy = (ground.height(x, y + d) - ground.height(x, y - d)) / (2 * d)
  return Math.hypot(gx, gy)
}

/** Ground a car can be set down on: dry, with grip, and not too steep. */
function standable(x: number, y: number) {
  return !ground || (!ground.inSea(x, y) && ground.surface(x, y).peak > 0 && steepness(x, y) <= RESET_STEEPEST)
}

/**
 * Where Reset leaves the car when it is on the course (2026-12-17), or null to send it to the nearest road. On a
 * road's surface: the same spot across the road (kept 1 m inside its edges, so the car fits), facing along it the way
 * nearest the car's heading. On made ground (the yard, the ramp): where it is, as it faces. Never on ground too
 * steep to stand on, nor in water.
 */
function resetHere(x: number, y: number, simHeading: number): { x: number; y: number; heading: number } | null {
  if (!ground || !standable(x, y)) return null
  const place = ground.nearestRoad?.(x, y)
  const road = place && ground.road?.(place.road)
  if (place && road) {
    let i = 0
    while (i < road.n - 2 && road.s[i + 1] < place.s) i++
    const half = road.h ? road.h[i] : 3.5
    if (Math.abs(place.offset) <= half + 0.5) {
      const c = roadPlace(x, y, simHeading)
      const ox = x - c.x, oy = y - c.y
      const off = Math.hypot(ox, oy)
      const keep = Math.max(0, half - 1)
      const k = off > keep ? keep / off : 1
      const at = { x: c.x + ox * k, y: c.y + oy * k, heading: c.heading }
      return steepness(at.x, at.y) > RESET_STEEPEST ? null : at
    }
  }
  if (MADE_GROUND.has(ground.surface(x, y).name)) return { x, y, heading: simHeading }
  return null
}

/**
 * The simulation's numbers gone bad (NaN or infinite, as the shore's zero grip once made them): the car is put back
 * where they were last sound, then onto the course, instead of vanishing with the sound failing.
 */
function guardNumbers(s: CarSim) {
  const p = s.frame.position
  if (Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]) && Number.isFinite(s.frame.heading)) {
    live.good.x = p[0]
    live.good.y = p[1]
    live.good.heading = s.frame.heading
    return
  }
  s.reset(live.good.x, live.good.y, live.good.heading)
  const place = resetHere(live.good.x, live.good.y, live.good.heading) ?? roadPlace(live.good.x, live.good.y, live.good.heading, true)
  s.reset(place.x, place.y, place.heading)
  afterReset()
}

/** After the simulation's own sea rescue (back where it was a few seconds ago, which may be the beach): onto a road. */
function recoverFromSea() {
  useTestDrive.getState().recover()
}
const e0Sea = (f: TestDriveFrame) => f.events.some((e) => e.kind === 'sea')

/** Seconds far from every road before the HUD offers Reset, and seconds driven without moving. */
export const OFF_ROAD_SECONDS = 4
export const STUCK_SECONDS = 4

/**
 * Off the course (2026-12-16): far from every road (past the road lookup's reach) for `OFF_ROAD_SECONDS`, or driven
 * (engine running, a gear in, the clutch at or past its bite, accelerator down) without moving for `STUCK_SECONDS`: wedged against a tree,
 * beached, on its sills in a rut. The HUD then offers Reset; the state clears once the car is back on course.
 */
function watchCourse(f: TestDriveFrame, dt: number) {
  const s = useTestDrive.getState()
  const kmh = Math.abs(f.speedKmh)
  const far = ground?.nearestRoad ? !onCourse(f.position[0], f.position[1]) : false
  live.offRoadFor = far ? live.offRoadFor + dt : 0
  const driven = f.engine === 'running' && f.gear !== 'N' && f.pedals.throttle > 0.3 && f.pedals.clutch < 0.7 && f.pedals.brake < 0.1
  if (driven && kmh < 1.5) live.stuckFor += dt
  else if (kmh > 5 || !driven) live.stuckFor = 0
  const next: OffCourse = live.stuckFor >= STUCK_SECONDS ? 'stuck' : live.offRoadFor >= OFF_ROAD_SECONDS ? 'off' : null
  // Stuck stays until the car moves off; off until it is back near a road.
  const keep = s.offCourse === 'stuck' && kmh < 5 ? 'stuck' : null
  const now = keep ?? next
  if (now !== s.offCourse) useTestDrive.setState({ offCourse: now })
  // The handbrake switched on while the driver tries to pull away: say so (once in a while).
  if (s.handbrakeOn && driven && kmh < 2) {
    live.handbrakeLatchHint += dt
    if (live.handbrakeLatchHint > 1.5) {
      live.handbrakeLatchHint = -8
      s.notify('handbrakeOn', 'Handbrake on: tap Handbrake to release it.')
    }
  } else if (live.handbrakeLatchHint > 0) live.handbrakeLatchHint = 0
}

/** One kind of moment in this drive: its first explanation and how often it happened. */
export interface SessionMoment { key: string; kind: string; text: string; count: number; replay: MomentReplay | null }
export interface SessionLog { seconds: number; distance: number; topKmh: number; moments: SessionMoment[] }
function newSession(): SessionLog {
  return { seconds: 0, distance: 0, topKmh: 0, moments: [] }
}
export type OffCourse = 'off' | 'stuck' | null

function logMoment(kind: string, end: string, text: string, replay: MomentReplay | null) {
  const key = `${kind}:${end}`
  const m = session.moments.find((x) => x.key === key)
  if (m) {
    m.count++
    if (replay) m.replay = replay
  } else session.moments.push({ key, kind, text, count: 1, replay })
  useTestDrive.setState((s) => ({ momentCount: s.momentCount + 1, lastMoment: replay ? { text, replay } : s.lastMoment }))
}

/** A moment of this drive again, slowly from its camera, if the recording still holds it. */
export function replaySessionMoment(m: SessionMoment) {
  if (!m.replay || m.replay.at + MOMENT_LEAD < recording.start) return false
  useTestDrive.getState().startReplay(m.replay.at, m.replay.camera as CameraMode, MOMENT_REPLAY_SPEED)
  return true
}

/** Whether a moment's replay is still in the recording (it holds the last 12 s or so). */
export const momentReplayable = (m: SessionMoment) => !!m.replay && m.replay.at + MOMENT_LEAD >= recording.start

/** This drive so far: time, distance, top speed and its moments (for the Readouts panel). */
export const sessionLog = (): Readonly<SessionLog> => session

/**
 * The road at (x, y), if there is one within reach: the nearest point of its centre line, its direction (simulation
 * heading, the way nearest `simHeading`) and its half width, m. For the trackside camera, which stands on the verge.
 */
export function roadAt(x: number, y: number, simHeading: number) {
  const place = ground?.nearestRoad?.(x, y)
  const road = place && ground?.road?.(place.road)
  if (!place || !road) return null
  const p = roadPlace(x, y, simHeading)
  let i = 0
  while (i < road.n - 2 && road.s[i + 1] < place.s) i++
  return { x: p.x, y: p.y, heading: p.heading, half: road.h ? road.h[i] : 3.5 }
}

/** For tests: replaces how the simulation is made (the real one is imported when the view opens). */
export function setSimFactory(factory: (g: VehicleGeometry, ground: Ground, x: number, y: number, heading: number) => Promise<CarSim>) {
  makeSim = factory
}

/**
 * Resolves when the simulation is ready (or failed to load), with the page's `TestDrive`: for tests, where the physics
 * always run on the page (null when they run in the worker).
 */
export async function whenReady() {
  await loading
  if (!sim) await build()
  return pageSim()
}

/**
 * `?testdrive=<spot>[&cam=<yaw>,<pitch>,<distance>][&nocar]` (degrees, metres): opens the view at a spot, for
 * screenshots (`nocar` hides the car, to count the island's own draws). Read once by the rig after the model has
 * loaded; the store is then also on `globalThis.__testDrive` for scripts.
 */
/**
 * For timing runs: the scripted driver along the line through (xs, ys) (build axes, m), keeping to the right-hand lane,
 * at `kmh`, from a rolling start at its beginning; null stops it. Loaded only when asked for (its own chunk).
 */
async function autodrive(xs: number[] | null, ys: number[] = [], kmh = 50) {
  if (sim instanceof CarLink) {
    sim.autodrive(xs, ys, kmh)
    if (xs) afterReset()
    return () => null
  }
  if (!xs) { driver = null; return }
  const { AutoDrive, makePath } = await import('./autodrive.ts')
  if (!sim) return
  const d = new AutoDrive(sim as TestDrive, makePath(xs, ys, -1.5), { speedKmh: kmh })
  d.rollingStart(0, Math.min(kmh, 30), kmh > 40 ? 2 : 1)
  afterReset()
  driver = (dt) => {
    d.td.inputs.handbrake = 0
    d.step(dt)
  }
  return () => ({ s: d.s, length: d.path.length, off: d.offPath })
}

/** The moment's Replay button: slow, from the moment's camera. */
export function replayMoment(m: Message) {
  if (!m.replay) return
  useTestDrive.getState().startReplay(m.replay.at, m.replay.camera as CameraMode, MOMENT_REPLAY_SPEED)
}

/**
 * Opens the test drive where the address says (scripted pictures and timing runs, and links to a place): `aster-a1/test-drive/?place=yard`,
 * or, as it was before the site had pages, `?testdrive=yard`.
 */
export function openFromUrl(search: string) {
  const params = new URLSearchParams(search)
  const spot = params.get('place') ?? params.get('testdrive')
  if (spot === null) return
  // For scripted screenshots and timing runs.
  ;(globalThis as { __testDrive?: unknown }).__testDrive = Object.assign(useTestDrive, { sim: testDrive, physicsMs, poseMs, ground: () => ground, autodrive })
  const state = useTestDrive.getState()
  state.open()
  // Anywhere: at=x,y,heading (build axes, m; compass degrees), as place=at&at=-40,180,30.
  const at = params.get('at')?.split(',').map(Number)
  if (at && at.length >= 3 && at.every(Number.isFinite)) SPOTS.at = { label: 'From the address', x: at[0], y: at[1], z: 10, heading: deg(at[2]) }
  state.jumpTo(spot || 'yard')
  // `&night` or `&day`: for this visit only.
  if (params.has('night') || params.has('day')) useTestDrive.setState({ night: params.has('night') })
  const cam = params.get('cam')?.split(',').map(Number)
  if (cam && cam.length >= 3 && cam.every(Number.isFinite)) {
    state.setCamera({ mode: 'orbit', yaw: deg(cam[0]), pitch: deg(cam[1]), distance: cam[2] })
  }
  // `&camera=suspension` (any camera mode): for pictures from that camera.
  const mode = params.get('camera')
  if (mode && !cam) state.pickCamera(mode as CameraMode)
  return { hideCar: params.has('nocar') }
}

export type { Held, PointerControls, Message }
