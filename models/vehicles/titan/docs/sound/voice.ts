/**
 * Candidate voices for the Titan's V6 (TRUCK_REVAMP.md 4.8, way C), for the listening test only: the game plays none of this.
 * Worked out from the crank, sample by sample, with no audio API, so it runs in node (measuring) and in the page.
 *
 * - **Exhaust:** each cylinder's blowdown down its own runner into its bank's manifold, the two banks into the turbine at the
 *   V6's uneven 90° and 150°, then the silencer and the tailpipe (the A1's `Waveguide`).
 * - **Rumble:** the block and frame shaken by each firing (30 to 300 Hz), driven into gentle overdrive: its overtones let a small
 *   speaker give the low note it cannot play.
 * - **Knock:** diesel combustion ringing the block's own notes, each cylinder a little different, harder at idle than its load.
 * - **Turbo:** the shaft's whistle, the rush of air, and the flutter as the accelerator lifts.
 * - **Rest:** fan, gears and road, with the clunks; **air** is the hisses, from short real recordings.
 */

import { Waveguide, type Tube } from '../../../aster-a1/src/sim/engineVoice.ts'
import { CYLINDERS } from '../../src/sim/crank.ts'
import type { Track } from './track.ts'

export const STEMS = ['exhaust', 'rumble', 'knock', 'turbo', 'air', 'rest'] as const
export type Stem = (typeof STEMS)[number]
export type Place = 'outside' | 'cab'

export interface Recipe {
  id: string
  name: string
  what: string
  /** Levels of the stems. */
  level: Record<Stem, number>
  /** Blowdown window, crank degrees (shorter is sharper), and the turbine's smoothing, Hz. */
  blowdown: number
  turbineHz: number
  /** The silencer's cross-section against the pipe's (bigger is quieter and smoother) and what it lets through, 0 to 1. */
  silencer: number
  silencerPass: number
  /** How far the left bank differs from the right, 0 to 1: the V6's limp. */
  limp: number
  /** The rumble's overdrive. */
  drive: number
  /** Knock: the share kept at full load, and how bright. */
  knockLoad: number
  knockBright: number
  whistle: number
  flutter: number
  /** How much each firing differs from the last. */
  jitter: number
}

export const RECIPES: Recipe[] = [
  {
    id: 'worker', name: 'B. Working truck', what: 'Balanced: a firm beat, some knock, the turbo in the background',
    level: { exhaust: 1, rumble: 1, knock: 1, turbo: 1, air: 1, rest: 1 },
    blowdown: 95, turbineHz: 1100, silencer: 5, silencerPass: 0.4, limp: 0.5, drive: 1.6, knockLoad: 0.75, knockBright: 0.8, whistle: 1, flutter: 1, jitter: 0.1,
  },
  {
    id: 'deep', name: 'C. Deep and calm', what: 'A modern, well silenced truck: mostly weight, soft knock',
    level: { exhaust: 0.8, rumble: 1.7, knock: 0.5, turbo: 0.6, air: 0.9, rest: 1 },
    blowdown: 125, turbineHz: 650, silencer: 8, silencerPass: 0.25, limp: 0.35, drive: 2.2, knockLoad: 0.9, knockBright: 0.45, whistle: 0.6, flutter: 0.5, jitter: 0.07,
  },
  {
    id: 'raw', name: 'D. Open and raw', what: 'An older truck: barking exhaust, hard clatter, a turbo you hear',
    level: { exhaust: 1.35, rumble: 0.8, knock: 1.5, turbo: 1.9, air: 1.2, rest: 1 },
    blowdown: 62, turbineHz: 2300, silencer: 2.4, silencerPass: 0.7, limp: 0.85, drive: 1.3, knockLoad: 0.65, knockBright: 1.25, whistle: 1.5, flutter: 1.6, jitter: 0.14,
  },
]

/** Short recordings, mono, at the voice's rate. */
export interface Samples { release: Float32Array; purge: Float32Array; puff: Float32Array; clunk: Float32Array }

/** Everything summed, times this, leaves room for the loudest moment. */
export const LEVEL = 0.55

const TAU = Math.PI * 2
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

/** A two-pole resonance. Struck (`steady` false), an impulse of 1 rings at about `gain`; driven steadily at its note, it answers with `gain`. */
class Mode {
  private y1 = 0
  private y2 = 0
  private readonly a1: number
  private readonly a2: number
  private readonly b: number
  constructor(hz: number, q: number, gain: number, rate: number, steady = false) {
    const w = (TAU * hz) / rate, r = Math.exp(-w / (2 * q))
    this.a1 = 2 * r * Math.cos(w)
    this.a2 = -r * r
    this.b = gain * Math.sin(w) * (steady ? 2 * (1 - r) : 1)
  }
  step(x: number) {
    const y = this.b * x + this.a1 * this.y1 + this.a2 * this.y2
    this.y2 = this.y1
    this.y1 = y
    return y
  }
}

/** One-pole lowpass. */
class Low {
  y = 0
  private readonly k: number
  constructor(hz: number, rate: number) { this.k = 1 - Math.exp((-TAU * hz) / rate) }
  step(x: number) { return (this.y += this.k * (x - this.y)) }
}

/** Band-passed noise and the like: a state-variable filter, its middle movable. */
class Band {
  private l = 0
  private b = 0
  private readonly q: number
  private readonly rate: number
  constructor(q: number, rate: number) {
    this.q = q
    this.rate = rate
  }
  step(x: number, hz: number) {
    const f = 2 * Math.sin((Math.PI * Math.min(hz, this.rate / 6.5)) / this.rate)
    this.l += f * this.b
    const h = x - this.l - this.b / this.q
    this.b += f * h
    return this.b
  }
}

class Line {
  private readonly buf: Float32Array
  private i = 0
  constructor(n: number) { this.buf = new Float32Array(Math.max(1, Math.round(n))) }
  step(x: number) {
    const y = this.buf[this.i]
    this.buf[this.i] = x
    this.i = this.i + 1 === this.buf.length ? 0 : this.i + 1
    return y
  }
}

const wrap = (a: number) => ((a % 720) + 720) % 720
const crossed = (a: number, b: number, mark: number) => (b >= a ? mark > a && mark <= b : mark > a || mark <= b)
const DEG = 180 / Math.PI
/** Each cylinder's firing angle, and its own fixed strength and tone (no two injectors are the same). */
const FIRES = CYLINDERS.map((c) => c.fires * DEG)
const STRENGTH = [1, 0.93, 1.06, 0.97, 1.08, 0.9]
const TONE = [0.1, -0.25, 0.3, -0.1, 0.2, -0.3]

/** Teeth in mesh at the gearbox's input for the whine, and the fan's blades and gearing. */
const TEETH = 27, BLADES = 9, FAN_RATIO = 1.1

/** Renders a moment: each stem apart, before the place it is heard from. */
export function renderStems(track: Track, r: Recipe, samples: Samples, rate = 48000): Record<Stem, Float32Array> {
  const frames = track.rpm.length, n = Math.floor((frames / track.rate) * rate)
  const out = Object.fromEntries(STEMS.map((s) => [s, new Float32Array(n)])) as Record<Stem, Float32Array>
  let seed = 0x1b873593
  const rnd = () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 2147483648 - 1
  }
  const C = 520 // sound in the exhaust gas, m/s
  const runners = FIRES.map((_, i) => new Line(((0.32 + 0.16 * (i % 3) + (i >= 3 ? 0.35 * r.limp : 0)) / C) * rate))
  const bankLow = [new Low(1800, rate), new Low(1800 - 900 * r.limp, rate)]
  const turbine = new Low(r.turbineHz, rate)
  const tubes: Tube[] = [
    { name: 'downpipe', length: 0.75, area: 1, lowpass: 0.9, gain: 0.99 },
    { name: 'pipe', length: 1.2, area: 1, lowpass: 0.9, gain: 0.99 },
    { name: 'silencer, first room', length: 0.55, area: r.silencer, lowpass: r.silencerPass, gain: 0.9 },
    { name: 'neck', length: 0.2, area: 1.1, lowpass: 0.8, gain: 0.98 },
    { name: 'silencer, second room', length: 0.4, area: r.silencer * 0.8, lowpass: r.silencerPass, gain: 0.9 },
    { name: 'tailpipe', length: 1.1, area: 1.15, lowpass: 0.92, gain: 0.995 },
  ]
  const pipe = new Waveguide(tubes, C, rate, 0.55, -0.72)
  const gasNoise = new Band(0.7, rate), pipeNoise = new Band(0.8, rate)
  // The frame and block shaken as a whole; and the block's own ringing.
  const shake = ([[38, 2, 0.16], [62, 2.2, 0.25], [96, 1.8, 1.2], [142, 1.8, 1.3], [196, 2, 1.7], [268, 2.5, 2.1], [360, 3, 1.9]] as const).map(([hz, q, g]) => new Mode(hz, q, g, rate, true))
  const bright = (hz: number) => (hz < 700 ? 1 : (700 / hz) ** (0.3 / r.knockBright))
  const ring = ([[215, 5, 0.55], [345, 7, 0.55], [462, 8, 0.65], [592, 9, 1.1], [785, 9, 0.95], [1040, 10, 0.8], [1420, 11, 0.75], [1950, 12, 0.7], [2700, 12, 0.6], [3600, 12, 0.5], [4800, 10, 0.35]] as const)
    .map(([hz, q, g]) => new Mode(hz, q, g * bright(hz), rate))
  // Burning goes on after the bang: a rush of noise through the same iron, dying over some 9 ms.
  let burn = 0
  const burnFade = Math.exp(-1 / (0.009 * rate)), burnBand = new Band(0.5, rate), burnHigh = new Band(0.6, rate), stir = new Low(45, rate), stir2 = new Low(45, rate)
  const S = new Float32Array(6), K = new Float32Array(6), kLeft = new Float32Array(6), B = new Float32Array(6), late = new Float32Array(6)
  const shakeDc = new Low(18, rate), gasDc = new Low(120, rate), cut1 = new Low(62, rate), cut2 = new Low(50, rate), rushBand = new Band(0.9, rate), whistleNoise = new Band(18, rate), flutterBand = new Band(1.1, rate)
  const fanBand = new Band(0.6, rate), bedBand = new Band(0.55, rate), bedLow = new Band(0.6, rate), roadLow = new Low(160, rate), roadLow2 = new Low(160, rate), flapBand = new Band(1.4, rate)
  const deepWave = new Low(150, rate), wander = new Low(3, rate)
  let angle = 0, whistle = 0, whistle2 = 0, gearPh = 0, fanPh = 0, flutterT = 9, flutterPh = 0, flutterA = 0, loadS = 0, bark = 0, flap = 0, fuel = 0
  // The mechanisms.
  const play = (into: Float32Array, s: Float32Array, at: number, level: number, speed = 1) => {
    const len = Math.floor(s.length / speed)
    for (let i = 0; i < len && at + i < n; i++) {
      const p = i * speed, k = Math.floor(p)
      into[at + i] += level * (s[k] + (p - k) * ((s[k + 1] ?? 0) - s[k]))
    }
  }
  const dumps: number[] = []
  for (const [f, e] of track.events) {
    const at = Math.floor((f / track.rate) * rate)
    if (e.purge) play(out.air, samples.purge, at, 0.5)
    if (e.springOff) play(out.air, samples.release, at, 0.75, 0.94)
    if (e.springOn) play(out.air, samples.release, at, 0.9, 0.8)
    if (e.release > 0.02) play(out.air, samples.release, at, Math.min(0.5, 0.1 + 0.05 * e.release), 1.25)
    if (e.range) play(out.air, samples.puff, at, 0.5, 0.9)
    if (e.split) play(out.air, samples.puff, at, 0.35, 1.25)
    if (e.collarIn) play(out.rest, samples.clunk, at, 0.55, 0.62)
    if (e.collarOut) play(out.rest, samples.clunk, at, 0.18, 1.1)
    if (e.springOff || e.springOn) play(out.rest, samples.clunk, at + Math.floor(0.05 * rate), 0.35, 0.5)
    if (e.knocks) play(out.rest, samples.clunk, at, 0.3, 1.6)
    if (e.dump) dumps.push(at)
  }
  const per = rate / track.rate
  let nextDump = 0
  for (let i = 0; i < n; i++) {
    const p = i / per, k = Math.min(frames - 1, Math.floor(p)), m = Math.min(frames - 1, k + 1), x = p - k
    const at = (a: number[]) => a[k] + (a[m] - a[k]) * x
    const rpm = at(track.rpm), revs = rpm / 1800, boost = clamp01(at(track.boost) / 2.4), speed = Math.abs(at(track.speed))
    loadS += 0.0005 * (clamp01(at(track.combustion) / 2300) - loadS)
    const load = loadS, burning = track.combustion[k] > 0
    // Fuel comes at once and leaves over a few firings: the ear hears a lift, not a switch.
    fuel += (burning ? 0.002 : 0.00016) * ((burning ? 1 : 0) - fuel)
    const stage = track.brakeTorque[k] > 1 ? track.stalk[k] : 0
    bark += 0.002 * ((stage >= 2 ? (stage === 2 ? 0.6 : 1) : 0) - bark)
    flap += 0.001 * ((stage >= 1 ? 1 : 0) - flap)
    const before = angle
    angle += (rpm * 6) / rate
    if (angle >= 720) angle -= 720
    const white = rnd()
    // Gas: what each cylinder lets out grows with the load and the revs.
    let banks0 = 0, banks1 = 0, knockIn = 0, push = 0, flow = 0
    for (let c = 0; c < 6; c++) {
      // No two firings come at quite the same angle: without this the overtones are as pure as an organ's.
      if (crossed(before, angle, wrap(FIRES[c] + 420))) late[c] = 16 * r.jitter * (rnd() + rnd())
      const fire = FIRES[c] + late[c]
      if (crossed(before, angle, wrap(fire + 128))) {
        S[c] = (0.07 + fuel * (0.13 + 0.8 * load ** 0.85)) * (0.55 + 0.45 * Math.min(1.3, revs)) * STRENGTH[c] * (1 + r.jitter * rnd())
      }
      if (crossed(before, angle, wrap(fire + 3))) {
        // Knock: a diesel's first burning is a bang whatever the load; more fuel does not make it much harder.
        K[c] = (0.04 + fuel * (0.5 + (r.knockLoad - 0.3) * load)) * STRENGTH[c] * (1 + 1.2 * r.jitter * rnd())
        kLeft[c] = Math.floor(rate * (0.00055 - 0.00012 * TONE[c]))
        burn = Math.max(burn, 0) + K[c]
      }
      // The engine brake lets the squeezed air out just before the top: sharp, and in every cylinder.
      if (crossed(before, angle, wrap(fire - 8))) B[c] = bark * (0.75 + 0.25 * revs) * STRENGTH[c] * (1 + 0.6 * r.jitter * rnd())
      const a = wrap(angle - fire - 128)
      let q = 0
      if (a < r.blowdown) {
        const u = a / r.blowdown
        q = S[c] * (u < 0.07 ? u / 0.07 : (1 - (u - 0.07) / 0.93) ** 2 * Math.exp(-2.4 * (u - 0.07)))
      }
      // The piston then pushes the rest out.
      if (a > 40 && a < 232) q += 0.16 * S[c] * Math.sin((Math.PI * (a - 40)) / 192) ** 2
      const b = wrap(angle - fire + 8)
      if (b < 34 && B[c] > 0.001) q += 1.5 * B[c] * (b < 3 ? b / 3 : (1 - (b - 3) / 31) ** 3)
      const g = runners[c].step(q)
      if (c < 3) banks0 += g
      else banks1 += g
      flow += g
      if (kLeft[c] > 0) {
        kLeft[c]--
        knockIn += 0.62 * K[c] * (0.55 + 0.45 * white)
      }
      const w = wrap(angle - fire)
      if (w < 26) push += (0.12 + 0.75 * bark + fuel * (0.23 + 0.65 * load)) * STRENGTH[c] * Math.sin((Math.PI * w) / 26) ** 2
    }
    const gas = turbine.step(bankLow[0].step(banks0) + (1 - 0.3 * r.limp) * bankLow[1].step(banks1))
    const rough = gasNoise.step(white, 700 + 900 * revs) * flow * 1.5
    // Eddies in the pipe: they spread each overtone a little, as in every recording of a real engine.
    const eddy = Math.max(-2, Math.min(2, 13 * stir2.step(stir.step(rnd()))))
    const shut = 1 - 0.4 * flap
    // The pipe's mouth is small for the longest waves: they are weaker in the open than in the pipe.
    const raw = pipe.step(gas + rough) * (1 + 0.3 * eddy), wave = raw - 0.72 * deepWave.step(raw)
    out.exhaust[i] += r.level.exhaust * shut * (10 * wave + 2.2 * pipeNoise.step(rnd(), 480 + 500 * revs) * Math.min(1.5, flow) * (0.2 + 0.8 * load))
    // Rumble, driven until its overtones carry it.
    const shove = push - shakeDc.step(push)
    let low = 0
    for (const s of shake) low += s.step(shove)
    low -= cut1.step(low)
    low -= cut2.step(low)
    out.rumble[i] += (r.level.rumble * 0.2 * (1 + 0.14 * eddy) * Math.tanh(r.drive * (3 * low + 0.35 * (gas - gasDc.step(gas))))) / Math.sqrt(r.drive)
    let kn = 0
    burn *= burnFade
    for (const s of ring) kn += s.step(knockIn + 0.055 * burn * rnd())
    kn += burn * (1.5 * burnBand.step(rnd(), 1250) + r.knockBright * burnHigh.step(rnd(), 2700))
    out.knock[i] += r.level.knock * 0.019 * kn
    // Turbo: the shaft's turns a second, wandering a little.
    const spin = Math.sqrt(boost), wob = 1 + 0.012 * wander.step(rnd()) * 6
    whistle += (TAU * (950 + 2700 * spin) * wob) / rate
    whistle2 += (TAU * (950 + 2700 * spin) * 1.503 * wob) / rate
    const blow = boost ** 1.2 * (0.35 + 0.65 * load)
    let tu = r.whistle * blow * (0.011 * Math.sin(whistle) + 0.004 * Math.sin(whistle2) + 0.02 * whistleNoise.step(rnd(), 950 + 2700 * spin))
    tu += 0.06 * blow * rushBand.step(rnd(), 1500 + 2200 * spin)
    if (nextDump < dumps.length && i >= dumps[nextDump]) {
      nextDump++
      flutterT = 0
      flutterPh = 0
      flutterA = r.flutter * (0.35 + 0.65 * boost)
    }
    if (flutterT < 0.9) {
      flutterPh += (TAU * (24 - 13 * flutterT)) / rate
      const beat = (0.5 - 0.5 * Math.cos(flutterPh)) ** 1.5
      tu += 0.2 * flutterA * beat * Math.exp(-3.4 * flutterT) * Math.min(1, flutterT * 60) * flutterBand.step(rnd(), 1500 - 700 * flutterT)
      flutterT += 1 / rate
    }
    out.turbo[i] += r.level.turbo * tu
    out.air[i] += r.level.air * flap * 0.05 * flapBand.step(rnd(), 850) * (0.4 + 0.6 * revs)
    // Fan, gears, road.
    fanPh += (TAU * rpm * FAN_RATIO * BLADES) / 60 / rate
    gearPh += (TAU * at(track.input) * TEETH) / 60 / rate
    const inGear = track.gear[k] === 'N' ? 0 : 1
    out.rest[i] += r.level.rest * (
      // Valves, pumps, belts and gears: a bed under everything.
      (0.35 + 0.65 * revs) * (0.055 * bedBand.step(rnd(), 1150) + 0.05 * bedLow.step(rnd(), 330))
      + revs ** 2.2 * (0.05 * fanBand.step(rnd(), 420) + 0.005 * Math.sin(fanPh))
      + inGear * (0.2 + 0.8 * Math.max(load, bark)) * 0.0055 * Math.min(1, speed / 3) * (Math.sin(gearPh) + 0.4 * Math.sin(2 * gearPh))
      + 1.5 * Math.min(1, speed / 25) * roadLow2.step(roadLow.step(rnd()))
    )
  }
  return out
}

/** Echoes, s and level: the ground and the yard outside; the cab's own walls. */
const ECHO: Record<Place, [number, number, number][]> = {
  outside: [[0.0052, 0.36, 0.3], [0.0127, 0.16, 0.24], [0.0213, 0.2, 0.13], [0.0371, 0.09, 0.13], [0.0533, 0.1, 0.06]],
  cab: [[0.0008, 0.22, 0.12], [0.0013, 0.1, 0.2], [0.0067, 0.26, 0.2], [0.0098, 0.16, 0.22]],
}
/** How much of each stem reaches the place, and where it sits, −1 left to 1 right. */
const HEAR: Record<Place, Record<Stem, [number, number]>> = {
  outside: { exhaust: [1, -0.35], rumble: [0.85, -0.05], knock: [0.8, 0.25], turbo: [0.8, 0.2], air: [0.9, -0.15], rest: [0.9, 0] },
  cab: { exhaust: [0.42, -0.4], rumble: [0.85, 0], knock: [0.8, 0], turbo: [0.8, 0.15], air: [0.65, -0.3], rest: [1.25, 0] },
}

/** A stem as heard from a place, in stereo. */
export function placeStem(x: Float32Array, stem: Stem, place: Place, rate = 48000): [Float32Array, Float32Array] {
  const n = x.length, L = new Float32Array(n), R = new Float32Array(n)
  const [gain, pan] = HEAR[place][stem]
  const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2, gr = gain * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2
  const y = new Float32Array(n)
  if (place === 'cab') {
    // Through the cab's walls: the highs go, and the box booms.
    const a = new Low(2600, rate), b = new Low(5200, rate), booms = [new Mode(74, 3, 1, rate, true), new Mode(118, 4, 1, rate, true), new Mode(171, 4, 1, rate, true)]
    for (let i = 0; i < n; i++) {
      let v = 0.75 * a.step(b.step(x[i])) + 0.16 * x[i]
      if (stem === 'exhaust' || stem === 'rumble') for (const m of booms) v += 0.17 * m.step(x[i])
      y[i] = v
    }
  } else {
    const a = new Low(9000, rate)
    for (let i = 0; i < n; i++) y[i] = a.step(x[i])
  }
  const soft = new Low(place === 'cab' ? 1800 : 3800, rate)
  const dull = new Float32Array(n)
  for (let i = 0; i < n; i++) dull[i] = soft.step(y[i])
  const taps = ECHO[place].map(([s, l, r]) => [Math.round(s * rate), l * gain, r * gain])
  for (let i = 0; i < n; i++) {
    let l = gl * y[i], r = gr * y[i]
    for (const [d, a, b] of taps) if (i >= d) {
      l += a * dull[i - d]
      r += b * dull[i - d]
    }
    L[i] = l
    R[i] = r
  }
  return [L, R]
}
