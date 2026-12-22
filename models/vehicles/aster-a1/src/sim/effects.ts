/**
 * What the car throws up and leaves behind (WORLD_REVAMP.md phase 7), worked out from the simulation's frame alone, so
 * it is the same live, in slow motion and in a replay: dust off dry dirt and gravel, stones from spinning wheels, mud clods,
 * splashes from puddles, tracks (rubber on hard ground, pressed tracks in gravel, dirt, mud, sand and grass), dirt building
 * up on the car, and the figures the sound needs (stones hitting the arches, a scrape, a splash).
 *
 * Time is the frame's simulated time: a paused frame throws nothing, slow motion throws as slowly as the car moves. Nothing
 * here knows about three.js: particles and track pieces go to sinks (scene/worldEffects.ts draws them). Nothing is
 * allocated after the start; the random numbers come from a fixed seed.
 *
 * Every number here is *provisional* (illustrative, judged by eye and ear, not measured).
 */

import { TYRE } from './tyre.ts'

/** Surface ids (world/export/surface.json). */
export const SURFACE = {
  asphalt: 1, worn: 2, concrete: 3, broken: 4, gravel: 5, dirt: 6, mud: 7, grass: 8, forest: 9, rock: 10, sand: 11, pavement: 12,
  water: 13, arrester: 14,
} as const

/** Kinds of particle (the shader moves each its own way). */
export const PARTICLE = { dust: 0, stone: 1, clod: 2, drop: 3, spray: 4 } as const

/** Kinds of track, for their colour and pattern: rubber on hard ground, then pressed into each loose surface. */
export const TRACK = { rubber: 0, gravel: 1, dirt: 2, mud: 3, sand: 4, grass: 5 } as const

/**
 * What each surface does under a tyre: dust and stones and mud it gives (0 to 1, by rolling at speed and by sliding), the
 * track it keeps and how plain that is, the colour of its dust (linear RGB).
 */
export interface SurfaceEffects {
  dust: number
  stones: number
  mud: number
  track: number
  /** How clearly a rolling tyre presses its track (loose ground); hard ground shows only rubber from sliding. */
  press: number
  colour: [number, number, number]
}

const HARD: SurfaceEffects = { dust: 0, stones: 0, mud: 0, track: TRACK.rubber, press: 0, colour: [0.3, 0.28, 0.25] }

export const EFFECTS: Record<number, SurfaceEffects> = {
  [SURFACE.asphalt]: HARD,
  [SURFACE.worn]: HARD,
  [SURFACE.concrete]: HARD,
  [SURFACE.pavement]: HARD,
  [SURFACE.broken]: { dust: 0.12, stones: 0.25, mud: 0, track: TRACK.rubber, press: 0, colour: [0.32, 0.3, 0.27] },
  [SURFACE.rock]: { dust: 0.08, stones: 0.15, mud: 0, track: TRACK.rubber, press: 0, colour: [0.3, 0.28, 0.25] },
  [SURFACE.gravel]: { dust: 0.65, stones: 1, mud: 0, track: TRACK.gravel, press: 0.55, colour: [0.42, 0.38, 0.32] },
  [SURFACE.arrester]: { dust: 0.45, stones: 1.2, mud: 0, track: TRACK.gravel, press: 0.85, colour: [0.42, 0.38, 0.32] },
  [SURFACE.dirt]: { dust: 1, stones: 0.25, mud: 0, track: TRACK.dirt, press: 0.7, colour: [0.43, 0.33, 0.22] },
  [SURFACE.sand]: { dust: 0.6, stones: 0, mud: 0, track: TRACK.sand, press: 1, colour: [0.62, 0.53, 0.38] },
  [SURFACE.forest]: { dust: 0.25, stones: 0.1, mud: 0.2, track: TRACK.dirt, press: 0.6, colour: [0.27, 0.21, 0.15] },
  [SURFACE.grass]: { dust: 0.06, stones: 0, mud: 0.1, track: TRACK.grass, press: 0.45, colour: [0.3, 0.3, 0.2] },
  [SURFACE.mud]: { dust: 0, stones: 0, mud: 1, track: TRACK.mud, press: 1, colour: [0.2, 0.15, 0.1] },
  [SURFACE.water]: { dust: 0, stones: 0, mud: 0.3, track: TRACK.mud, press: 0.6, colour: [0.2, 0.17, 0.13] },
}

/** Rates, particles a second from one wheel at full (before the level's `share`), and their sizes and lives. */
export const THROW = {
  /** Dust: rolling at speed (full by `rollFull` m/s) and sliding (full at `slideFull` m/s). */
  dust: { roll: 30, slide: 40, rollFrom: 1.5, rollFull: 13, slideFull: 6, life: [2.2, 4.2], size: [0.35, 0.65] },
  /** Stones: by how much faster the rim turns than the ground goes by, from `from` m/s; a few from rolling. */
  stones: { spin: 40, roll: 3, from: 1.5, full: 7, life: 1.4, size: [0.018, 0.05], hitArch: 0.3 },
  /** Mud: clods by sliding and rolling. */
  clods: { slide: 30, roll: 9, slideFull: 4, rollFull: 10, size: [0.035, 0.09] },
  /** Water: drops and spray by speed through it, full at `full` m/s and `deep` m of water. */
  water: { drops: 90, spray: 30, full: 6, deep: 0.04, burst: 40 },
  /** At most this many of one kind from one wheel in one frame. */
  most: 24,
}

/** Tracks: a piece every `step` m (longer at speed), the tyre's width. Rubber shows past these slips. */
export const TRACKS = {
  step: 0.3,
  stepPerSpeed: 0.035,
  stepMost: 1.1,
  width: TYRE.width,
  /** Rubber: from this slip ratio or slip angle (rad), full this much beyond; and from this much sliding, m/s. */
  rubber: { ratio: 0.18, angle: 0.11, range: 0.25, slide: 1.5 },
  /** Further than this between two frames (m) is a jump, not a track. */
  jump: 3,
}

/**
 * Dirt on the car, 0 to 1: dust settles over distance on dusty ground, mud from mud and splashes; water washes some dust
 * off. `dust` a second per wheel at full exposure; `mud` the same; `wash` the share of dust washed off a second.
 */
export const DIRT = { dust: 0.0028, mud: 0.022, wash: 0.25 }

/** The parts of a frame the effects read (TestDriveFrame has them all). */
export interface EffectsFrame {
  time: number
  /** Simulation heading, radians from +X towards +Y. */
  heading: number
  speed: number
  velocity: ArrayLike<number>
  wheelSpeed: ArrayLike<number>
  slip: ArrayLike<number>
  slipAngle: ArrayLike<number>
  load: ArrayLike<number>
  surface: ArrayLike<number>
  /** Each wheel's contact point, x y z, build axes. */
  contact: ArrayLike<number>
  underbody: ArrayLike<number>
}

/** Where particles go: build axes, m and m/s; `life` s; colour linear RGB. */
export interface ParticleSink {
  add(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number,
    r: number, g: number, b: number, seed: number): void
  /** Takes every particle away (time went back, or the car jumped). */
  clear(): void
}

/** Where track pieces go: from (ax, ay, az) to (bx, by, bz), build axes, laid at simulated time `time`. */
export interface TrackSink {
  lay(wheel: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, strength: number,
    kind: number, time: number): void
}

/** Depth of water over (x, y) above the ground at height z, m (0 where dry). */
export type WaterAt = (x: number, y: number, z: number) => number

/** What the sound and the car's look read after each `update`. */
export interface EffectsOut {
  /** Stones that hit the wheel arches this frame. */
  hits: number
  /** A splash this frame (0 none, 1 a big one): a wheel went into water. */
  splash: number
  /** Wading: how much water the wheels push through now, 0 to 1. */
  wade: number
  /** The underside scraping along the ground, 0 to 1. */
  scrape: number
  /** Dirt on the car, 0 to 1. */
  dust: number
  mud: number
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** A small fast random number generator with a fixed seed (mulberry32), so two runs throw the same. */
export class Random {
  private s: number
  constructor(seed = 0x9e3779b9) {
    this.s = seed >>> 0
  }
  next() {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  /** Between a and b. */
  range(a: number, b: number) {
    return a + (b - a) * this.next()
  }
}

const KINDS = 5

export interface EffectsOptions {
  /** The share of particles thrown (1 Full, 0.25 Light): fewer, a little larger. */
  share?: number
  water?: WaterAt
}

export class Effects {
  readonly out: EffectsOut = { hits: 0, splash: 0, wade: 0, scrape: 0, dust: 0, mud: 0 }
  readonly share: number
  private readonly water: WaterAt
  private readonly random = new Random()
  /** Particles owed, per wheel and kind (fractions carry over). */
  private readonly owed = new Float64Array(4 * KINDS)
  /** Where each wheel's track was last laid: x, y, z, and whether a run is going. */
  private readonly laid = new Float64Array(12)
  private readonly running = new Uint8Array(4)
  private readonly wet = new Uint8Array(4)
  private last = NaN

  constructor(options: EffectsOptions = {}) {
    this.share = options.share ?? 1
    this.water = options.water ?? (() => 0)
  }

  /** The car is clean again (Reset). */
  clean() {
    this.out.dust = 0
    this.out.mud = 0
  }

  /** Forgets where the tracks and the time were (a jump): the next frame starts afresh. */
  forget() {
    this.running.fill(0)
    this.owed.fill(0)
    this.wet.fill(0)
    this.last = NaN
  }

  /**
   * Throws what this frame throws, lays tracks (when `tracks` is given: live, not in a replay) and dirties the car (`dirty`:
   * live only). Simulated time going back or jumping over half a second clears the particles and starts again.
   */
  update(f: EffectsFrame, particles: ParticleSink | null, tracks: TrackSink | null, dirty = true) {
    const o = this.out
    o.hits = 0
    o.splash = 0
    let dt = f.time - this.last
    if (!(dt >= 0 && dt <= 0.5)) {
      // The first frame, a replay starting or scrubbed, or a stall: nothing owed, nothing in the air.
      const first = Number.isNaN(this.last)
      this.forget()
      this.last = f.time
      if (!first) particles?.clear()
      dt = 0
    }
    this.last = f.time
    const speed = Math.abs(f.speed)
    const ch = Math.cos(f.heading), sh = Math.sin(f.heading)
    const vx = f.velocity[0], vy = f.velocity[1]
    let wade = 0
    let dustDose = 0, mudDose = 0, washDose = 0
    for (let i = 0; i < 4; i++) {
      const x = f.contact[3 * i], y = f.contact[3 * i + 1], z = f.contact[3 * i + 2]
      if (!(f.load[i] > 0) || !Number.isFinite(x)) {
        this.running[i] = 0
        this.wet[i] = 0
        continue
      }
      const look = EFFECTS[f.surface[i]] ?? HARD
      const rim = f.wheelSpeed[i] * TYRE.radius
      // Rim faster than the ground (spinning): stones and dirt go back off the tyre.
      const spin = Math.abs(rim) > Math.abs(f.speed) ? Math.abs(rim - f.speed) : 0
      const across = Math.abs(f.speed * Math.tan(Math.max(-1.4, Math.min(1.4, f.slipAngle[i]))))
      const slide = Math.hypot(rim - f.speed, across)
      const depth = this.water(x, y, z)
      const inWater = depth > 0.005
      // Water
      if (inWater) {
        const amount = clamp01(speed / THROW.water.full) * clamp01(depth / THROW.water.deep)
        wade = Math.max(wade, amount)
        if (!this.wet[i] && speed > 1.5) {
          o.splash = Math.max(o.splash, clamp01(speed / 8))
          this.owed[i * KINDS + PARTICLE.drop] += THROW.water.burst * clamp01(speed / 8) * this.share
        }
        this.owe(i, PARTICLE.drop, THROW.water.drops * amount, dt)
        this.owe(i, PARTICLE.spray, THROW.water.spray * amount, dt)
        washDose += amount * dt
        mudDose += amount * 0.5 * dt
      } else {
        const rolling = smooth(THROW.dust.rollFrom, THROW.dust.rollFull, speed)
        const sliding = clamp01(slide / THROW.dust.slideFull)
        this.owe(i, PARTICLE.dust, look.dust * (THROW.dust.roll * rolling + THROW.dust.slide * sliding), dt)
        const spun = clamp01((spin - THROW.stones.from) / (THROW.stones.full - THROW.stones.from))
        this.owe(i, PARTICLE.stone, look.stones * (THROW.stones.spin * spun + THROW.stones.roll * clamp01(speed / 15)), dt)
        this.owe(i, PARTICLE.clod, look.mud * (THROW.clods.slide * clamp01(slide / THROW.clods.slideFull) + THROW.clods.roll * clamp01(speed / THROW.clods.rollFull)), dt)
        dustDose += look.dust * clamp01(speed / 15) * dt
        mudDose += look.mud * (clamp01(speed / 8) + clamp01(slide / 3)) * dt
      }
      this.wet[i] = inWater ? 1 : 0
      if (particles) this.throwFrom(i, f, look, x, y, z, ch, sh, vx, vy, rim, spin, particles)
      else for (let k = 0; k < KINDS; k++) this.owed[i * KINDS + k] -= Math.floor(this.owed[i * KINDS + k])
      if (tracks) this.track(i, f, look, x, y, z, speed, slide, tracks)
    }
    o.wade = wade
    // The underside: its points' load as it slides along.
    let under = 0
    for (let k = 0; k < f.underbody.length; k++) under += f.underbody[k]
    o.scrape = clamp01(under / 6000) * clamp01(speed / 1.5)
    if (dirty && dt > 0) {
      o.dust = clamp01(o.dust + (1 - o.dust) * DIRT.dust * dustDose - o.dust * DIRT.wash * washDose)
      o.mud = clamp01(o.mud + (1 - o.mud) * DIRT.mud * mudDose)
    }
  }

  private owe(i: number, kind: number, rate: number, dt: number) {
    this.owed[i * KINDS + kind] += rate * this.share * dt
  }

  /** Sends what wheel i owes to the sink. */
  private throwFrom(i: number, f: EffectsFrame, look: SurfaceEffects, x: number, y: number, z: number, ch: number, sh: number,
    vx: number, vy: number, rim: number, spin: number, sink: ParticleSink) {
    const r = this.random
    // Fewer particles are drawn a little larger, so the cloud keeps its body.
    const grow = this.share < 1 ? 1 / Math.sqrt(Math.sqrt(this.share)) : 1
    // Backwards off the tyre: against the way the rim turns.
    const back = rim >= 0 ? -1 : 1
    const sideX = -sh, sideY = ch
    const side = i % 2 === 0 ? 1 : -1 // left wheels are 0 and 2
    const [cr, cg, cb] = look.colour
    for (let kind = 0; kind < KINDS; kind++) {
      const slot = i * KINDS + kind
      let n = Math.floor(this.owed[slot])
      this.owed[slot] -= n
      n = Math.min(n, THROW.most)
      for (let k = 0; k < n; k++) {
        const across = r.range(-0.5, 0.5) * TRACKS.width
        const px = x + sideX * across + back * ch * 0.18
        const py = y + sideY * across + back * sh * 0.18
        const seed = r.next()
        const shade = 0.85 + 0.3 * r.next()
        if (kind === PARTICLE.dust) {
          const kick = Math.min(spin, 8) * 0.35
          const out = r.range(-0.5, 0.9) * side
          sink.add(kind, px, py, z + 0.12,
            vx * 0.35 + back * ch * kick + sideX * out + r.range(-0.4, 0.4),
            vy * 0.35 + back * sh * kick + sideY * out + r.range(-0.4, 0.4),
            r.range(0.3, 1.1),
            r.range(THROW.dust.size[0], THROW.dust.size[1]) * grow, r.range(THROW.dust.life[0], THROW.dust.life[1]),
            cr * shade, cg * shade, cb * shade, seed)
        } else if (kind === PARTICLE.stone || kind === PARTICLE.clod) {
          const stone = kind === PARTICLE.stone
          const throwBack = Math.min(spin, 15) * (stone ? 0.5 : 0.35) + r.range(0, 1.5)
          const up = r.range(1.2, stone ? 4 : 3) + Math.min(spin, 10) * 0.12
          const lift = stone ? 0.04 : r.range(0.05, 0.35)
          // Out of the air: falls back to where it started, a little lower (the ground behind the wheel).
          const g = 9.81
          const flight = (up + Math.sqrt(up * up + 2 * g * lift)) / g
          if (stone && spin > 2 && r.next() < THROW.stones.hitArch) this.out.hits++
          const size = stone ? r.range(THROW.stones.size[0], THROW.stones.size[1]) : r.range(THROW.clods.size[0], THROW.clods.size[1])
          const tint = stone ? 0.6 + 0.5 * r.next() : 0.7
          sink.add(kind, px, py, z + lift,
            vx * 0.85 + back * ch * throwBack + sideX * r.range(-1, 1.6) * side,
            vy * 0.85 + back * sh * throwBack + sideY * r.range(-1, 1.6) * side,
            up, size * Math.min(grow, 1.3), flight + THROW.stones.life,
            (stone ? cr : 0.17) * tint, (stone ? cg : 0.12) * tint, (stone ? cb : 0.08) * tint, seed)
        } else if (kind === PARTICLE.drop) {
          // Thrown sideways out of the tyre's way, and up.
          const out = r.range(0.8, 3) * side
          sink.add(kind, px, py, z + 0.05,
            vx * 0.6 + sideX * out + r.range(-0.6, 0.6),
            vy * 0.6 + sideY * out + r.range(-0.6, 0.6),
            r.range(1.2, 3.2), r.range(0.015, 0.045) * Math.min(grow, 1.3), r.range(0.6, 1.1),
            0.6 * shade, 0.56 * shade, 0.48 * shade, seed)
        } else {
          sink.add(kind, px, py, z + 0.15,
            vx * 0.5 + sideX * side * r.range(0.3, 1.2), vy * 0.5 + sideY * side * r.range(0.3, 1.2), r.range(0.8, 1.6),
            r.range(0.3, 0.6) * grow, r.range(0.6, 1.0), 0.62 * shade, 0.6 * shade, 0.55 * shade, seed)
        }
      }
    }
  }

  /** Lays wheel i's track on to where it is now, when it has gone far enough and there is anything to see. */
  private track(i: number, f: EffectsFrame, look: SurfaceEffects, x: number, y: number, z: number, speed: number, slide: number,
    sink: TrackSink) {
    const load = clamp01(f.load[i] / 3000)
    let strength: number
    if (look.track === TRACK.rubber) {
      const R = TRACKS.rubber
      const over = Math.max((Math.abs(f.slip[i]) - R.ratio) / R.range, (Math.abs(f.slipAngle[i]) - R.angle) / R.range)
      strength = clamp01(over) * clamp01(slide / R.slide) * (0.5 + 0.5 * load)
    } else {
      strength = clamp01(look.press * (0.55 + 0.45 * load) + 0.4 * clamp01(slide / 4))
    }
    const o = 3 * i
    if (strength < 0.03) {
      this.running[i] = 0
      return
    }
    if (!this.running[i]) {
      this.laid[o] = x
      this.laid[o + 1] = y
      this.laid[o + 2] = z
      this.running[i] = 1
      return
    }
    const dx = x - this.laid[o], dy = y - this.laid[o + 1]
    const d = Math.hypot(dx, dy)
    if (d > TRACKS.jump) {
      this.laid[o] = x
      this.laid[o + 1] = y
      this.laid[o + 2] = z
      return
    }
    if (d < Math.min(TRACKS.stepMost, TRACKS.step + TRACKS.stepPerSpeed * speed)) return
    sink.lay(i, this.laid[o], this.laid[o + 1], this.laid[o + 2], x, y, z, TRACKS.width, strength, look.track, f.time)
    this.laid[o] = x
    this.laid[o + 1] = y
    this.laid[o + 2] = z
  }
}
