/**
 * The Titan's engine, heard (TRUCK_REVAMP.md 4.8, phase 10): the V6's voice worked out from its crank as it plays, in the six
 * parts the listener's place then mixes (truckSound.ts). It is candidate D of the listening test, "open and raw", which the user
 * picked; docs/sound/voice.ts is that candidate as it was heard, and docs/sound/check.ts holds this one against it.
 *
 * - **Exhaust:** each cylinder's blowdown down its own runner into its bank's manifold, the two banks into the turbine at the
 *   V6's uneven 90° and 150° (sim/crank.ts), then the silencer and the tailpipe (the A1's `Waveguide`).
 * - **Rumble:** the block and frame shaken by each firing (30 to 300 Hz), driven into gentle overdrive: its overtones let a small
 *   speaker give the low note it cannot play.
 * - **Knock:** diesel combustion ringing the block's own notes, each cylinder a little different.
 * - **Turbo:** the shaft's whistle, the rush of air, and the flutter as the accelerator lifts.
 * - **Air:** the exhaust brake's flap hissing (truckSound.ts adds the recorded hisses).
 * - **Rest:** valves, pumps, fan, gears and the starter.
 *
 * No audio API: it runs in an AudioWorklet (scene/truckWorklet.ts) and in Node. It works in blocks of up to 128 samples, a
 * cylinder at a time, because a phone has to keep up with it. Nothing allocates after construction.
 */

import { Waveguide, type Tube } from '../../../aster-a1/src/sim/engineVoice.ts'
import { CYLINDERS } from './crank.ts'

/** The voice's parts, in the order of its outputs. */
export const STEMS = ['exhaust', 'rumble', 'knock', 'turbo', 'air', 'rest'] as const
export type Stem = (typeof STEMS)[number]

/** The chosen recipe (D). The user's own turns of the listening page's sliders are in truckSound.ts `CHOSEN_MIX`. */
export const RECIPE = {
  level: { exhaust: 1.35, rumble: 0.8, knock: 1.5, turbo: 1.9, air: 1.2, rest: 1 } satisfies Record<Stem, number>,
  /** Blowdown window, crank degrees, and the turbine's smoothing, Hz. */
  blowdown: 62,
  turbineHz: 2300,
  /** The silencer's cross-section against the pipe's, and how much of the highs it lets through. */
  silencer: 2.4,
  silencerPass: 0.7,
  /** How far the left bank differs from the right, 0 to 1: the V6's limp. */
  limp: 0.85,
  /** The rumble's overdrive. */
  drive: 1.3,
  /** Knock: the share kept at full load, and how bright. */
  knockLoad: 0.65,
  knockBright: 1.25,
  whistle: 1.5,
  flutter: 1.6,
  /** How much each firing differs from the last. */
  jitter: 0.14,
}

/** What the voice is told each block. */
export interface TruckVoiceParams {
  /** The crank, rpm. */
  rpm: number
  /** Share of the full torque that burning makes, 0 to 1, and whether fuel burns at all. */
  load: number
  burning: boolean
  /** Boost, 0 to 1 of the most. */
  boost: number
  /** The engine brake at work: 0 none, 1 the exhaust flap, 2 and 3 the compression-release stages. */
  stage: number
  /** The gearbox's input shaft, rpm, and how far its gears are heard working, 0 (neutral or standing) to 1. */
  input: number
  gears: number
  /** The starter turning the engine. */
  starter: boolean
  /** The turbo's flutter begins when this leaves 0: its strength, 0 to 1. */
  dump: number
  /** The drawn crank's angle, degrees 0 to 720, for the voice to keep to in slow motion; below 0: it runs free. */
  crank: number
}

export const newVoiceParams = (): TruckVoiceParams => ({ rpm: 0, load: 0, burning: false, boost: 0, stage: 0, input: 0, gears: 0, starter: false, dump: 0, crank: -1 })

const TAU = Math.PI * 2
const DEG = 180 / Math.PI
/** The longest block worked at once, samples: a worklet's. */
const BLOCK = 128
/** Speed of sound in the exhaust gas, m/s. */
const GAS = 520
/** The sample rate the smoothing figures below were tuned at. */
const TUNED = 48000

/** Each cylinder's firing angle, and its own fixed strength and tone (no two injectors are the same). */
const FIRES = CYLINDERS.map((c) => c.fires * DEG)
const STRENGTH = [1, 0.93, 1.06, 0.97, 1.08, 0.9]
const TONE = [0.1, -0.25, 0.3, -0.1, 0.2, -0.3]
/** A cylinder's marks after its firing, degrees: the bang, the exhaust opening, the next firing's own lateness, the engine brake. */
const MARKS = [3, 128, 420, 712, Infinity]

/** Teeth in mesh at the gearbox's input for the whine; the fan's blades and gearing; the starter's ring gear. */
const TEETH = 27, BLADES = 9, FAN_RATIO = 1.1, RING_TEETH = 140

/** The frame and block shaken as a whole (Hz, Q, gain); and the block's own ringing. */
const SHAKE = [[38, 2, 0.16], [62, 2.2, 0.25], [96, 1.8, 1.2], [142, 1.8, 1.3], [196, 2, 1.7], [268, 2.5, 2.1], [360, 3, 1.9]] as const
const RING = [[215, 5, 0.55], [345, 7, 0.55], [462, 8, 0.65], [592, 9, 1.1], [785, 9, 0.95], [1040, 10, 0.8], [1420, 11, 0.75], [1950, 12, 0.7], [2700, 12, 0.6], [3600, 12, 0.5], [4800, 10, 0.35]] as const

/** Two-pole resonances side by side. Struck, one rings at about its gain; driven steadily at its note (`steady`) it answers with it. */
class Modes {
  private readonly n: number
  private readonly a1: Float64Array
  private readonly a2: Float64Array
  private readonly b: Float64Array
  private readonly y1: Float64Array
  private readonly y2: Float64Array
  constructor(list: readonly (readonly [number, number, number])[], rate: number, steady: boolean) {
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

export class TruckVoice {
  readonly rate: number
  /** The crank, degrees 0 to 720, from cylinder 1's firing. */
  angle = 0
  private seed = 0x1b873593
  private readonly noise = new Float32Array(NOISE + BLOCK)

  // Each cylinder: its phase after its own firing (with its lateness), its next mark, and what it was last given.
  private readonly phase = new Float64Array(6)
  private readonly mark = new Int32Array(6)
  private readonly late = new Float64Array(6)
  private readonly blow = new Float64Array(6)
  private readonly bang = new Float64Array(6)
  private readonly bangLeft = new Int32Array(6)
  private readonly bark6 = new Float64Array(6)
  private readonly runner: Float32Array[]
  private readonly runnerAt = new Int32Array(6)

  // A block's sums over the cylinders.
  private readonly bank0 = new Float64Array(BLOCK)
  private readonly bank1 = new Float64Array(BLOCK)
  private readonly struck = new Float64Array(BLOCK)
  private readonly burnt = new Float64Array(BLOCK)
  private readonly push = new Float64Array(BLOCK)

  private readonly pipe: Waveguide
  private readonly bankLow0: Low
  private readonly bankLow1: Low
  private readonly turbine: Low
  private readonly deepWave: Low
  private readonly shake: Modes
  private readonly ring: Modes
  private readonly stir: Low
  private readonly stir2: Low
  private readonly shakeDc: Low
  private readonly gasDc: Low
  private readonly cut1: Low
  private readonly cut2: Low
  private readonly wander: Low
  private readonly gasNoise: Band
  private readonly pipeNoise: Band
  private readonly burnBand: Band
  private readonly burnHigh: Band
  private readonly rushBand: Band
  private readonly whistleNoise: Band
  private readonly flutterBand: Band
  private readonly fanBand: Band
  private readonly bedBand: Band
  private readonly bedLow: Band
  private readonly flapBand: Band
  private readonly starterBand: Band
  private readonly burnFade: number
  private burn = 0

  // What the ear hears of the engine's state, following it smoothly.
  private load = 0
  private fuel = 0
  private bark = 0
  private flap = 0
  private crankup = 0
  private whistle = 0
  private whistle2 = 0
  private gearPh = 0
  private fanPh = 0
  private starterPh = 0
  private flutterT = 9
  private flutterPh = 0
  private flutterA = 0
  private lastDump = 0
  private quiet = 0

  constructor(rate = 48000) {
    this.rate = rate
    const r = RECIPE
    for (let i = 0; i < NOISE; i++) this.noise[i] = this.random()
    this.noise.copyWithin(NOISE, 0, BLOCK)
    this.runner = FIRES.map((_, i) => new Float32Array(Math.max(1, Math.round(((0.32 + 0.16 * (i % 3) + (i >= 3 ? 0.35 * r.limp : 0)) / GAS) * rate))))
    const tubes: Tube[] = [
      { name: 'downpipe', length: 0.75, area: 1, lowpass: 0.9, gain: 0.99 },
      { name: 'pipe', length: 1.2, area: 1, lowpass: 0.9, gain: 0.99 },
      { name: 'silencer, first room', length: 0.55, area: r.silencer, lowpass: r.silencerPass, gain: 0.9 },
      { name: 'neck', length: 0.2, area: 1.1, lowpass: 0.8, gain: 0.98 },
      { name: 'silencer, second room', length: 0.4, area: r.silencer * 0.8, lowpass: r.silencerPass, gain: 0.9 },
      { name: 'tailpipe', length: 1.1, area: 1.15, lowpass: 0.92, gain: 0.995 },
    ]
    this.pipe = new Waveguide(tubes, GAS, rate, 0.55, -0.72)
    this.bankLow0 = new Low(1800, rate)
    this.bankLow1 = new Low(1800 - 900 * r.limp, rate)
    this.turbine = new Low(r.turbineHz, rate)
    // The pipe's mouth is small for the longest waves: they are weaker in the open than in the pipe.
    this.deepWave = new Low(150, rate)
    this.shake = new Modes(SHAKE, rate, true)
    this.ring = new Modes(RING.map(([hz, q, g]) => [hz, q, g * (hz < 700 ? 1 : (700 / hz) ** (0.3 / r.knockBright))] as const), rate, false)
    this.stir = new Low(45, rate)
    this.stir2 = new Low(45, rate)
    this.shakeDc = new Low(18, rate)
    this.gasDc = new Low(120, rate)
    this.cut1 = new Low(62, rate)
    this.cut2 = new Low(50, rate)
    this.wander = new Low(3, rate / BLOCK)
    this.gasNoise = new Band(0.7, rate)
    this.pipeNoise = new Band(0.8, rate)
    this.burnBand = new Band(0.5, rate, 1250)
    this.burnHigh = new Band(0.6, rate, 2700)
    this.rushBand = new Band(0.9, rate)
    this.whistleNoise = new Band(18, rate)
    this.flutterBand = new Band(1.1, rate)
    this.fanBand = new Band(0.6, rate, 420)
    this.bedBand = new Band(0.55, rate, 1150)
    this.bedLow = new Band(0.6, rate, 330)
    this.flapBand = new Band(1.4, rate, 850)
    this.starterBand = new Band(1.5, rate, 1500)
    // Burning goes on after the bang: a rush of noise through the same iron, dying over some 9 ms.
    this.burnFade = Math.exp(-1 / (0.009 * rate))
    this.seek(0)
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

  /** Puts the crank at `angle` without sounding what lies between. */
  private seek(angle: number) {
    this.angle = angle
    for (let c = 0; c < 6; c++) {
      const p = (this.phase[c] = wrap(angle - FIRES[c] - this.late[c]))
      let m = 0
      while (p >= MARKS[m]) m++
      this.mark[c] = m
    }
  }

  /** The next `n` samples of each part, into `out` (one array a part, in `STEMS`' order). */
  process(out: Float32Array[], n: number, p: TruckVoiceParams) {
    for (let at = 0; at < n; at += BLOCK) this.block(out, at, Math.min(BLOCK, n - at), p)
  }

  private block(out: Float32Array[], at: number, n: number, p: TruckVoiceParams) {
    const r = RECIPE, rate = this.rate, noise = this.noise
    // Stopped and silent: nothing to work out (and nothing left ringing in numbers too small to be quick).
    if (p.rpm < 1 && p.gears === 0 && p.stage === 0 && p.boost < 0.01) this.quiet += n
    else this.quiet = 0
    if (this.quiet > 2 * rate) {
      for (const o of out) o.fill(0, at, at + n)
      return
    }
    /** Follows `to` by `k` a sample (at the rate it was tuned at) over the block. */
    const follow = (now: number, to: number, k: number) => to + (now - to) * Math.exp((-k * n * TUNED) / rate)

    const rpm = Math.max(0, p.rpm), revs = rpm / 1800, boost = clamp01(p.boost)
    const load0 = this.load, load = (this.load = follow(load0, clamp01(p.load), 0.0005))
    // Fuel comes at once and leaves over a few firings: the ear hears a lift, not a switch.
    const fuel = (this.fuel = follow(this.fuel, p.burning ? 1 : 0, p.burning ? 0.002 : 0.00016))
    const bark = (this.bark = follow(this.bark, p.stage >= 2 ? (p.stage === 2 ? 0.6 : 1) : 0, 0.002))
    const flap0 = this.flap, flap = (this.flap = follow(flap0, p.stage >= 1 ? 1 : 0, 0.001))
    const crankup = (this.crankup = follow(this.crankup, p.starter ? 1 : 0, 0.0008))

    // The crank. In slow motion it keeps to the drawn one: a wide gap at a jump, a small one by turning a little faster or slower.
    let turn = (rpm * 6) / rate
    if (p.crank >= 0) {
      const off = wrap(p.crank - this.angle + 360) - 360
      if (Math.abs(off) > 60) this.seek(p.crank)
      else turn *= 1 + Math.max(-0.9, Math.min(0.9, off / 30))
    }
    this.angle += turn * n
    if (this.angle >= 720) this.angle -= 720

    this.cylinders(n, turn, revs, load, fuel, bark)
    const { bank0, bank1, struck, burnt, push } = this
    const [oExhaust, oRumble, oKnock, oTurbo, oAir, oRest] = out

    // Exhaust, rumble and knock.
    this.gasNoise.tune(700 + 900 * revs)
    this.pipeNoise.tune(480 + 500 * revs)
    let w0 = this.somewhere(), w1 = this.somewhere(), w2 = this.somewhere(), w3 = this.somewhere(), w4 = this.somewhere(), w5 = this.somewhere()
    const rumbleLevel = (r.level.rumble * 0.2) / Math.sqrt(r.drive), secondBank = 1 - 0.3 * r.limp
    for (let i = 0; i < n; i++) {
      const x = (i + 1) / n, flow = bank0[i] + bank1[i]
      const gas = this.turbine.step(this.bankLow0.step(bank0[i]) + secondBank * this.bankLow1.step(bank1[i]))
      const rough = this.gasNoise.step(noise[w0++]) * flow * 1.5
      // Eddies in the pipe: they spread each overtone a little, as in every recording of a real engine.
      const e = 13 * this.stir2.step(this.stir.step(noise[w1++]))
      const eddy = e < -2 ? -2 : e > 2 ? 2 : e
      const raw = this.pipe.step(gas + rough + 1e-12) * (1 + 0.3 * eddy), wave = raw - 0.72 * this.deepWave.step(raw)
      const ld = load0 + (load - load0) * x, shut = 1 - 0.4 * (flap0 + (flap - flap0) * x)
      oExhaust[at + i] = r.level.exhaust * shut * (10 * wave + 2.2 * this.pipeNoise.step(noise[w2++]) * (flow < 1.5 ? flow : 1.5) * (0.2 + 0.8 * ld))
      // Rumble, driven until its overtones carry it.
      let low = this.shake.step(push[i] - this.shakeDc.step(push[i]) + 1e-12)
      low -= this.cut1.step(low)
      low -= this.cut2.step(low)
      oRumble[at + i] = rumbleLevel * (1 + 0.14 * eddy) * Math.tanh(r.drive * (3 * low + 0.35 * (gas - this.gasDc.step(gas))))
      this.burn = this.burn * this.burnFade + burnt[i]
      const burn = this.burn
      oKnock[at + i] = r.level.knock * 0.019 * (
        this.ring.step(struck[i] + 0.055 * burn * noise[w3++] + 1e-12)
        + burn * (1.5 * this.burnBand.step(noise[w4++]) + r.knockBright * this.burnHigh.step(noise[w5++])))
    }
    this.turbo(oTurbo, at, n, p, boost, load)

    // The exhaust brake's flap.
    if (flap > 0.001) {
      const level = r.level.air * 0.05 * (0.4 + 0.6 * revs)
      w0 = this.somewhere()
      for (let i = 0; i < n; i++) oAir[at + i] = level * (flap0 + ((flap - flap0) * i) / n) * this.flapBand.step(noise[w0++])
    } else oAir.fill(0, at, at + n)

    // Valves, pumps, belts and gears: a bed under everything; the fan; the gears' whine; the starter.
    const turning = Math.min(1, rpm / 400), bed = r.level.rest * turning * (0.35 + 0.65 * revs), fan = r.level.rest * revs ** 2.2
    const whine = r.level.rest * p.gears * (0.2 + 0.8 * Math.max(load, bark)) * 0.0055
    const fanTurn = (TAU * rpm * FAN_RATIO * BLADES) / 60 / rate, gearTurn = (TAU * p.input * TEETH) / 60 / rate
    w0 = this.somewhere()
    w1 = this.somewhere()
    w2 = this.somewhere()
    for (let i = 0; i < n; i++) {
      this.fanPh += fanTurn
      oRest[at + i] = bed * (0.055 * this.bedBand.step(noise[w0++]) + 0.05 * this.bedLow.step(noise[w1++]))
        + fan * (0.05 * this.fanBand.step(noise[w2++]) + 0.005 * Math.sin(this.fanPh))
    }
    if (whine > 0) for (let i = 0; i < n; i++) {
      this.gearPh += gearTurn
      oRest[at + i] += whine * (Math.sin(this.gearPh) + 0.4 * Math.sin(2 * this.gearPh))
    }
    if (crankup > 0.001) {
      // The starter's pinion on the ring gear, labouring as each cylinder is squeezed.
      const mesh = (TAU * Math.max(40, rpm) * RING_TEETH) / 60 / rate
      w0 = this.somewhere()
      for (let i = 0; i < n; i++) {
        this.starterPh += mesh
        const s = this.starterPh, labour = 0.65 + 0.35 * Math.cos((3 * s) / RING_TEETH)
        oRest[at + i] += 0.05 * crankup * labour * (0.5 * Math.sin(s) + 0.35 * Math.sin(2 * s) + 0.2 * Math.sin(3 * s) + 0.5 * this.starterBand.step(noise[w0++]))
      }
    }
    if (this.fanPh > 1e4) this.fanPh %= TAU
    if (this.gearPh > 1e4) this.gearPh %= TAU
    if (this.starterPh > 1e6) this.starterPh %= TAU * RING_TEETH
  }

  /** What the six cylinders put into the pipes, the block and the frame over a block of samples. */
  private cylinders(n: number, turn: number, revs: number, load: number, fuel: number, bark: number) {
    const r = RECIPE, { bank0, bank1, struck, burnt, push, noise } = this
    bank0.fill(0, 0, n)
    bank1.fill(0, 0, n)
    struck.fill(0, 0, n)
    burnt.fill(0, 0, n)
    push.fill(0, 0, n)
    const white = this.somewhere()
    // Gas: what each cylinder lets out grows with the load and the revs.
    const gas = (0.07 + fuel * (0.13 + 0.8 * load ** 0.85)) * (0.55 + 0.45 * Math.min(1.3, revs))
    // Knock: a diesel's first burning is a bang whatever the load; more fuel does not make it much harder.
    const hit = 0.04 + fuel * (0.5 + (r.knockLoad - 0.3) * load)
    // The engine brake lets the squeezed air out just before the top: sharp, and in every cylinder.
    const release = bark * (0.75 + 0.25 * revs)
    const thrust = 0.12 + 0.75 * bark + fuel * (0.23 + 0.65 * load)
    for (let c = 0; c < 6; c++) {
      const bank = c < 3 ? bank0 : bank1, line = this.runner[c], long = line.length, strength = STRENGTH[c]
      let ph = this.phase[c], m = this.mark[c], k = this.runnerAt[c], left = this.bangLeft[c]
      let blow = this.blow[c], out = this.bark6[c], bang = this.bang[c]
      for (let i = 0; i < n; i++) {
        ph += turn
        if (ph >= 720) {
          ph -= 720
          m = 0
        }
        if (ph >= MARKS[m]) {
          if (m === 0) {
            bang = hit * strength * (1 + 1.2 * r.jitter * this.random())
            left = Math.floor(this.rate * (0.00055 - 0.00012 * TONE[c]))
            burnt[i] += bang
          } else if (m === 1) blow = gas * strength * (1 + r.jitter * this.random())
          else if (m === 2) {
            // No two firings come at quite the same angle: without this the overtones are as pure as an organ's.
            const was = this.late[c]
            this.late[c] = 16 * r.jitter * (this.random() + this.random())
            ph += was - this.late[c]
          } else out = release * strength * (1 + 0.6 * r.jitter * this.random())
          m++
        }
        let q = 0
        if (ph < 26) {
          const s = Math.sin((Math.PI * ph) / 26)
          push[i] += thrust * strength * s * s
          if (out > 0.001) q = 1.5 * out * (1 - (ph + 5) / 31) ** 3
        } else if (ph >= 128 && ph < 360) {
          const a = ph - 128
          if (a < r.blowdown) {
            const u = a / r.blowdown, v = 1 - (u - 0.07) / 0.93
            q = blow * (u < 0.07 ? u / 0.07 : v * v * Math.exp(-2.4 * (u - 0.07)))
          }
          // The piston then pushes the rest out.
          if (a > 40) {
            const s = Math.sin((Math.PI * (a - 40)) / 192)
            q += 0.16 * blow * s * s
          }
        } else if (ph >= 712 && m === 4 && out > 0.001) {
          const b = ph - 712
          q = 1.5 * out * (b < 3 ? b / 3 : (1 - (b - 3) / 31) ** 3)
        }
        bank[i] += line[k]
        line[k] = q
        if (++k === long) k = 0
        if (left > 0) {
          left--
          struck[i] += 0.62 * bang * (0.55 + 0.45 * noise[white + i])
        }
      }
      this.phase[c] = ph
      this.mark[c] = m
      this.runnerAt[c] = k
      this.bangLeft[c] = left
      this.blow[c] = blow
      this.bark6[c] = out
      this.bang[c] = bang
    }
  }

  private turbo(out: Float32Array, at: number, n: number, p: TruckVoiceParams, boost: number, load: number) {
    const r = RECIPE, noise = this.noise, rate = this.rate
    if (p.dump > 0 && this.lastDump === 0) {
      this.flutterT = 0
      this.flutterPh = 0
      this.flutterA = r.flutter * (0.35 + 0.65 * p.dump)
    }
    this.lastDump = p.dump
    // The shaft's turns a second, wandering a little.
    const spin = Math.sqrt(boost), hz = 950 + 2700 * spin
    const step = (TAU * hz * (1 + 0.0064 * this.wander.step(this.random()))) / rate
    const blow = boost ** 1.2 * (0.35 + 0.65 * load), level = r.level.turbo
    if (blow > 1e-4) {
      this.whistleNoise.tune(hz)
      this.rushBand.tune(1500 + 2200 * spin)
      let w0 = this.somewhere(), w1 = this.somewhere()
      const tone = level * r.whistle * blow, rush = level * 0.06 * blow
      for (let i = 0; i < n; i++) {
        this.whistle += step
        this.whistle2 += step * 1.503
        out[at + i] = tone * (0.011 * Math.sin(this.whistle) + 0.004 * Math.sin(this.whistle2) + 0.02 * this.whistleNoise.step(noise[w0++])) + rush * this.rushBand.step(noise[w1++])
      }
      if (this.whistle > 1e4) this.whistle %= TAU
      if (this.whistle2 > 1e4) this.whistle2 %= TAU
    } else out.fill(0, at, at + n)
    if (this.flutterT < 0.9) {
      let w = this.somewhere()
      this.flutterBand.tune(1500 - 700 * this.flutterT)
      for (let i = 0; i < n; i++) {
        const t = this.flutterT
        this.flutterPh += (TAU * (24 - 13 * t)) / rate
        const beat = (0.5 - 0.5 * Math.cos(this.flutterPh)) ** 1.5
        out[at + i] += level * 0.2 * this.flutterA * beat * Math.exp(-3.4 * t) * Math.min(1, t * 60) * this.flutterBand.step(noise[w++])
        this.flutterT += 1 / rate
      }
    }
  }
}
