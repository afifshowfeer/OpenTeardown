/**
 * The Aster A1, heard (TEST_DRIVE 11): the inline three's voice worked out from its crank as it plays, and the road under it, in
 * the six parts that the listener's place then mixes (scene/carSound.ts). It is candidate D of the listening test, "warm hatch",
 * which the user picked; docs/sound/voice.ts is that candidate as it was heard, and docs/sound/check.ts holds this one against it.
 *
 * - **Exhaust:** each cylinder (1-3-2, one every 240°, docs/ENGINE_RIG.md) blows down its own runner into the converter, then a
 *   chain of tubes (Kelly-Lochbaum waveguides, after Baldan, Lachambre, Delle Monache and Boussard, "Physically informed car
 *   engine sound synthesis", 2015) as long as the model's exhaust, with the gas's own roughness; crackle as the accelerator lifts.
 * - **Weight:** the block and the body shaken by each firing (50 to 330 Hz), driven into gentle overdrive: its overtones let a
 *   phone give the low note it cannot play.
 * - **Intake:** the gulps at the throttle ringing the duct and the airbox, loud only with the accelerator down.
 * - **Mechanical:** injectors, tappets, chain and pumps: most of what a small petrol engine is at idle.
 * - **Tyres:** road, wind, loose ground and stones in the arches (the squeal is two recordings, played by carSound.ts).
 * - **Rest:** the gears' whine (carSound.ts adds the recorded starter and gear lever).
 *
 * No audio API: it runs in an AudioWorklet (scene/engineWorklet.ts) and in Node. It works in blocks of up to 128 samples, a
 * cylinder at a time, because a phone has to keep up with it. Nothing allocates after construction.
 */

/** Below this the tailpipe and the snorkel radiate less and less, Hz. */
const RADIATION_HZ = 50

/** One tube of a waveguide chain: length (m) and cross-section relative to the pipe; `loss` damps the highs. */
export interface Tube {
  name: string
  length: number
  area: number
  /** One-pole lowpass coefficient per pass (1 lets everything through) and the gain per pass. */
  lowpass: number
  gain: number
}

export const ENGINE_ACOUSTICS = {
  /** Crank angle (°) at which each cylinder fires, in a 720° cycle: 1 at 0, 3 at 240, 2 at 480. */
  firing: [0, 480, 240],
  /** Speed of sound in the exhaust gas (about 650 K), m/s. */
  exhaustC: 510,
}

class Delay {
  private readonly buf: Float32Array
  private i = 0
  constructor(n: number) {
    this.buf = new Float32Array(Math.max(1, n))
  }
  /** The sample written `n` writes ago. */
  get out() {
    return this.buf[this.i]
  }
  push(x: number) {
    this.buf[this.i] = x
    this.i = this.i + 1 === this.buf.length ? 0 : this.i + 1
  }
}

/** A chain of tubes driven at one end and open at the other. `step(input)` returns the radiated pressure. */
export class Waveguide {
  private readonly fwd: Delay[]
  private readonly back: Delay[]
  private readonly r: Float32Array
  private readonly lp: Float32Array
  private readonly g: Float32Array
  private readonly fState: Float32Array
  private readonly bState: Float32Array
  private readonly fIn: Float32Array
  private readonly bIn: Float32Array
  private readonly closed: number
  private readonly open: number
  private readonly hp: number
  private endLp = 0
  private lastIn = 0
  private lastOut = 0
  constructor(tubes: Tube[], c: number, rate: number, closed: number, open: number) {
    this.hp = 1 / (1 + (2 * Math.PI * RADIATION_HZ) / rate)
    this.closed = closed
    this.open = open
    const n = tubes.length
    this.fwd = tubes.map((t) => new Delay(Math.round((t.length / c) * rate)))
    this.back = tubes.map((t) => new Delay(Math.round((t.length / c) * rate)))
    this.r = new Float32Array(Math.max(0, n - 1))
    for (let k = 0; k < n - 1; k++) this.r[k] = (tubes[k].area - tubes[k + 1].area) / (tubes[k].area + tubes[k + 1].area)
    this.lp = Float32Array.from(tubes, (t) => t.lowpass)
    this.g = Float32Array.from(tubes, (t) => t.gain)
    this.fState = new Float32Array(n)
    this.bState = new Float32Array(n)
    this.fIn = new Float32Array(n)
    this.bIn = new Float32Array(n)
  }
  step(input: number) {
    const n = this.fwd.length
    // Waves arriving at each tube's ends, damped by the tube.
    for (let k = 0; k < n; k++) {
      this.fState[k] += this.lp[k] * (this.fwd[k].out * this.g[k] - this.fState[k])
      this.bState[k] += this.lp[k] * (this.back[k].out * this.g[k] - this.bState[k])
    }
    // The driven end: the source plus what comes back, reflected by the shut valves.
    this.fIn[0] = input + this.closed * this.bState[0]
    // Junctions between tubes (pressure waves; r > 0 into a narrower tube).
    for (let k = 0; k < n - 1; k++) {
      const r = this.r[k]
      const a = this.fState[k]
      const b = this.bState[k + 1]
      this.fIn[k + 1] = (1 + r) * a - r * b
      this.bIn[k] = r * a + (1 - r) * b
    }
    // The open end: most of the wave goes back inverted (the highs escape more), the rest is radiated.
    const arriving = this.fState[n - 1]
    this.endLp += 0.35 * (arriving - this.endLp)
    this.bIn[n - 1] = this.open * this.endLp
    const leaving = arriving - this.endLp * 0.6
    for (let k = 0; k < n; k++) {
      this.fwd[k].push(this.fIn[k])
      this.back[k].push(this.bIn[k])
    }
    // A small opening radiates the highs better than the lows: a gentle highpass.
    const out = this.hp * (this.lastOut + leaving - this.lastIn)
    this.lastIn = leaving
    this.lastOut = out
    return out
  }
}

/** The voice's parts, in the order of its outputs. */
export const STEMS = ['exhaust', 'weight', 'intake', 'mech', 'tyres', 'rest'] as const
export type Stem = (typeof STEMS)[number]

/** The chosen recipe (D). Not to be changed without samples to listen to and the user's own choice. */
export const RECIPE = {
  level: { exhaust: 1.5, weight: 1, intake: 1.7, mech: 0.8, tyres: 1, rest: 1 } satisfies Record<Stem, number>,
  /** Blowdown window, crank degrees, and the converter's smoothing, Hz. */
  blowdown: 60,
  converterHz: 2800,
  /** The rear silencer's cross-section against the pipe's, and how much of the highs it lets through. */
  silencer: 2.6,
  silencerPass: 0.68,
  /** How far the three cylinders differ, 0 to 1: the half orders, a three's thrum. */
  thrum: 0.85,
  /** Overdrive of the weight, and of the exhaust. */
  drive: 1.9,
  rasp: 1.1,
  /** The intake's brightness. */
  honk: 0.9,
  /** Unburnt fuel lighting in the hot pipe as the accelerator lifts at high revs, 0 to 1. */
  crackle: 1,
  /** How much each firing differs from the last. */
  jitter: 0.12,
}

/** What the voice is told each block. */
export interface VoiceParams {
  /** The crank, rpm. */
  rpm: number
  /** Share of the full torque that burning makes, 0 to 1; the accelerator, 0 to 1. */
  load: number
  throttle: number
  /** The engine runs, and fuel burns in it now (the limiter and a lifted foot cut it). */
  running: boolean
  burning: boolean
  /** The gears in mesh: teeth a second, and how loud they work, 0 (neutral or standing) up. */
  mesh: number
  gears: number
  /** Rolling: road roar, wind, loose ground and its stones' rattle, 0 to 1. */
  road: number
  wind: number
  crunch: number
  rattle: number
  /** How stony the loose ground is, 0 (sand, grass) to 1 (gravel), and where the noise of it sits, Hz. */
  stony: number
  crunchHz: number
  /** Stones that have hit the arches so far, counted up: each step up is heard. */
  stones: number
}

export const newVoiceParams = (): VoiceParams => ({
  rpm: 0, load: 0, throttle: 0, running: false, burning: false, mesh: 0, gears: 0, road: 0, wind: 0, crunch: 0, rattle: 0, stony: 1, crunchHz: GRAVEL_HZ, stones: 0,
})

/** Where gravel's noise sits (sound.ts `CRUNCH_HZ`): the ground the recipe was heard on. */
const GRAVEL_HZ = 2300
const TAU = Math.PI * 2
/** The longest block worked at once, samples: a worklet's. */
const BLOCK = 128
/** The sample rate the smoothing figures below were tuned at. */
const TUNED = 48000

const FIRES = ENGINE_ACOUSTICS.firing
/** Each cylinder's fixed strength, and how much longer its runner is, m. */
const STRENGTH = [0, -0.16, 0.13].map((u) => 1 + 2 * u * RECIPE.thrum)
const LONGER = [0, 0.3, 0.13]
/**
 * A cylinder's marks after its firing, degrees: its knock, the exhaust valve, the injector, four valves closing (exhaust and
 * intake, two each), the next firing's own lateness.
 */
const MARKS = [4, 130, 300, 370, 376, 590, 597, 600, Infinity]
/** The intake valves are open from here, for so long. */
const SUCK = 362, SUCKS = 215
/** The timing chain's sprocket, and the alternator's poles and gearing, a turn of the crank. */
const CHAIN = 21, ALTERNATOR = 15.6

type Notes = readonly (readonly [hz: number, q: number, gain: number])[]
/** The block on its mounts and the body panels; the duct and the airbox. Driven steadily. */
const SHAKE: Notes = [[52, 1.6, 0.12], [84, 1.7, 0.5], [128, 1.8, 1.2], [182, 2, 1.5], [246, 2.2, 1.6], [330, 2.6, 1.5]]
const BRIGHT = 0.45 + 0.9 * RECIPE.honk
const DUCT: Notes = [[165, 3, 0.9], [298, 4, 1], [455, 5, 0.95 * BRIGHT], [690, 6, 0.75 * BRIGHT], [1040, 7, 0.5 * BRIGHT], [1500, 7, 0.32 * BRIGHT]]
/** Iron and aluminium, struck: the block, the injectors and tappets; gravel under the tread; the arch liners. */
const IRON: Notes = [[430, 6, 0.5], [820, 8, 0.75], [1230, 9, 0.8], [1650, 10, 0.7], [2300, 11, 0.55], [2900, 11, 0.45]]
const TICK: Notes = [[1900, 7, 0.5], [3300, 8, 0.6], [4700, 8, 0.5], [6800, 7, 0.32]]
const STONE: Notes = [[1500, 6, 0.6], [2700, 8, 0.8], [4300, 9, 0.6]]
const ARCH: Notes = [[210, 4, 0.5], [390, 5, 0.6], [900, 6, 0.4]]

/** The gulp of an intake stroke over its window: a sharp start as the valve opens against the plenum's vacuum. */
const GULP = Float32Array.from({ length: SUCKS + 2 }, (_, d) => (d >= SUCKS ? 0 : Math.sin((Math.PI * d) / SUCKS) ** 0.7 * (1 - 0.35 * (d / SUCKS))))

/** Two-pole resonances side by side. Struck, one rings at about its gain; driven steadily at its note (`steady`) it answers with it. */
class Modes {
  private readonly n: number
  private readonly a1: Float64Array
  private readonly a2: Float64Array
  private readonly b: Float64Array
  private readonly y1: Float64Array
  private readonly y2: Float64Array
  constructor(list: Notes, rate: number, steady: boolean) {
    this.n = list.length
    this.y1 = new Float64Array(this.n)
    this.y2 = new Float64Array(this.n)
    this.a1 = new Float64Array(this.n)
    this.a2 = new Float64Array(this.n)
    this.b = new Float64Array(this.n)
    list.forEach(([hz, q, gain], i) => {
      const w = (TAU * hz) / rate, r = Math.exp(-w / (2 * q))
      this.a1[i] = 2 * r * Math.cos(w)
      this.a2[i] = -r * r
      this.b[i] = gain * Math.sin(w) * (steady ? 2 * (1 - r) : 1)
    })
  }
  step(x: number) {
    const { n, a1, a2, b, y1, y2 } = this
    let sum = 0
    for (let i = 0; i < n; i++) {
      const y = b[i] * x + a1[i] * y1[i] + a2[i] * y2[i]
      y2[i] = y1[i]
      y1[i] = y
      sum += y
    }
    return sum
  }
}

/** One-pole lowpass. */
class Low {
  y = 0
  private readonly k: number
  constructor(hz: number, rate: number) { this.k = 1 - Math.exp((-TAU * hz) / rate) }
  step(x: number) { return (this.y += this.k * (x - this.y)) }
}

/** Band-passed noise: a state-variable filter whose middle `tune` moves, once a block. */
class Band {
  private l = 0
  private b = 0
  private f = 0
  private readonly damp: number
  private readonly rate: number
  constructor(q: number, rate: number, hz = 0) {
    this.damp = 1 / q
    this.rate = rate
    this.tune(hz)
  }
  tune(hz: number) { this.f = 2 * Math.sin((Math.PI * Math.min(hz, this.rate / 6.5)) / this.rate) }
  step(x: number) {
    this.l += this.f * this.b
    this.b += this.f * (x - this.l - this.b * this.damp)
    return this.b
  }
}

const wrap = (a: number) => ((a % 720) + 720) % 720
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

/** White noise, −1 to 1, read from a random place each block, so that it never repeats. */
const NOISE = 1 << 16

export class EngineVoice {
  readonly rate: number
  private seed = 0x1b873593
  private readonly noise = new Float32Array(NOISE + BLOCK)

  // Each cylinder: its phase after its own firing (with its lateness), its next mark, and what it last blew down.
  private readonly phase = new Float64Array(3)
  private readonly mark = new Int32Array(3)
  private readonly late = new Float64Array(3)
  private readonly blow = new Float64Array(3)
  private readonly knockLeft = new Int32Array(3)
  private readonly runner: Float32Array[]
  private readonly runnerAt = new Int32Array(3)

  // A block's sums over the cylinders.
  private readonly gas = new Float64Array(BLOCK)
  private readonly shove = new Float64Array(BLOCK)
  private readonly suck = new Float64Array(BLOCK)
  private readonly struck = new Float64Array(BLOCK)
  private readonly taps = new Float64Array(BLOCK)
  private readonly injects = new Float64Array(BLOCK)
  private readonly pops = new Float64Array(BLOCK)
  private readonly eddy = new Float64Array(BLOCK)

  private readonly pipe: Waveguide
  private readonly converter: Low
  private readonly converter2: Low
  private readonly deepWave: Low
  private readonly gasDc: Low
  private readonly raspDc: Low
  private readonly shakeDc: Low
  private readonly cut: Low
  private readonly cut2: Low
  private readonly suckDc: Low
  private readonly stir: Low
  private readonly stir2: Low
  private readonly wander: Low
  private readonly roadLow: Low
  private readonly roadLow2: Low
  private readonly roadDeep: Low
  private readonly windLow: Low
  private readonly shake: Modes
  private readonly duct: Modes
  private readonly iron: Modes
  private readonly tick: Modes
  private readonly stone: Modes
  private readonly arch: Modes
  private readonly roughBand: Band
  private readonly pipeBand: Band
  private readonly popBand: Band
  private readonly rush: Band
  private readonly bed1: Band
  private readonly bed2: Band
  private readonly bed3: Band
  private readonly roadHiss: Band
  private readonly windBand: Band
  private readonly crunchBand: Band
  private readonly crunchLow: Band
  // What a crackle, a tappet, an injector, a pebble and a stone in the arch keep of themselves from one sample to the next.
  private readonly fades: { burst: number; tap: number; inject: number; pebble: number; hit: number }

  // What the ear hears of the engine's state, following it smoothly.
  private load = 0
  private open = 0
  private fuel = 0
  /** How hot the exhaust is, 0 to 1: a second or two of hard pulling lights what it is then sent unburnt. */
  private hot = 0
  private burst = 0
  private tapped = 0
  private injected = 0
  private pebble = 0
  private hit = 0
  private chain1 = 0
  private chain2 = 0
  private alternator = 0
  private gearPh = 0
  private stones = 0
  private pending = 0
  /** Samples the arches still ring; samples since anything moved. */
  private ringing = 0
  private quiet = 0

  constructor(rate = 48000) {
    this.rate = rate
    const r = RECIPE, c = ENGINE_ACOUSTICS.exhaustC
    for (let i = 0; i < NOISE; i++) this.noise[i] = this.random()
    this.noise.copyWithin(NOISE, 0, BLOCK)
    this.runner = LONGER.map((m) => new Float32Array(Math.max(1, Math.round(((0.34 + m * r.thrum) / c) * rate))))
    const tubes: Tube[] = [
      { name: 'front pipe', length: 1.1, area: 1, lowpass: 0.93, gain: 0.99 },
      { name: 'centre resonator', length: 0.38, area: 1.7, lowpass: 0.75, gain: 0.96 },
      { name: 'mid pipe', length: 0.8, area: 1, lowpass: 0.93, gain: 0.99 },
      { name: 'rear silencer', length: 0.45, area: r.silencer, lowpass: r.silencerPass, gain: 0.92 },
      { name: 'tailpipe', length: 0.32, area: 1.1, lowpass: 0.95, gain: 0.995 },
    ]
    this.pipe = new Waveguide(tubes, c, rate, 0.5, -0.7)
    this.converter = new Low(r.converterHz, rate)
    this.converter2 = new Low(1.8 * r.converterHz, rate)
    // The pipe's mouth is small for the longest waves: they are weaker in the open than in the pipe.
    this.deepWave = new Low(125, rate)
    this.gasDc = new Low(120, rate)
    this.raspDc = new Low(30, rate)
    this.shakeDc = new Low(18, rate)
    this.cut = new Low(85, rate)
    this.cut2 = new Low(85, rate)
    this.suckDc = new Low(60, rate)
    this.stir = new Low(40, rate)
    this.stir2 = new Low(40, rate)
    this.wander = new Low(3, rate / BLOCK)
    this.roadLow = new Low(210, rate)
    this.roadLow2 = new Low(210, rate)
    this.roadDeep = new Low(75, rate)
    this.windLow = new Low(300, rate)
    this.shake = new Modes(SHAKE, rate, true)
    this.duct = new Modes(DUCT, rate, true)
    this.iron = new Modes(IRON, rate, false)
    this.tick = new Modes(TICK, rate, false)
    this.stone = new Modes(STONE, rate, false)
    this.arch = new Modes(ARCH, rate, false)
    this.roughBand = new Band(0.7, rate)
    this.pipeBand = new Band(0.8, rate)
    this.popBand = new Band(0.9, rate, 900)
    this.rush = new Band(0.6, rate)
    this.bed1 = new Band(0.5, rate, 300)
    this.bed2 = new Band(0.6, rate, 1050)
    this.bed3 = new Band(0.55, rate, 3600)
    this.roadHiss = new Band(0.7, rate, 950)
    this.windBand = new Band(0.4, rate, 520)
    this.crunchBand = new Band(0.6, rate)
    this.crunchLow = new Band(0.7, rate, 260)
    const keep = (k: number) => k ** (TUNED / rate)
    this.fades = { burst: keep(0.9985), tap: keep(0.35), inject: keep(0.3), pebble: keep(0.4), hit: keep(0.93) }
    for (let c = 0; c < 3; c++) {
      this.phase[c] = wrap(-FIRES[c])
      while (this.phase[c] >= MARKS[this.mark[c]]) this.mark[c]++
    }
  }

  /** −1 to 1: xorshift32, the same every run, so that the tests repeat. */
  private random() {
    let x = this.seed
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    this.seed = x
    return (x >>> 0) / 2147483648 - 1
  }

  /** A block's worth of white noise starts here in `noise`. */
  private somewhere() { return ((this.random() + 1) * (NOISE / 2)) | 0 }

  /** The next `n` samples of each part, into `out` (one array a part, in `STEMS`' order). */
  process(out: Float32Array[], n: number, p: VoiceParams) {
    for (let at = 0; at < n; at += BLOCK) this.block(out, at, Math.min(BLOCK, n - at), p)
  }

  private block(out: Float32Array[], at: number, n: number, p: VoiceParams) {
    const rate = this.rate, rpm = Math.max(0, p.rpm)
    // Standing with the engine off: nothing to work out (and nothing left ringing in numbers too small to be quick).
    if (rpm < 1 && p.road + p.wind + p.crunch < 0.002 && p.stones <= this.stones) this.quiet += n
    else this.quiet = 0
    if (this.quiet > 2 * rate) {
      for (const o of out) o.fill(0, at, at + n)
      this.stones = p.stones
      return
    }
    /** Follows `to` by `k` a sample (at the rate it was tuned at) over the block. */
    const follow = (now: number, to: number, k: number) => to + (now - to) * Math.exp((-k * n * TUNED) / rate)
    const revs = rpm / 6400
    const load0 = this.load, fuel0 = this.fuel, open0 = this.open
    const load = (this.load = follow(load0, clamp01(p.load), 0.0016))
    // The limiter and a lifted foot cut the fuel at once; the sound follows in a firing or two.
    const fuel = (this.fuel = follow(fuel0, p.burning ? 1 : 0, p.burning ? 0.002 : 0.0007))
    const open = (this.open = follow(open0, clamp01(p.throttle), 0.0012))
    this.hot = clamp01(this.hot + ((load > 0.6 && rpm > 3000 ? 0.00004 : -0.000014) * n * TUNED) / rate)

    // Eddies in the gas spread each overtone a little, as in every recording of a real engine.
    const { noise, eddy } = this
    let w = this.somewhere()
    for (let i = 0; i < n; i++) {
      const e = 13 * this.stir2.step(this.stir.step(noise[w++]))
      eddy[i] = e < -2 ? -2 : e > 2 ? 2 : e
    }
    this.cylinders(n, (rpm * 6) / rate, rpm, load0, load, fuel0, fuel, p.running)
    this.exhaust(out[0], out[1], at, n, revs, load)
    const suction = p.running || rpm > 60 ? 0.2 + 1.1 * revs : 0
    this.intake(out[2], at, n, revs, suction * (0.09 + 0.91 * open0 ** 1.4), suction * (0.09 + 0.91 * open ** 1.4))
    this.mechanical(out[3], at, n, rpm, revs)
    this.tyres(out[4], at, n, p)

    // The gears' whine.
    const rest = out[5], whine = RECIPE.level.rest * p.gears * 0.006 * (0.25 + 0.75 * load)
    if (whine > 1e-6) {
      const step = (TAU * p.mesh) / rate
      for (let i = 0; i < n; i++) {
        this.gearPh += step
        rest[at + i] = whine * (Math.sin(this.gearPh) + 0.35 * Math.sin(2 * this.gearPh))
      }
      if (this.gearPh > 1e4) this.gearPh %= TAU
    } else rest.fill(0, at, at + n)
  }

  /** What the three cylinders put into the pipes, the block and the intake over a block of samples. */
  private cylinders(n: number, turn: number, rpm: number, load0: number, load: number, fuel0: number, fuel: number, running: boolean) {
    const r = RECIPE, { gas, shove, suck, struck, taps, injects, pops, noise } = this, revs = rpm / 6400
    gas.fill(0, 0, n)
    shove.fill(0, 0, n)
    suck.fill(0, 0, n)
    struck.fill(0, 0, n)
    taps.fill(0, 0, n)
    injects.fill(0, 0, n)
    pops.fill(0, 0, n)
    const white = this.somewhere()
    // The pressure let out grows with the load and with the revs; turning without burning, only what was squeezed.
    const blown = (Math.min(1, rpm / 700) * (0.06 + 0.16 * revs) + fuel * (0.1 + 0.88 * load ** 0.8)) * (0.5 + 0.75 * revs)
    const thrust0 = (0.04 + fuel0 * (0.05 + 0.92 * load0)) * (0.7 + 0.5 * revs), thrust = ((0.04 + fuel * (0.05 + 0.92 * load)) * (0.7 + 0.5 * revs) - thrust0) / n
    const knock = fuel * (0.12 + 0.3 * load), tapped = 0.4 + 0.45 * revs
    // Unburnt fuel lights in the hot pipe for a second or so after a hard pull.
    const lights = fuel < 0.5 && this.hot > 0.3 && rpm > 2300 ? r.crackle * 0.42 * this.hot : 0
    for (let c = 0; c < 3; c++) {
      const line = this.runner[c], long = line.length, strength = STRENGTH[c], gulp = 0.94 + 0.12 * strength
      let ph = this.phase[c], m = this.mark[c], k = this.runnerAt[c], left = this.knockLeft[c], blow = this.blow[c]
      for (let i = 0; i < n; i++) {
        ph += turn
        if (ph >= 720) {
          ph -= 720
          m = 0
        }
        if (ph >= MARKS[m]) {
          if (m === 0) left = Math.floor(this.rate * 0.0005)
          else if (m === 1) {
            blow = blown * strength * (1 + r.jitter * this.random())
            if (lights > 0 && Math.abs(this.random()) < lights) pops[i] += 0.5 + 0.5 * Math.abs(this.random())
          } else if (m === 2) {
            if (running) injects[i] += 0.8 + 0.4 * Math.abs(this.random())
          } else if (m === 7) {
            // No two firings come at quite the same angle: without this the overtones are as pure as an organ's.
            const was = this.late[c]
            this.late[c] = 14 * r.jitter * (this.random() + this.random())
            ph += was - this.late[c]
          } else taps[i] += (0.4 + 0.6 * Math.abs(this.random())) * tapped
          m++
        }
        let q = 0
        if (ph < 60) {
          const s = Math.sin((Math.PI * ph) / 60)
          shove[i] += (thrust0 + thrust * i) * strength * s * s
        } else if (ph >= 130 && ph < 360) {
          const a = ph - 130
          if (a < r.blowdown) {
            const u = a / r.blowdown, v = 1 - (u - 0.06) / 0.94
            q = blow * (u < 0.06 ? u / 0.06 : v * v * Math.exp(-2.6 * (u - 0.06)))
          }
          // The piston then pushes the rest out.
          if (a > 40) {
            const s = Math.sin((Math.PI * (a - 40)) / 190)
            q += 0.15 * blow * s * s
          }
        } else if (ph >= SUCK && ph < SUCK + SUCKS) {
          const d = ph - SUCK, j = d | 0
          suck[i] += gulp * (GULP[j] + (d - j) * (GULP[j + 1] - GULP[j]))
        }
        gas[i] += line[k]
        line[k] = q
        if (++k === long) k = 0
        if (left > 0) {
          left--
          struck[i] += knock * (0.5 + 0.5 * noise[white + i])
        }
      }
      this.phase[c] = ph
      this.mark[c] = m
      this.runnerAt[c] = k
      this.knockLeft[c] = left
      this.blow[c] = blow
    }
  }

  /** The exhaust's mouth, and the weight: the same gas shaking the car. */
  private exhaust(out: Float32Array, weight: Float32Array, at: number, n: number, revs: number, load: number) {
    const r = RECIPE, { gas, shove, pops, eddy, noise } = this
    this.roughBand.tune(650 + 2100 * revs)
    this.pipeBand.tune(520 + 1500 * revs)
    let w0 = this.somewhere(), w1 = this.somewhere(), w2 = this.somewhere(), w3 = this.somewhere()
    const rough = 0.9 + 0.8 * r.rasp, hard = 5 + 9 * r.rasp, lean = 0.35 * r.rasp, soft = 1 / (1 + 1.1 * r.rasp)
    const hiss = 0.9 * (0.15 + 0.6 * load) * (0.5 + revs), heavy = (r.level.weight * 0.3) / Math.sqrt(r.drive)
    for (let i = 0; i < n; i++) {
      const flow = gas[i], e = eddy[i]
      const smooth = this.converter2.step(this.converter.step(flow))
      let into = smooth + rough * this.roughBand.step(noise[w0++]) * flow
      const burst = (this.burst = this.burst * this.fades.burst + pops[i])
      if (burst > 1e-5) into += 0.55 * r.crackle * burst * (0.5 * noise[w2++] + 1.6 * this.popBand.step(noise[w3++]))
      const raw = this.pipe.step(into + 1e-12) * (1 + 0.22 * e), wave = raw - 0.95 * this.deepWave.step(raw)
      const bent = soft * Math.tanh(hard * wave + lean)
      out[at + i] = r.level.exhaust * (1.7 * (bent - this.raspDc.step(bent)) + hiss * this.pipeBand.step(noise[w1++]) * (flow < 1.2 ? flow : 1.2))
      // Weight, driven until its overtones carry it.
      let low = this.shake.step(shove[i] - this.shakeDc.step(shove[i]) + 1e-12)
      low -= this.cut.step(low)
      low -= this.cut2.step(low)
      weight[at + i] = heavy * (1 + 0.12 * e) * Math.tanh(r.drive * (1.9 * low + 0.5 * (smooth - this.gasDc.step(smooth))))
    }
  }

  private intake(out: Float32Array, at: number, n: number, revs: number, from: number, to: number) {
    const r = RECIPE, { suck, eddy, noise } = this, step = (to - from) / n
    let w0 = this.somewhere(), w1 = this.somewhere()
    this.rush.tune(900 + 1900 * revs)
    for (let i = 0; i < n; i++) {
      const gulp = suck[i] * (from + step * i), pull = gulp - this.suckDc.step(gulp)
      const horn = this.duct.step(pull * (1 + 0.5 * r.honk * noise[w0++]) + 1e-12)
      out[at + i] = r.level.intake * (0.34 * Math.tanh(1.5 * horn * (1 + 0.25 * eddy[i])) + 0.1 * gulp * this.rush.step(noise[w1++]))
    }
  }

  /** Knocks, tappets and injectors; under them pumps and belts; the chain's and the alternator's faint notes. */
  private mechanical(out: Float32Array, at: number, n: number, rpm: number, revs: number) {
    const level = RECIPE.level.mech, { struck, taps, injects, eddy, noise, fades } = this
    const turning = Math.min(1, rpm / 700), bed = turning * (1.8 + 0.2 * revs), notes = turning * revs
    const turn = (TAU * rpm * (1 + 0.0044 * this.wander.step(this.random()))) / 60 / this.rate
    let w0 = this.somewhere(), w1 = this.somewhere(), w2 = this.somewhere()
    for (let i = 0; i < n; i++) {
      const tap = this.tapped + taps[i], inject = this.injected + injects[i]
      this.tapped = tap * fades.tap
      this.injected = inject * fades.inject
      this.chain1 += turn * CHAIN
      this.chain2 += turn * CHAIN * 2.003
      this.alternator += turn * ALTERNATOR
      out[at + i] = level * (
        0.42 * this.iron.step(struck[i] * 0.35 + tap * 0.14 + 1e-12) + 0.3 * this.tick.step(tap * 0.1 + inject * 0.24 + 1e-12)
        + bed * (0.04 * this.bed1.step(noise[w0++]) + 0.05 * this.bed2.step(noise[w1++]) + 0.05 * this.bed3.step(noise[w2++])) * (1 + 0.35 * eddy[i])
        + notes * (0.0035 * Math.sin(this.chain1) + 0.002 * Math.sin(this.chain2) + 0.0025 * Math.sin(this.alternator)))
    }
    if (this.chain1 > 1e4) this.chain1 %= TAU
    if (this.chain2 > 1e4) this.chain2 %= TAU
    if (this.alternator > 1e4) this.alternator %= TAU
  }

  /** The road under the tyres, the wind, loose ground, and stones in the arches. */
  private tyres(out: Float32Array, at: number, n: number, p: VoiceParams) {
    const rate = this.rate, level = RECIPE.level.tyres, { eddy, noise, fades } = this
    const road = level * clamp01(p.road) ** 1.2, wind = level * clamp01(p.wind), crunch = clamp01(p.crunch)
    if (road > 1e-5 || wind > 1e-5) {
      let w0 = this.somewhere(), w1 = this.somewhere(), w2 = this.somewhere(), w3 = this.somewhere()
      for (let i = 0; i < n; i++) {
        const rumble = this.roadLow2.step(this.roadLow.step(noise[w0++]))
        out[at + i] = road * (4.4 * (rumble - this.roadDeep.step(rumble)) + 0.1 * this.roadHiss.step(noise[w1++])) * (1 + 0.15 * eddy[i])
          + wind * (0.1 * this.windBand.step(noise[w2++]) + 0.2 * this.windLow.step(noise[w3++]))
      }
    } else out.fill(0, at, at + n)
    if (crunch > 0.003) {
      // Stones pressed together under the tread, many a second and none alike; the bed of the road below them.
      const often = (22 + 260 * crunch) / rate, loud = level * crunch ** 0.8, stones = 0.3 * (0.5 * p.stony + p.rattle)
      this.crunchBand.tune((1700 / GRAVEL_HZ) * p.crunchHz)
      let w0 = this.somewhere(), w1 = this.somewhere(), w2 = this.somewhere()
      for (let i = 0; i < n; i++) {
        if (Math.abs(noise[w2++]) < often) this.pebble += 0.25 + Math.abs(this.random()) ** 3
        const s = this.stone.step(this.pebble * 0.8 + 1e-12)
        this.pebble *= fades.pebble
        out[at + i] += loud * (stones * s + 0.26 * this.crunchBand.step(noise[w0++]) * (1 + 0.5 * eddy[i]) + 0.3 * this.crunchLow.step(noise[w1++]))
      }
    }
    // Stones in the arches: a tick on the liner and the hollow behind it. A frame's stones are spread over some 17 ms.
    if (p.stones > this.stones) this.pending = Math.min(12, this.pending + p.stones - this.stones)
    this.stones = p.stones
    let next = n
    if (this.pending > 0 && this.random() * 0.5 + 0.5 < 1 - Math.exp((-this.pending * n) / (0.012 * rate))) {
      this.pending = Math.max(0, this.pending - 1)
      next = ((this.random() * 0.5 + 0.5) * n) | 0
      this.ringing = Math.round(0.25 * rate)
    }
    if (this.ringing > 0) {
      this.ringing -= n
      let w = this.somewhere()
      for (let i = 0; i < n; i++) {
        if (i === next) this.hit += 0.5 + 0.5 * Math.abs(this.random())
        out[at + i] += level * (0.06 * this.arch.step(this.hit + 1e-12) + 0.05 * this.hit * noise[w++])
        this.hit *= fades.hit
      }
    }
  }
}
