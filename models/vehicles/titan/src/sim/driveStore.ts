/**
 * The truck's test drive (TRUCK.md phase 9): its own store, as the car's testDriveStore.ts is the car's, and a copy of its
 * pattern, not of its code (shared at the join, TRUCK.md phase 5 and section 8). It owns:
 *
 * - the ground (the island's terrain, loaded from the world export as the car's is: aster-a1 src/world/terrain.ts);
 * - the truck (truck.ts) and the driver (driveHand.ts), run in whole body steps each frame, scaled and paused as set;
 * - where the truck is drawn (`place`, build axes and compass heading, for the car's World through its one seam);
 * - the camera, the replay (driveRecord.ts), the messages, the settings (kept in the browser) and the readouts (published
 *   ten times a second; the dashboard reads the truck itself each frame).
 *
 * Axes: the world export's build axes, X east, Y north, Z up, metres. The truck measures its heading from +X towards +Y; the
 * world and the places a compass heading (0 north, π/2 east): `compass` turns one into the other. No 3D code.
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { Ground } from '@openteardown/drive/world/ground.ts'
import { loadFailure } from '@openteardown/drive/world/loadFailure.ts'
import type { WorldStatus } from '@openteardown/drive/drive/driveVehicle.ts'
import { PLACES } from '@openteardown/drive/drive/places.ts'
import { nextTimeScale, TIME_SCALES } from '@openteardown/drive/drive/timeScale.ts'
import { Truck } from './truck.ts'
import { BODY_STEP } from './contracts.ts'
import { Assist, ASSIST_NAMES, changeLock, isManual } from './assists.ts'
import { Driver, stepsFor } from './driveHand.ts'
import { Recording } from './driveRecord.ts'
import { GEARBOX } from '../spec.ts'
import { SoundEvents } from './truckSound.ts'
import { TruckMessages } from './truckMessages.ts'
import { TruckLink } from './truckLink.ts'
import type { Port } from '@openteardown/drive/sim/workerPort.ts'
import { StepBudget } from '@openteardown/drive/sim/stepBudget.ts'
import { WorkerRest } from '@openteardown/drive/sim/workerRest.ts'

/** Where the world export is served (apps/explorer/worldAssets.ts), as the car's worldData.ts `WORLD_URL` says. */
export const WORLD_URL = 'worlds/aster-a1/'

export const compass = (simHeading: number) => Math.PI / 2 - simHeading
export const simHeading = (compassHeading: number) => Math.PI / 2 - compassHeading

/** Places to start from: the island's (packages/drive places.ts) where the truck fits; build axes, compass heading. */
export interface Spot { label: string; x: number; y: number; heading: number }
export const SPOTS: Record<string, Spot> = {
  yard: PLACES.yard, straight: PLACES.straight, town: PLACES.town, rocks: PLACES.rocks, forest: PLACES.forest,
  summit: PLACES.summit, beach: PLACES.beach,
}

/** The cameras (TRUCK.md phase 9 step 5): driving ones, then the truck's systems. */
export const DRIVING_CAMERAS = ['chase', 'cab', 'orbit'] as const
export const SYSTEM_CAMERAS = ['axle1', 'axle2', 'axle3', 'axle4', 'under', 'gearbox', 'engine', 'steering', 'brakes'] as const
export type CameraMode = (typeof DRIVING_CAMERAS)[number] | (typeof SYSTEM_CAMERAS)[number]
export const CAMERAS: readonly CameraMode[] = [...DRIVING_CAMERAS, ...SYSTEM_CAMERAS]
export const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase', cab: "Driver's seat", orbit: 'Orbit', axle1: 'Axle 1 from the side', axle2: 'Axle 2 from the side',
  axle3: 'Axle 3 from the side', axle4: 'Axle 4 from the side', under: 'Under the truck', gearbox: 'Gearbox cut open',
  engine: 'Engine', steering: 'Steering', brakes: 'Brakes',
}
export const isSystemCamera = (m: CameraMode) => (SYSTEM_CAMERAS as readonly string[]).includes(m)

export interface CameraState {
  mode: CameraMode
  /** Looking round: yaw (rad, positive to the left) and pitch (rad, up) from the camera's own direction; distance scale. */
  yaw: number
  pitch: number
  zoom: number
}

export type { WorldStatus }

/** The settings' pages (packages/drive ui/SettingsFrame.tsx). */
export type MenuTab = 'driving' | 'camera' | 'world' | 'display' | 'controls'

export interface SimStatus {
  state: 'idle' | 'loading' | 'ready' | 'error'
  /** In plain words, for the visitor. */
  message: string
  /** With 'error': the error itself, as the browser gave it. */
  cause?: string
}

export interface Message { id: number; text: string; until: number }

/** Ten times a second, for the readouts drawer. */
export interface Readout {
  kmh: number
  rpm: number
  gear: number
  /** The match meter: speed across the teeth of the gear the lever heads for, rpm, and the window it goes in within. */
  match: number
  window: number
  /** Torque through each propshaft (driveline.ts Prop), each lock (Lock) and the front drive, N·m; locks in (bits). */
  props: number[]
  locks: number[]
  lockLamps: number
  frontIn: boolean
  frontShifting: boolean
  /** Wind-up: each propshaft's twist, rad. */
  twist: number[]
  /** Eight wheel loads, kN; drum temperatures, °C; service chamber pressures, bar. */
  loads: number[]
  drums: number[]
  chambers: number[]
  /** Tanks: front and rear service, parking, auxiliary, bar. */
  tanks: number[]
  boost: number
  clutchC: number
  fuel: number
  phase: string
  /** The truck's physics this frame (its body steps), ms, smoothed; set by the live drive only. */
  physicsMs?: number
}

export interface Replay { start: number; end: number; t: number }

export interface DriveState {
  // ViewState (core views.ts)
  active: boolean
  look: string
  xray: boolean
  /** Opens the drive. While it is open (Retry): starts again what failed, and leaves the rest as it is. */
  open: () => void
  close: () => void

  world: WorldStatus
  sim: SimStatus
  /** Where the truck is drawn: its origin (on the ground between axles 1 and 4) in build axes, compass heading. */
  place: { x: number; y: number; z: number; heading: number }
  camera: CameraState
  spot: string
  paused: boolean
  timeScale: number
  replay: Replay | null
  messages: Message[]
  readout: Readout | null
  /** The settings (kept). */
  assist: number
  ballast: number
  /** Night on the island. */
  night: boolean
  /** The guards fitted (as standard). */
  guards: boolean
  startCold: boolean
  antiStall: boolean
  /** Ultra Realistic's figures for each shift on the screen (ui/ShiftDiagnostics.tsx); off, nothing but the dashboard. */
  diagnostics: boolean
  /** The driver has chosen a mode at least once (kept); the card that asks is up (ui/ModeCard.tsx). */
  modeChosen: boolean
  askMode: boolean
  /** The wheel on the screen turns as far as the truck's own (5.5 times, lock to lock), not the 900° of a car's. */
  realTurns: boolean
  /** The truck's sound on or off, and its volume 0 to 1. */
  sound: boolean
  volume: number
  /** The settings' page that is open (the drive pauses behind it), or null. */
  menu: MenuTab | null

  setWorld: (w: Partial<WorldStatus>) => void
  setCamera: (c: Partial<CameraState>) => void
  cycleCamera: (dir: 1 | -1) => void
  /** The next of one list of cameras (driving, or the parts), from its first when the camera is not one of them. */
  nextCamera: (list: readonly CameraMode[]) => void
  pickCamera: (mode: CameraMode) => void
  setAssist: (level: number) => void
  setBallast: (b: number) => void
  setGuards: (on: boolean) => void
  setNight: (on: boolean) => void
  setStartCold: (on: boolean) => void
  setAntiStall: (on: boolean) => void
  setDiagnostics: (on: boolean) => void
  /** The mode card's choice: the level, and the card away. */
  chooseMode: (level: number) => void
  setRealTurns: (on: boolean) => void
  setSound: (on: boolean) => void
  setVolume: (v: number) => void
  goTo: (spot: string) => void
  recover: () => void
  togglePause: () => void
  cycleTimeScale: () => void
  startReplay: () => void
  scrubReplay: (t: number) => void
  stopReplay: () => void
  setMenu: (page: MenuTab | null) => void
  /** A message for `seconds` (4.5 by default). */
  say: (text: string, seconds?: number) => void
}

/** The time scales the slow-motion key steps through (packages/drive timeScale.ts). */
export const SCALES = TIME_SCALES
/** Messages stay this long, s (real time). */
const MESSAGE_SECONDS = 4.5
/** The match meter's windows, rpm (spec GEARBOX.dog): under `clean` a collar slides in; up to `grind` it grinds; above it is refused. */
export const MATCH_WINDOW = GEARBOX.dog.clean
export const MATCH_GRIND = GEARBOX.dog.grind

// ---- The drive itself (outside the store: changed in place each frame) -------------------------------------------------

let ground: Ground | null = null
let truck: Truck | null = null
let driver = new Driver()
let recording: Recording | null = null
let loading: Promise<void> | null = null
const carry = { t: 0 }
let publishAt = 0
let messageId = 1
const messages = new TruckMessages()
/**
 * The truck's physics worker (TRUCK.md phase 5, the join; truckLink.ts), when it runs there: `truck` is then the page's
 * copy, which the worker's frames are copied into. Null: the truck runs on the page (no workers here, `?truckWorker=0`,
 * or the worker failed).
 */
let link: TruckLink | null = null
/** The page's truck stops waiting for the worker after this long without an answer, ms (*provisional*, as the car's). */
const WORKER_QUIET_MS = 3000
/**
 * A worker that went quiet (a phone may put one aside) is tried once more: after this long on the page, ms (*provisional*), a new
 * one is started (`retryAt`), and takes the truck over as it drives (`relief`, until the next live frame). One that failed is not.
 */
const RETRY_MS = 10_000
let retryAt = Infinity
let retried = false
let relief: TruckLink | null = null
/** Stops the worker a minute after the drive closes (`stopWorker`). */
const rest = new WorkerRest(() => stopWorker())
/** The live state while a replay plays, and the frame a replay is at. */
let liveState: Float64Array | null = null
let replayFrame = 0
/** The mechanisms' sounds since the last frame, from every body step, live or replayed (truckSound.ts). */
const sounds = new SoundEvents()
const takeSound = (t: Truck) => sounds.take(t)
/** The sound events for the sound engine to play and clear (scene/truckSound.ts). */
export const currentSounds = () => sounds
const placeOut = [0, 0, 0]
const near = [0, 0]

export const currentTruck = () => truck
export const currentDriver = () => driver
export const currentGround = () => ground
/** Where the truck's physics run: 'worker' or 'page'. */
export const physicsWhere = () => (link ? 'worker' : 'page')

type GroundLoader = () => Promise<Ground>
let loadGround: GroundLoader = async () => {
  const { loadTerrain } = await import('@openteardown/drive/world/terrain.ts')
  return loadTerrain(WORLD_URL)
}
/** Tests give their own ground (the terrain read from disk, or a flat one). */
export function setGroundLoader(loader: GroundLoader) {
  loadGround = loader
}

export const useDrive = create<DriveState>()(
  persist(
    (set, get) => ({
      active: false,
      look: 'chase',
      xray: false,
      open: () => {
        rest.cancel()
        if (!get().active) set((s) => ({ active: true, paused: false, replay: null, menu: null, askMode: !s.modeChosen }))
        void start()
      },
      close: () => {
        set({ active: false, replay: null })
        liveState = null
        relief?.close()
        relief = null
        if (link) rest.wait()
      },

      world: { state: 'idle', message: '', stats: null },
      sim: { state: 'idle', message: '' },
      place: { x: SPOTS.yard.x, y: SPOTS.yard.y, z: 10, heading: SPOTS.yard.heading },
      camera: { mode: 'chase', yaw: 0, pitch: 0, zoom: 1 },
      spot: 'yard',
      paused: false,
      timeScale: 1,
      replay: null,
      messages: [],
      readout: null,
      assist: Assist.helped,
      ballast: 0,
      guards: true,
      night: false,
      startCold: false,
      antiStall: false,
      diagnostics: false,
      modeChosen: false,
      askMode: false,
      realTurns: false,
      sound: true,
      volume: 0.7,
      menu: null,

      setWorld: (w) => set((s) => ({ world: { ...s.world, ...w } })),
      setCamera: (c) => set((s) => ({ camera: { ...s.camera, ...c } })),
      cycleCamera: (dir) => {
        const i = CAMERAS.indexOf(get().camera.mode)
        const mode = CAMERAS[(i + dir + CAMERAS.length) % CAMERAS.length]
        set({ camera: { mode, yaw: 0, pitch: 0, zoom: 1 } })
      },
      nextCamera: (list) => get().pickCamera(list[(list.indexOf(get().camera.mode) + 1) % list.length]),
      pickCamera: (mode) => set({ camera: { mode, yaw: 0, pitch: 0, zoom: 1 } }),
      setAssist: (level) => {
        const locked = modeLock(level)
        if (locked) return get().say(locked)
        if (truck && level !== get().assist) {
          // The switches as the gearbox stands: Automatic works its own, and the driver's would be a preselection never made.
          driver.sw.range = truck.gearbox.range.actual
          driver.sw.split = truck.gearbox.split.actual
        }
        driver.setAssist(level)
        set({ assist: level })
        get().say(`${ASSIST_NAMES[level]}: ${ASSIST_HINTS[level]}`)
      },
      setDiagnostics: (on) => set({ diagnostics: on }),
      chooseMode: (level) => {
        get().setAssist(level)
        if (get().assist !== level) return
        if (welcome) welcome = welcomeFor(get())
        set({ askMode: false, modeChosen: true })
      },
      setBallast: (b) => {
        set({ ballast: b })
        remake()
      },
      setNight: (on) => set({ night: on }),
      setGuards: (on) => {
        set({ guards: on })
        remake()
      },
      setStartCold: (on) => {
        set({ startCold: on })
        remake()
      },
      setAntiStall: (on) => {
        driver.sw.antiStall = on ? 1 : 0
        set({ antiStall: on })
      },
      setRealTurns: (on) => set({ realTurns: on }),
      setSound: (on) => set({ sound: on }),
      setVolume: (v) => set({ volume: Math.max(0, Math.min(1, v)) }),
      goTo: (spot) => {
        set({ spot, replay: null })
        liveState = null
        putAt(SPOTS[spot] ?? SPOTS.yard)
      },
      recover: () => {
        if (!truck || !ground) return
        set({ replay: null })
        liveState = null
        const ch = truck.chassis
        const p = ch.toWorld(0, 0, 0, placeOut)
        putAt({ label: '', x: p[0], y: p[1], heading: compass(ch.heading) })
      },
      togglePause: () => set((s) => ({ paused: !s.paused })),
      cycleTimeScale: () => set((s) => ({ timeScale: nextTimeScale(s.timeScale) })),
      startReplay: () => {
        if (!truck || !recording || !ground) return
        // Every frame the worker has answered read in first: the replay takes the page's truck from where it stands.
        link?.flush()
        const span = recording.span(truck.time)
        if (!span || span.end - span.start < 1) return get().say('Nothing to replay yet.')
        liveState = truck.snapshot()
        const t = Math.max(span.start, span.end - 12)
        replayFrame = recording.seek(truck, ground, t)
        sounds.reset(truck)
        set({ replay: { start: span.start, end: span.end, t: truck.time }, paused: false })
      },
      scrubReplay: (t) => {
        const r = get().replay
        if (!r || !truck || !recording || !ground) return
        replayFrame = recording.seek(truck, ground, Math.max(r.start, Math.min(r.end, t)))
        sounds.reset(truck)
        set({ replay: { ...r, t: truck.time } })
      },
      stopReplay: () => {
        if (truck && liveState) truck.restore(liveState)
        liveState = null
        if (truck) sounds.reset(truck)
        set({ replay: null })
      },
      setMenu: (menu) => set({ menu }),
      say: (text, seconds = MESSAGE_SECONDS) => {
        const now = performance.now() / 1000
        set((s) => ({
          messages: [...s.messages.filter((m) => m.text !== text && m.until > now).slice(-2), { id: messageId++, text, until: now + seconds }],
        }))
      },
    }),
    {
      name: 'openteardown-titan-drive',
      partialize: (s) => ({ assist: s.assist, ballast: s.ballast, guards: s.guards, startCold: s.startCold, antiStall: s.antiStall, diagnostics: s.diagnostics, modeChosen: s.modeChosen, realTurns: s.realTurns, sound: s.sound, volume: s.volume }),
    },
  ),
)

/** What each level means, said when it is chosen. */
export const ASSIST_HINTS = [
  'the full 18 speeds, the revs matched for you: one press of the clutch a shift; you preselect the range and the splitter.',
  'the clutch and the revs are worked for you; you move the lever (or + / −).',
  'the gearbox shifts itself; the lever is the selector (D, N, R, L).',
  'the same gearbox with nothing done for you: double clutch or float, match the revs yourself, or it grinds.',
]

/** Why the mode cannot be changed to `level` now, or '' (assists.ts `changeLock`; nor in a replay). */
export function modeLock(level: number): string {
  const s = useDrive.getState()
  if (!truck || level === s.assist) return ''
  if (s.replay && (isManual(level) || isManual(s.assist))) return 'Drive on from the replay before changing mode.'
  return changeLock(truck, s.assist, level)
}

/** How to pull away at each level, for the welcome. */
const ASSIST_STARTS = [
  'clutch down (Shift), + (E) for first, and clutch up with a little accelerator',
  '+ (E) for a gear, and accelerate',
  '+ (E) for D, and accelerate',
  'clutch down (Shift), the lever to 1, and clutch up with a little accelerator',
]

const td = () => useDrive.getState()

/**
 * Loads the ground (once) and builds the truck at the chosen place. Called again, it starts only what failed: a ground that is
 * there or on its way, and a truck that runs, are left alone.
 */
async function start() {
  if (truck) return
  if (!loading) {
    useDrive.setState({ sim: { state: 'loading', message: 'Loading the ground…' } })
    loading = loadGround().then(
      (g) => {
        ground = g
      },
      (e: unknown) => {
        loading = null
        simFailed(loadFailure(e), e)
      },
    )
  }
  await loading
  // Closed meanwhile: a closed drive needs no worker.
  if (!ground || truck || !td().active) return
  // Once, however many times the drive is opened meanwhile: two workers started at once left the page reading the other's truck.
  await (building ??= openWorker().then(rebuild).then(() => {
    // Closed while the worker was starting.
    if (link && !td().active) rest.wait()
  }, (e: unknown) => simFailed('The physics could not be started.', e)).finally(() => { building = null }))
}
/** The worker starting and the first truck being built. */
let building: Promise<void> | null = null

/** The drive did not start: plain words for the visitor, the error in the console and in `cause`. `open()` tries again. */
function simFailed(message: string, e: unknown) {
  console.error(message, e)
  useDrive.setState({ sim: { state: 'error', message, cause: String(e) } })
}

/** Whether to run the truck in a worker: where there are workers, unless the address says `truckWorker=0`. */
let useWorker = () => typeof Worker !== 'undefined' && !/[?&]truckWorker=0\b/.test(globalThis.location?.search ?? '')

/** Tests choose (a Node worker thread in a test is truckWorker.test.ts's, not the store's). */
export function setWorkerChoice(choose: () => boolean) {
  useWorker = choose
}

/** Starts the truck's physics worker, if it may; on any failure the truck runs on the page. */
async function openWorker() {
  if (link || !useWorker()) return
  useDrive.setState({ sim: { state: 'loading', message: 'Starting the physics…' } })
  link = await startWorker()
}

async function startWorker() {
  const s = td()
  try {
    const w = new Worker(new URL('./truckWorker.ts', import.meta.url), { type: 'module' })
    const l = await TruckLink.open(w as unknown as Port, { ballast: s.ballast, guards: s.guards, startCold: s.startCold }, new URL(WORLD_URL, globalThis.document?.baseURI).href)
    l.sink = { sounds, before: (t) => recording?.before(t), after: linkAfter }
    l.onError = (m) => console.warn(`The truck's physics worker failed (${m}): the truck runs on the page.`)
    return l
  } catch (e) {
    console.warn(`The truck's physics worker did not start (${(e as Error).message}): the truck runs on the page.`)
    return null
  }
}

/** Each frame the worker answered, as the page reads it: recorded for the replay, and what the steps said is said. */
function linkAfter(t: Truck, from: number, steps: number, said: string[] | null, record: boolean) {
  if (record) recording?.add(from, steps, t.controls)
  if (said) for (const text of said) td().say(text)
}

/** Back to the page: the worker failed or went quiet. The truck goes on from the last frame read. */
function leaveWorker() {
  if (!link) return
  if (!link.failed) {
    console.warn('The truck\'s physics worker stopped answering: the truck runs on the page.')
    if (!retried) retryAt = performance.now() + RETRY_MS
  }
  link.close()
  truck = link.truck
  link = null
  messages.reset(truck)
  sounds.reset(truck)
}

/** On the page after a worker that went quiet: starts the one that is to take over, and hands the truck to it once it has started. */
function callRelief() {
  if (relief) {
    const s = td(), l = relief, state = truck!.snapshot()
    relief = null
    // Another ballast chosen while it started.
    if (l.options.ballast !== s.ballast || l.options.guards !== s.guards) l.build({ ballast: s.ballast, guards: s.guards, startCold: s.startCold })
    l.goOn(state)
    link = l
    truck = l.truck
    sounds.reset(truck)
  } else if (performance.now() > retryAt) {
    retryAt = Infinity
    retried = true
    void startWorker().then((l) => {
      // Closed, or the drive begun anew meanwhile.
      if (l && truck && !link && td().active) relief = l
      else l?.close()
    })
  }
}

/**
 * The drive has been closed for a minute: the worker stops, and the page's truck, which was its copy, goes with it. The next
 * opening starts both as the first did, at the place last chosen.
 */
function stopWorker() {
  if (!link || td().active) return
  link.close()
  link = null
  truck = null
  recording = null
  welcome = welcomeShown = null
  useDrive.setState({ messages: [], readout: null, sim: { state: 'idle', message: '' } })
}

/** The first words to the driver, said once the island is drawn (so a slow load does not hide them). */
let welcome: string | null = null
/** The welcome said, taken down once the spring brakes are off (it would tell a moving driver they are parked). */
let welcomeShown: string | null = null

/** A setting the truck is built with was changed: a new truck, unless the first is still to be built (it reads the setting then). */
function remake() {
  if (truck) rebuild()
}

/** A new truck (a new drive: tanks and drums as the settings say) at the place chosen. */
function rebuild() {
  if (!ground) return
  const s = td()
  if (link) {
    link.build({ ballast: s.ballast, guards: s.guards, startCold: s.startCold })
    truck = link.truck
  } else truck = new Truck({ ballast: s.ballast, guards: s.guards, startCold: s.startCold })
  recording = new Recording(truck.buffer.length)
  driver = new Driver(s.assist)
  driver.sw.antiStall = s.antiStall ? 1 : 0
  liveState = null
  useDrive.setState({ replay: null })
  putAt(SPOTS[s.spot] ?? SPOTS.yard)
  useDrive.setState({ sim: { state: 'ready', message: '' } })
  welcome = welcomeFor(s)
}

const welcomeFor = (s: DriveState) => s.startCold
    ? 'Cold start: the tanks are empty. Let the engine run until the low air lamp goes out, then release the spring brakes (Space, or the P button).'
    : `Parked in neutral: release the spring brakes (Space, or the P button), then ${ASSIST_STARTS[s.assist]}. How to drive is in Settings.`

/** Puts the truck at rest at (or near) a place: in neutral, the engine running, parked. */
function putAt(spot: Spot) {
  if (!truck || !ground) return
  const h = simHeading(spot.heading)
  const fits = truck.placeNear(ground, spot.x, spot.y, h, near)
  const x = fits ? near[0] : spot.x, y = fits ? near[1] : spot.y
  const o = { gear: 0, running: true, parked: true, assist: td().assist }
  if (link) link.reset(ground, x, y, h, o)
  else truck.reset(ground, x, y, h, o)
  driver.letGo()
  driver.takeFrom(truck)
  recording?.clear()
  sounds.reset(truck)
  carry.t = 0
  messages.reset(truck)
  writePlace()
}

/**
 * Carries the truck to (x, y) facing `heading` (the sim's, from +X towards +Y), at rest, for the phone report's lap
 * (ui/truckLap.ts): set on the ground with the physics paused, so the drawing and the streaming are what is measured.
 */
export function carryTo(x: number, y: number, heading: number) {
  if (!truck || !ground) return
  const o = { gear: 0, running: true, parked: true, assist: td().assist }
  if (link) link.reset(ground, x, y, heading, o)
  else truck.reset(ground, x, y, heading, o)
  writePlace()
}

function writePlace() {
  if (!truck) return
  const ch = truck.chassis
  const p = ch.toWorld(0, 0, 0, placeOut)
  const place = td().place
  place.x = p[0]
  place.y = p[1]
  place.z = p[2]
  place.heading = compass(ch.heading)
}

/** The most body steps one frame runs (0.1 s): a long frame is not caught up all at once. */
const MOST_STEPS = 100
/** And on the page itself no more than the picture can bear, live or in a replay: the truck slows down instead (stepBudget.ts). */
const budget = new StepBudget()
/** For tests: a clock of their own for the page's physics; null runs every step, as without a page. */
export function setPhysicsClock(clock: (() => number) | null) {
  budget.clock = clock
}

/**
 * One frame: the driver's hands and feet go in, the truck runs `dt` seconds of real time (scaled and paused as set), the
 * place is copied out for the world, the readouts are published now and then. A replay runs its recorded frames instead.
 * Returns whether the truck moved.
 */
export function tick(dt: number): boolean {
  const t = truck, g = ground
  if (!t || !g) return false
  const s = td()
  if (s.menu) return false
  const now = performance.now() / 1000
  if (welcome && s.world.state === 'ready') {
    s.say(welcome, 14)
    welcomeShown = welcome
    welcome = null
  }
  if (welcomeShown && t.controls.parkBrake === 0) {
    const text = welcomeShown
    welcomeShown = null
    useDrive.setState({ messages: s.messages.filter((m) => m.text !== text) })
  }
  if (s.messages.length && s.messages[0].until < now) useDrive.setState({ messages: s.messages.filter((m) => m.until >= now) })
  if (s.paused) return false
  // A frame's time from 0 to 0.1 s: the island's frame pacer can hand one frame that goes back (or not a number) as it takes the loop over.
  const simDt = (dt > 0 ? Math.min(0.1, dt) : 0) * s.timeScale
  if (s.replay && recording) {
    const r = s.replay
    let goal = Math.min(r.end, r.t + simDt)
    const from = t.time
    const most = budget.allow(simDt / BODY_STEP, dt) * BODY_STEP
    while (replayFrame < recording.frameCount && recording.frameTime(replayFrame) < goal - 1e-9) {
      replayFrame = recording.play(t, g, replayFrame, takeSound)
      // As far as it got in this frame.
      if (t.time - from > most - 1e-9 && replayFrame < recording.frameCount) goal = Math.min(goal, recording.frameTime(replayFrame))
    }
    budget.ran((t.time - from) / BODY_STEP)
    writePlace()
    if (goal >= r.end - 1e-6 || replayFrame >= recording.frameCount) {
      // At the end: the live drive again, where it stood.
      td().stopReplay()
    } else useDrive.setState({ replay: { ...r, t: goal } })
    publish(t, now)
    return true
  }
  if (link && (link.failed || link.quietMs > WORKER_QUIET_MS)) leaveWorker()
  else if (!link) callRelief()
  const wanted = Math.min(MOST_STEPS, stepsFor(simDt, carry))
  const n = link ? wanted : budget.allow(wanted, dt)
  driver.write(n * BODY_STEP, truck!, link ? link.controls : t.controls)
  if (driver.note) {
    s.say(driver.note)
    driver.note = ''
  }
  if (link) {
    // The worker runs the steps; the frames it answered are read in (recorded, said, heard: `linkAfter`).
    link.update(n)
    physicsMs += (link.physicsMs - physicsMs) * 0.1
    writePlace()
    publish(link.truck, now)
    return n > 0
  }
  recording?.before(t)
  const from = t.time
  const say = s.say
  const p0 = performance.now()
  for (let k = 0; k < n; k++) {
    t.step(g)
    sounds.take(t)
    messages.after(t, say)
  }
  physicsMs += (performance.now() - p0 - physicsMs) * 0.1
  budget.ran(n)
  recording?.add(from, n, t.controls)
  writePlace()
  publish(t, now)
  return n > 0
}

/** The physics' time a frame, ms, smoothed over about ten frames (the performance figures, ui/TruckPerformance.tsx). */
let physicsMs = 0

function publish(t: Truck, now: number) {
  if (now < publishAt) return
  publishAt = now + 0.1
  useDrive.setState({ readout: { ...readout(t), physicsMs } })
}

const PHASES = ['', 'out of gear', 'matching the revs', 'into gear', 'letting the clutch in', 'splitting', 'at a standstill']

/** The readouts drawer's figures now (allocates: ten times a second). */
export function readout(t: Truck): Readout {
  const line = t.driveline, ch = t.chassis, b = t.brakes, air = t.air
  const r = (v: number, k = 1) => Math.round(v * k) / k
  return {
    kmh: r(t.speedKmh, 10),
    rpm: Math.round(t.rpm),
    gear: t.gearbox.gear,
    match: Math.round(t.gearbox.match),
    window: MATCH_WINDOW,
    props: [0, 1, 2, 3, 4].map((p) => Math.round(line.propTorque(p))),
    locks: [0, 1, 2, 3, 4, 5, 6].map((k) => Math.round(line.lockTorque(k))),
    lockLamps: line.lockLamps,
    frontIn: line.frontIn,
    frontShifting: line.frontShifting,
    twist: [0, 1, 2, 3, 4].map((p) => r(line.propTwist(p), 1000)),
    loads: Array.from(ch.load, (v) => r(v / 1000, 10)),
    drums: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => Math.round(b.drumTemp(i))),
    chambers: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => r(b.chamber(i), 10)),
    tanks: [air.frontService, air.rearService, air.parking, air.auxiliary].map((v) => r(v, 10)),
    boost: r(t.engine.turbo.boost, 100),
    clutchC: Math.round(t.clutch.temperature),
    fuel: r(t.engine.fuelUsed, 100),
    phase: PHASES[t.assists.phase] ?? '',
  }
}

/** For tests: forgets the drive (the next `open` loads and builds again). */
export function resetDriveForTests() {
  link?.close()
  relief?.close()
  link = relief = null
  retryAt = Infinity
  retried = false
  budget.clock = null
  rest.cancel()
  building = null
  truck = null
  ground = null
  loading = null
  recording = null
  driver = new Driver()
  liveState = null
  carry.t = 0
  useDrive.setState({ active: false, askMode: false, replay: null, paused: false, menu: null, timeScale: 1, messages: [], readout: null, sim: { state: 'idle', message: '' } })
}

/** Waits until the drive is ready (tests). */
export async function whenReady() {
  await start()
}

/**
 * `titan/test-drive/?place=<place>[&assist=0|1|2|3][&camera=<mode>][&ballast=0|1|2][&night=1][&diagnostics=1]`: opens the test drive at a place
 * (scripted pictures and drives, and links to a place, as the car's), and puts the store where a script can reach it (`__truckDrive`).
 * Before the site had pages this was `?model=titan&drive=<place>`, which goes on working.
 */
export function openFromUrl(search: string) {
  const p = new URLSearchParams(search)
  const spot = p.get('place') ?? p.get('drive')
  if (spot === null) return
  ;(globalThis as { __truckDrive?: unknown }).__truckDrive = { useDrive, truck: currentTruck, driver: currentDriver, ground: currentGround, writePlace, physicsWhere }
  const s = td()
  const assist = Number(p.get('assist'))
  if (p.has('assist') && ASSIST_NAMES[assist]) useDrive.setState({ assist })
  if (p.has('diagnostics')) useDrive.setState({ diagnostics: p.get('diagnostics') !== '0' })
  const ballast = Number(p.get('ballast'))
  if (p.has('ballast') && ballast >= 0 && ballast <= 2) useDrive.setState({ ballast })
  if (p.has('night')) useDrive.setState({ night: p.get('night') !== '0' })
  if (SPOTS[spot]) useDrive.setState({ spot })
  const mode = p.get('camera') as CameraMode | null
  if (mode && CAMERAS.includes(mode)) s.setCamera({ mode, yaw: 0, pitch: 0, zoom: 1 })
  s.open()
  // A script's drive (or a link to a place) is not asked.
  useDrive.setState({ askMode: false })
}
