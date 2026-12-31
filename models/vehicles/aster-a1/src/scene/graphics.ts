import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { graphicsChip } from '@openteardown/core/chip'
import type { GrassSpec } from './worldGrass.ts'
import type { EffectsSpec } from './worldEffects.ts'

/**
 * How much the test drive draws (docs/PERFORMANCE.md). Three levels, picked by `auto` unless the player chooses one
 * in Settings (Sound and display):
 *
 * - **Full** (a graphics card): everything as built: the canvas up to 2 device pixels per CSS pixel, a 2048 shadow map,
 *   every tree out to its export distance.
 * - **Medium** (a laptop's built-in graphics chip): the same textures, land and lights. Such a chip is held up by the number
 *   of small triangles and by soft leaf edges, so the full trees end at 16 m instead of 32, leaves have plain cut edges,
 *   there is a little over half the grass, and the shadows are 1536 texels over 48 m.
 * - **Light** (phones and tablets): what mobile racing games give up first. The canvas sharpness follows the frame
 *   time between 1 and 1.5 device pixels per CSS pixel (dynamic resolution), the sun's shadow map is 1024 over 42 m
 *   (60 on Full), drawn from the rocks' and walls' far versions, trees and
 *   rocks past 150 m thin out to a third by the far end (the fog and the distance hide which ones), and the far end
 *   come in a little. The full trees are drawn to 11 m instead of 32, their middle version to 33. Small things by the
 *   roads end at 300 m; roads and buildings past 30 m are thinned copies; the car's outside copy is thinned to 8 mm
 *   (carProxy.ts). About 12,000 blades of grass to 18 m, where Full has 100,000 to 45 m (worldGrass.ts).
 *
 * All levels share what costs nothing to look at: every shader, texture and mesh is made ready while the island
 * loads (no stall the first time something comes into view), trees cross-fade from near to far version, and
 * distant leaves keep their density (worldScatter.ts).
 */

export type GraphicsLevel = 'full' | 'medium' | 'light'
/** From most to least. */
export const LEVELS: readonly GraphicsLevel[] = ['full', 'medium', 'light']
export type GraphicsChoice = GraphicsLevel | 'auto'

export interface Graphics {
  level: GraphicsLevel
  /** Device pixels per CSS pixel: the most, the least (dynamic resolution moves between them) and the step. */
  maxDpr: number
  minDpr: number
  /** The sun's shadow map, texels a side. */
  shadowMap: number
  /** How wide a square round the car has live shadows, m, at most; the island's baked ones take over outside it. */
  shadowSize: number
  /** Scatter: the near and middle versions' reach times `near` and `mid`, the far end times `far` (small plants' `plants`). */
  near: number
  mid: number
  far: number
  plants: number
  /** Past this distance (m) trees and rocks thin out, to `thinTo` of them at the far end (1 keeps them all). */
  thinFrom: number
  thinTo: number
  /** How far small things on and by the roads are drawn (barriers, studs, markings, loose stones), m. */
  details: number
  /** Roads, buildings and signs further than this are drawn from thinned copies (world/wb/bake_far.py), m. */
  thinObjects: number
  /** The blades of grass round the camera (worldGrass.ts). */
  grass: GrassSpec
  /** Dust, stones, splashes and tracks (worldEffects.ts): Light throws a quarter of the particles, keeps tracks 20 s, no soft edges. */
  effects: EffectsSpec
  /** The grid the car's outside copy is thinned to, m (carProxy.ts); 0 leaves it whole. */
  car: number
  /** Half-size textures, the plainer ground, sea, stones and sights, and the land's sky on the car. Chosen as the island opens. */
  half: boolean
}

/**
 * Whether leaves' edges are softened by the canvas's multisampling: fine on a graphics card, a quarter of the frame on a
 * laptop's built-in chip. Phones keep them (theirs draw in tiles, where it is said to cost little; not measured). Chosen as
 * the island opens.
 */
export const softLeaves = (level: GraphicsLevel, touch: boolean) => touch || level === 'full'

const touchScreen = () => typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches
export const currentLeaves = () => softLeaves(currentGraphics().level, touchScreen())

export const GRAPHICS: Record<GraphicsLevel, Graphics> = {
  full: {
    car: 0, level: 'full', maxDpr: 2, minDpr: 0.75, shadowMap: 2048, shadowSize: 60, near: 1, mid: 1, far: 1, plants: 1, thinFrom: Infinity, thinTo: 1, details: 1000, thinObjects: Infinity,
    grass: { squares: [[9500, 18], [7000, 42], [4500, 95]], flowers: [[1500, 22], [1300, 60]], trail: 18, blades: 5 },
    effects: { share: 1, particles: 2048, tracks: 8192, keep: 60, soft: true },
    half: false,
  },
  medium: {
    car: 0, level: 'medium', maxDpr: 1.5, minDpr: 0.75, shadowMap: 1536, shadowSize: 48, near: 0.5, mid: 0.65, far: 0.9, plants: 0.9, thinFrom: 200, thinTo: 0.5, details: 500, thinObjects: 60,
    grass: { squares: [[5600, 17], [4200, 40], [2400, 80]], flowers: [[1000, 22], [700, 50]], trail: 14, blades: 5 },
    effects: { share: 0.6, particles: 1536, tracks: 6144, keep: 60, soft: true },
    half: false,
  },
  light: {
    level: 'light', maxDpr: 1.5, minDpr: 0.75, shadowMap: 1024, shadowSize: 42, near: 0.35, mid: 0.5, far: 0.8, plants: 0.8, thinFrom: 150, thinTo: 0.35, details: 300, thinObjects: 30,
    grass: { squares: [[1700, 14], [1300, 38]], flowers: [[500, 20]], trail: 9, blades: 4 },
    effects: { share: 0.25, particles: 512, tracks: 2048, keep: 20, soft: false },
    car: 0.008, half: true,
  },
}

/** As fast as this (core's chip.ts: 1 is a good built-in chip), a chip has time to spare for more pixels than the screen has. */
const SPARE = 2.5
/** How many more, each way, and the most in all: about a 4K screen's. */
const FINER = 1.5
const MOST_PIXELS = 3840 * 2160

/**
 * The pixel ratios the picture may take at a level: up to the screen's own, or, at Full on a fast chip, up to half as many again each
 * way. The canvas's own smoothing works on the edges of triangles only; grass, leaves, railings, small lettering and glints still show
 * steps on a screen of one pixel to a CSS pixel, and only a finer picture, shrunk to the screen, takes those away. DynamicResolution
 * gives the extra back first where a frame comes late. `area`: the canvas's, CSS pixels.
 */
export function sharpness(g: Pick<Graphics, 'level' | 'minDpr' | 'maxDpr'>, screen: number, speed: number | null, area: number) {
  const own = Math.min(g.maxDpr, screen)
  const finer = g.level === 'full' && speed !== null && speed >= SPARE
    ? Math.min(g.maxDpr, screen * FINER, Math.sqrt(MOST_PIXELS / Math.max(1, area))) : own
  return { min: Math.min(g.minDpr, screen), max: Math.max(own, finer) }
}

/**
 * What draws the picture, from the browser's name for it: a graphics card, a chip built into the processor, or no chip at
 * all (the processor does the drawing). A phone's chip counts as built in. Safari says "Apple GPU" for every Mac and iPad, and some
 * browsers nothing: `unknown`.
 */
export type Chip = 'card' | 'built-in' | 'none' | 'unknown'

export function chipOf(name: string): Chip {
  if (/swiftshader|llvmpipe|softpipe|basic render|software/i.test(name)) return 'none'
  if (/nvidia|geforce|quadro|radeon(\(tm\))? (rx|pro|r9|w\d)|arc(\(tm\))? [ab]\d{3}|apple m\d/i.test(name)) return 'card'
  if (/intel|uhd|iris|vega|radeon(\(tm\))? (graphics|\d{3}m)|adreno|mali|powervr|xclipse/i.test(name)) return 'built-in'
  return 'unknown'
}

/** The name the browser gives the chip, known before anything is drawn (core's chip.ts); empty where it is kept secret. */
let chipName = ''
export const chip = () => (chipName ||= graphicsChip().name)
export function seeChip(gl: { getContext(): WebGLRenderingContext | WebGL2RenderingContext }) {
  if (chip()) return
  const c = gl.getContext()
  const names = c.getExtension('WEBGL_debug_renderer_info')
  chipName = String(c.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : c.RENDERER) ?? '')
}

/** The chip's name as a person would say it: "AMD Radeon Graphics" out of "ANGLE (AMD, AMD Radeon(TM) Graphics (0x000015BF) Direct3D11 …". */
export function plainName(name: string) {
  const inside = /^ANGLE \([^,]+, (.*)$/.exec(name)?.[1] ?? name
  return inside.replace(/^ANGLE \w+ Renderer: /, '').replace(/\((TM|R)\)/gi, '').split(/ \(0x| Direct3D| OpenGL| Vulkan|, /)[0].replace(/\s+/g, ' ').trim()
}

/** What Auto goes by: `speed` is the chip's, as measured (core's chip.ts), null or left out where it could not be. */
export interface Device { touch: boolean; cores?: number; memoryGb?: number; chip?: string; speed?: number | null }

/** The rungs (quality.ts) Auto may start on, from the most, and how fast a chip has to be for each. */
const STARTS: readonly { rung: string; level: GraphicsLevel; from: number }[] = [
  { rung: 'full', level: 'full', from: 1.6 },
  { rung: 'medium', level: 'medium', from: 0.35 },
  { rung: 'light, shadows, trees', level: 'light', from: 0.2 },
  { rung: 'light', level: 'light', from: 0.13 },
  { rung: 'floor', level: 'light', from: 0 },
]

/**
 * Where Auto starts on a device it has not seen before; its governor (quality.ts) goes on from there. By how fast the chip is
 * measured to be. Where it could not be measured, by the kind of chip its name says, and in the middle for an unknown one: starting too
 * high is seen as stutter. A touch screen with no mouse (as core's TOUCH_SCREEN) or a small, slow computer starts on Light at most.
 */
export function autoStart(env: Device): { rung: string; level: GraphicsLevel } {
  const small = env.touch || (env.cores ?? 8) <= 2 || (env.memoryGb ?? 8) <= 2
  const kind = chipOf(env.chip ?? '')
  const by = env.speed ?? { card: 2, none: 0, 'built-in': small ? 0.15 : 0.5, unknown: small ? 0.15 : 0.5 }[kind]
  return STARTS.find((s) => by >= s.from && !(small && s.level !== 'light'))!
}

export const autoLevel = (env: Device): GraphicsLevel => autoStart(env).level

/** This device, for `autoStart`. */
export function thisDevice(): Device {
  const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { deviceMemory?: number })
  return { touch: touchScreen(), cores: nav?.hardwareConcurrency, memoryGb: nav?.deviceMemory, chip: chip(), speed: graphicsChip().speed }
}

/**
 * What a chip turned out to manage: `auto` goes no higher on it, until `KEEP` ms later, when it gets another try. `rung`:
 * the governor's rung there (quality.ts, perf revamp phase 7b), where the next visit starts.
 */
export interface Learned { chip: string; level: GraphicsLevel; on: number; rung?: string }
export const KEEP = 7 * 24 * 3600 * 1000

/**
 * What was learned on this chip lately, over what Auto would start on: the lower of the two levels, or, where it `mayRise` (not on a
 * phone, whose memory is short), the level the governor (quality.ts) stood on, higher too.
 */
export function withLearned(level: GraphicsLevel, learned: Learned | null, name: string, now: number, mayRise = false): GraphicsLevel {
  if (!learned || learned.chip !== name || !(now - learned.on < KEEP)) return level
  if (mayRise && learned.rung) return learned.level
  return LEVELS[Math.max(LEVELS.indexOf(level), LEVELS.indexOf(learned.level))] ?? level
}

/** The level for this device now. */
export function currentGraphics(choice: GraphicsChoice = useGraphicsPrefs.getState().graphics): Graphics {
  if (choice !== 'auto') return GRAPHICS[choice] ?? GRAPHICS.full
  const device = thisDevice()
  return GRAPHICS[withLearned(autoLevel(device), useGraphicsPrefs.getState().learned, chip(), Date.now(), !device.touch)]
}

interface GraphicsPrefs {
  graphics: GraphicsChoice
  /** Whether the frame time, draw calls, triangles and resolution are shown over the drive. */
  showPerformance: boolean
  learned: Learned | null
  setShowPerformance: (show: boolean) => void
  setGraphics: (graphics: GraphicsChoice) => void
  setLearned: (learned: Learned | null) => void
}

/** The player's choice, kept between visits. */
export const useGraphicsPrefs = create<GraphicsPrefs>()(
  persist((set) => ({
    graphics: 'auto',
    // Choosing a level again, Auto too, starts afresh.
    setGraphics: (graphics) => set({ graphics, learned: null }),
    showPerformance: false,
    setShowPerformance: (showPerformance) => set({ showPerformance }),
    learned: null,
    setLearned: (learned) => set({ learned }),
  }), { name: 'openteardown-graphics', version: 1 }),
)

/** The frame time aimed for, ms: 60 a second, or the screen's own rate where that is slower. */
export const AIM = 1000 / 60

/**
 * The screen's own frame time, ms, from the frames drawn while the island loads (there is nothing to hold them up yet): a
 * phone saving its battery gives 30 a second and some screens 50, and no loss of sharpness would make those faster. The
 * quickest tenth of them, as the loading itself makes others late. `AIM` at least, and until there are enough.
 */
export class ScreenRate {
  private readonly seen: number[] = []

  frame(ms: number) {
    if (ms > 1 && ms < 100 && this.seen.length < 240) this.seen.push(ms)
  }

  get aim() {
    if (this.seen.length < 20) return AIM
    const quick = [...this.seen].sort((a, b) => a - b)[Math.floor(this.seen.length / 10)]
    return Math.min(1000 / 30, Math.max(AIM, quick))
  }
}

/** Below this share of the frame on the main thread, a slow frame is the graphics chip's. */
export const CPU_SHARE = 0.6
/** A frame this much over the aim is slow, and within this much of it is on time. */
const SLOW = 1.12
const ON_TIME = 1.05
/** Steps of the pixel ratio, and the seconds on time before a step up is tried, first and at most. */
const STEP = 0.125
const TRY = 4
const MOST = 64

/**
 * Dynamic resolution: the canvas's pixel ratio follows the frame time, as console and mobile games do. A frame slower than
 * the aim (on average over the last second or so) takes a step down, two if it is far off. Pure arithmetic.
 *
 * A screen never shows frames faster than its own rate, so frames that are on time do not say how much time was left over.
 * The way back up is therefore a try: after some seconds on time, one step; if that makes frames late again it is taken
 * back, and the next try waits twice as long. So the picture settles on what the chip can do and does not pump.
 *
 * Fewer pixels only help when the graphics chip is what holds the frame up. When the main thread is busy for most
 * of the frame (`cpuMs`: the physics, the scene and the draw calls, measured round the render), the frame is slow
 * for another reason and the picture keeps its sharpness.
 */
export class DynamicResolution {
  dpr: number
  min: number
  max: number
  /** The frame time to hold, ms (ScreenRate). */
  aim = AIM
  private avg = AIM
  private cpu = 0
  private slowFor = 0
  private onTimeFor = 0
  private since = 0
  private wait = TRY
  /** Whether the last step was a try upwards. */
  private tried = false

  constructor(min: number, max: number) {
    this.min = min
    this.max = max
    this.dpr = max
  }

  /** Sets the range (a new level), starting from its top. */
  range(min: number, max: number) {
    this.min = min
    this.max = max
    this.dpr = Math.max(min, Math.min(max, this.dpr))
    this.wait = TRY
    this.tried = false
  }

  /** Whether frames are late, for any reason, by a fifth or more, though there is no sharpness left to give. */
  get struggling() {
    return this.avg > this.aim * 1.2 && (this.dpr <= this.min || this.cpu >= CPU_SHARE * this.avg)
  }

  /**
   * Feeds a frame's time and the main thread's busy time in it (ms); returns true if the pixel ratio changed. Long
   * gaps (a hidden tab) are skipped.
   */
  frame(ms: number, cpuMs = 0): boolean {
    if (ms > 250) return false
    this.avg += (ms - this.avg) * 0.1
    this.cpu += (Math.min(cpuMs, ms) - this.cpu) * 0.1
    const s = ms / 1000
    this.since += s
    const gpuBound = this.cpu < CPU_SHARE * this.avg
    this.slowFor = this.avg > this.aim * SLOW && gpuBound ? this.slowFor + s : 0
    this.onTimeFor = this.avg < this.aim * ON_TIME ? this.onTimeFor + s : 0
    if (this.since < 1) return false
    if (this.slowFor >= 0.75 && this.dpr > this.min) {
      if (this.tried && this.since < TRY) this.wait = Math.min(MOST, this.wait * 2)
      // Twice too slow or worse: at once to where the pixels would fit, not there by steps of a second each.
      const fits = this.dpr * Math.sqrt(this.aim / this.avg)
      this.step(this.avg > this.aim * 2 ? Math.min(-2 * STEP, Math.floor(fits / STEP) * STEP - this.dpr) : this.avg > this.aim * 1.5 ? -2 * STEP : -STEP)
      this.tried = false
      return true
    }
    // The last try has held: the next may come as soon as the first did.
    if (this.tried && this.since >= TRY) {
      this.tried = false
      this.wait = TRY
    }
    if (this.onTimeFor >= this.wait && this.dpr < this.max) {
      this.step(STEP)
      this.tried = true
      return true
    }
    return false
  }

  /** Frames now come at another rate (FramePacer): what was measured before says nothing, so it starts again. */
  restart() {
    this.avg = this.aim
    this.since = this.slowFor = this.onTimeFor = 0
  }

  private step(by: number) {
    this.dpr = Math.max(this.min, Math.min(this.max, this.dpr + by))
    this.since = this.slowFor = this.onTimeFor = 0
  }
}

/** Seconds of late frames, nothing left to give, before the pacer halves the rate; a try back up fails sooner. */
const HALVE_AFTER = 3
const TRY_FAILS = 1
/** Seconds at the halved rate before 60 is tried again, first and at most (it doubles each time a try fails), and how long a try lasts. */
const BACK_FIRST = 10
const BACK_MOST = 160
const TRY_HOLDS = 4

/**
 * The frame pacer (perf revamp phase 7): which of the screen's frames are drawn, so the picture moves evenly. A frame drawn
 * every screen frame on a 120 Hz phone is twice the work for nothing the eye wants; one late now and then on a 60 Hz screen
 * is a stutter. So frames come every `every` screen frames: as near 60 a second as the screen's rate divides evenly (120 Hz:
 * every second; 90: every second, 45 a second; 60 or slower: every one), or, where even that cannot be held with no
 * sharpness left to give (`struggling`: DynamicResolution), half as often: a steady 30, never between; on a 120 Hz screen a
 * steady 40 (every third frame) comes first (perf revamp phase 7b). From there it tries 60 again now and then, waiting
 * twice as long each time that fails. Pure arithmetic: the time of each screen frame goes in.
 *
 * A clock that stands still (the tools' held clock: docs/revamp/chrome.mjs) draws every frame, as before.
 */
export class FramePacer {
  /** The screen's own frame time, ms: the quickest tenth of its last frames. */
  screenMs = AIM
  /** Screen frames to each drawn frame. */
  every = 1
  /** Slowed: at half the rate (30 a second on a 60 Hz screen), or on a 120 Hz screen at 40 first. */
  halved = false
  /** How far slowed: 0 not, 1 the first step (40 on 120 Hz, else 30), 2 the second (30 on 120 Hz). */
  private slow = 0
  private readonly seen = new Float32Array(60)
  private readonly sorted = new Float32Array(60)
  private n = 0
  private lastScreen = NaN
  private lastDrawn = -Infinity
  private lateFor = 0
  private since = 0
  private wait = BACK_FIRST
  private trying = false

  /** A screen frame at `t` ms (requestAnimationFrame's time); true if it is to be drawn. */
  tick(t: number): boolean {
    const gap = t - this.lastScreen
    this.lastScreen = t
    if (gap > 1 && gap < 100) {
      this.seen[this.n++ % this.seen.length] = gap
      if (this.n % this.seen.length === 0) {
        this.sorted.set(this.seen)
        this.sorted.sort()
        this.screenMs = this.sorted[Math.floor(this.sorted.length / 10)]
        this.every = this.paced()
      }
    }
    if (!(gap > 0.5)) return true
    if (t - this.lastDrawn < (this.every - 0.5) * this.screenMs) return false
    this.lastDrawn = t
    return true
  }

  /** Screen frames to each drawn frame at the full rate. */
  private base() {
    return Math.max(1, Math.round(AIM / this.screenMs))
  }

  /** The steps down from the full rate: on a screen drawn every second frame (120 Hz), every third (40) then fourth (30). */
  private steps() {
    const b = this.base()
    return b === 2 ? [2, 3, 4] : [b, b * 2]
  }

  private paced() {
    const steps = this.steps()
    return steps[Math.min(this.slow, steps.length - 1)]
  }

  /**
   * A drawn frame, `ms` after the last; whether frames are late with nothing left to give, and whether the rate may be halved
   * (not on Auto while there is a level below: that comes first). True when the rate changes.
   */
  drawn(ms: number, struggling: boolean, mayHalve: boolean): boolean {
    if (ms > 250) return false
    const s = ms / 1000
    this.since += s
    const steps = this.steps()
    // The next step down must still be 30 a second or more.
    const deeper = this.slow + 1 < steps.length && steps[this.slow + 1] * this.screenMs < 1000 / 30 + 1
    if (this.halved) {
      // At 40 on a 120 Hz screen and still late: on to 30.
      this.lateFor = struggling && mayHalve && deeper ? this.lateFor + s : 0
      if (this.lateFor >= HALVE_AFTER) {
        this.slow++
        return this.set()
      }
      if (this.since < this.wait) return false
      this.halved = false
      this.slow = 0
      this.trying = true
      return this.set()
    }
    const may = mayHalve && deeper
    this.lateFor = struggling && may ? this.lateFor + s : 0
    if (may && this.lateFor >= (this.trying ? TRY_FAILS : HALVE_AFTER)) {
      if (this.trying) this.wait = Math.min(BACK_MOST, this.wait * 2)
      this.trying = false
      this.halved = true
      this.slow = 1
      return this.set()
    }
    if (this.trying && this.since >= TRY_HOLDS) {
      this.trying = false
      this.wait = BACK_FIRST
    }
    return false
  }

  private set() {
    this.every = this.paced()
    this.since = this.lateFor = 0
    return true
  }
}

/** Whether frames are paced: `?pace=off` draws every screen frame, as before (the tools that time frames uncapped). */
export const pacing = () => typeof location === 'undefined' || new URLSearchParams(location.search).get('pace') !== 'off'

/**
 * Notices, on Auto, that a level is too much for the device: frames late for `after` seconds with no sharpness left to
 * give. The world then goes a level down and remembers it for this chip (`Learned`).
 */
export class Lowering {
  private late = 0
  private readonly after: number

  constructor(after = 6) {
    this.after = after
  }

  /** A frame of `ms`; true once the level should go down. */
  frame(ms: number, struggling: boolean) {
    if (ms > 250) return false
    this.late = struggling ? this.late + ms / 1000 : Math.max(0, this.late - ms / 500)
    if (this.late < this.after) return false
    this.late = 0
    return true
  }
}

/** The next level down, or null from the last. */
export const levelBelow = (level: GraphicsLevel): GraphicsLevel | null => LEVELS[LEVELS.indexOf(level) + 1] ?? null
