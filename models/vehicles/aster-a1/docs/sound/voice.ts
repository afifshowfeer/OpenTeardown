/**
 * Candidate voices for the Aster A1's inline three, for the listening test only: the game plays none of this. The way the user
 * chose for the Titan: the engine worked out from its crank, sample by sample, with short real recordings around it. No audio
 * API, so it runs in node (measuring) and in the page.
 *
 * Today's voice puts nearly all of its energy in one band at the firing note (75 Hz at 3,000 rpm): a hum, and one that a phone
 * cannot play. A real one-litre three (README.md) spreads it from 160 to 2,500 Hz. So here:
 *
 * - **Exhaust:** sharp blowdowns down three unequal runners, the converter, the silencers and the tailpipe (the game's own
 *   `Waveguide`), with the gas's own roughness; the overrun's crackle.
 * - **Weight:** the block and the body shaken by each firing (45 to 330 Hz), gently overdriven, so its overtones carry the low
 *   note on a small speaker.
 * - **Intake:** the gulps at the throttle ringing the duct and airbox, loud only with the accelerator down.
 * - **Mechanical:** injectors, tappets, chain and pumps: most of what a small petrol engine is at idle.
 * - **Tyres:** road, wind, gravel, and squeal from real recordings.
 * - **Rest:** the starter and the gear lever, from real recordings, and the gears' whine.
 */

import { ENGINE_ACOUSTICS, Waveguide, type Tube } from '../../src/sim/engineVoice.ts'
import type { Track } from './track.ts'

export const STEMS = ['exhaust', 'weight', 'intake', 'mech', 'tyres', 'rest'] as const
export type Stem = (typeof STEMS)[number]
export type Place = 'outside' | 'cab'

export interface Recipe {
  id: string
  name: string
  what: string
  /** Levels of the stems. */
  level: Record<Stem, number>
  /** Blowdown window, crank degrees (shorter is sharper), and the converter's smoothing, Hz. */
  blowdown: number
  converterHz: number
  /** The rear silencer's cross-section against the pipe's (bigger is quieter and smoother), and what it lets through, 0 to 1. */
  silencer: number
  silencerPass: number
  /** How far the three cylinders differ, 0 to 1: the half orders, a three's thrum. */
  thrum: number
  /** Overdrive of the weight, and of the exhaust. */
  drive: number
  rasp: number
  /** The intake's brightness, 0 to 1. */
  honk: number
  /** Crackle as the accelerator lifts at high revs, 0 to 1. */
  crackle: number
  /** How much each firing differs from the last. */
  jitter: number
}

export const RECIPES: Recipe[] = [
  {
    id: 'real', name: 'B. Everyday three', what: 'Like a real one-litre city car: a light thrum, ticking at idle, busy when pushed',
    level: { exhaust: 1, weight: 1, intake: 1, mech: 1, tyres: 1, rest: 1 },
    blowdown: 78, converterHz: 1500, silencer: 4.5, silencerPass: 0.42, thrum: 0.5, drive: 1.7, rasp: 0.5, honk: 0.5, crackle: 0, jitter: 0.09,
  },
  {
    id: 'smooth', name: 'C. Smooth and deep', what: 'A newer, better insulated car: round and low, little ticking',
    level: { exhaust: 0.9, weight: 1.45, intake: 0.6, mech: 0.75, tyres: 0.85, rest: 0.9 },
    blowdown: 105, converterHz: 850, silencer: 7, silencerPass: 0.28, thrum: 0.3, drive: 2.2, rasp: 0.2, honk: 0.25, crackle: 0, jitter: 0.06,
  },
  {
    id: 'sport', name: 'D. Warm hatch', what: 'A sports exhaust and an open air filter: a growl that hardens, crackle off the pedal',
    level: { exhaust: 1.5, weight: 1, intake: 1.7, mech: 0.8, tyres: 1, rest: 1 },
    blowdown: 60, converterHz: 2800, silencer: 2.6, silencerPass: 0.68, thrum: 0.85, drive: 1.9, rasp: 1.1, honk: 0.9, crackle: 1, jitter: 0.12,
  },
]

/** Short recordings, mono, at 48 kHz (README.md). */
export type SampleName = 'starter' | 'squealA' | 'squealB' | 'gearIn' | 'gearIn2' | 'gearOut'
export type Samples = Record<SampleName, Float32Array>

/** Everything summed, times this, leaves room for the loudest moment. */
export const LEVEL = 0.5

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

/** Noise through a band whose middle moves (a state-variable filter). */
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
/** The game's own firing angles (docs/ENGINE_RIG.md: 1-3-2, every 240°), and each cylinder's fixed strength. */
const FIRES = ENGINE_ACOUSTICS.firing
const UNEVEN = [0, -0.16, 0.13]
/** Valve closings in a cycle, crank degrees after firing: exhaust and intake, two valves each. */
const CLOSES = [370, 376, 590, 597]
/** Teeth in mesh at the gearbox input, by gear; the timing chain's sprocket on the crank. */
const TEETH: Record<string, number> = { R: 13, 1: 13, 2: 19, 3: 25, 4: 31, 5: 35 }
const CHAIN = 21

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
  const C = ENGINE_ACOUSTICS.exhaustC
  const strength = UNEVEN.map((u) => 1 + u * r.thrum * 2)
  const runners = FIRES.map((_, c) => new Line(((0.34 + [0, 0.3, 0.13][c] * r.thrum) / C) * rate))
  const converter = new Low(r.converterHz, rate), converter2 = new Low(r.converterHz * 1.8, rate)
  const tubes: Tube[] = [
    { name: 'front pipe', length: 1.1, area: 1, lowpass: 0.93, gain: 0.99 },
    { name: 'centre resonator', length: 0.38, area: 1.7, lowpass: 0.75, gain: 0.96 },
    { name: 'mid pipe', length: 0.8, area: 1, lowpass: 0.93, gain: 0.99 },
    { name: 'rear silencer', length: 0.45, area: r.silencer, lowpass: r.silencerPass, gain: 0.92 },
    { name: 'tailpipe', length: 0.32, area: 1.1, lowpass: 0.95, gain: 0.995 },
  ]
  const pipe = new Waveguide(tubes, C, rate, 0.5, -0.7)
  const roughBand = new Band(0.7, rate), pipeBand = new Band(0.8, rate), popBand = new Band(0.9, rate)
  const deepWave = new Low(125, rate), gasDc = new Low(120, rate), raspDc = new Low(30, rate)
  // The block on its mounts and the body panels, driven steadily.
  const shake = ([[52, 1.6, 0.12], [84, 1.7, 0.5], [128, 1.8, 1.2], [182, 2, 1.5], [246, 2.2, 1.6], [330, 2.6, 1.5]] as const).map(([hz, q, g]) => new Mode(hz, q, g, rate, true))
  const shakeDc = new Low(18, rate), cut = new Low(85, rate), cut2 = new Low(85, rate)
  // The duct and the airbox.
  const duct = ([[165, 3, 0.9], [298, 4, 1], [455, 5, 0.95], [690, 6, 0.75], [1040, 7, 0.5], [1500, 7, 0.32]] as const)
    .map(([hz, q, g], i) => new Mode(hz, q, g * (i < 2 ? 1 : 0.45 + 0.9 * r.honk), rate, true))
  const suckDc = new Low(60, rate), rush = new Band(0.6, rate)
  // Iron and aluminium, struck by firings, tappets and injectors.
  const block = ([[430, 6, 0.5], [820, 8, 0.75], [1230, 9, 0.8], [1650, 10, 0.7], [2300, 11, 0.55], [2900, 11, 0.45]] as const).map(([hz, q, g]) => new Mode(hz, q, g, rate))
  const tick = ([[1900, 7, 0.5], [3300, 8, 0.6], [4700, 8, 0.5], [6800, 7, 0.32]] as const).map(([hz, q, g]) => new Mode(hz, q, g, rate))
  const bed1 = new Band(0.5, rate), bed2 = new Band(0.6, rate), bed3 = new Band(0.55, rate)
  const stir = new Low(40, rate), stir2 = new Low(40, rate), wander = new Low(3, rate)
  const roadLow = new Low(210, rate), roadLow2 = new Low(210, rate), roadDeep = new Low(75, rate), roadHiss = new Band(0.7, rate), windBand = new Band(0.4, rate), windLow = new Low(300, rate)
  const crunchBand = new Band(0.6, rate), crunchLow = new Band(0.7, rate), stone = ([[1500, 6, 0.6], [2700, 8, 0.8], [4300, 9, 0.6]] as const).map(([hz, q, g]) => new Mode(hz, q, g, rate))
  const arch = ([[210, 4, 0.5], [390, 5, 0.6], [900, 6, 0.4]] as const).map(([hz, q, g]) => new Mode(hz, q, g, rate))

  const S = new Float32Array(3), late = new Float32Array(3), knockLeft = new Float32Array(3)
  let angle = 0, fuel = 0, open = 0, load = 0, chainPh = 0, chainPh2 = 0, altPh = 0, gearPh = 0, squealAt = 0, squealAt2 = 0, squeal = 0, crank = 0, starterAt = 0
  let hot = 0, pop = 0, burst = 0, tap = 0, inject = 0, pebble = 0, wheelHits = 0
  const play = (s: Float32Array, at: number, level: number, speed = 1) => {
    for (let i = 0; i < Math.floor(s.length / speed) && at + i < n; i++) {
      const p = i * speed, k = Math.floor(p)
      out.rest[at + i] += r.level.rest * level * (s[k] + (p - k) * ((s[k + 1] ?? 0) - s[k]))
    }
  }
  let turn = 0
  for (const [f, e] of track.events) {
    const at = Math.floor((f / track.rate) * rate)
    if (e === 'out') play(samples.gearOut, at, 0.1)
    if (e === 'in') play(turn++ % 2 ? samples.gearIn2 : samples.gearIn, at, 0.17)
  }
  const loop = (s: Float32Array, p: number) => {
    const k = Math.floor(p), a = s[k % s.length]
    return a + (p - k) * (s[(k + 1) % s.length] - a)
  }
  const per = rate / track.rate
  for (let i = 0; i < n; i++) {
    const p = i / per, k = Math.min(frames - 1, Math.floor(p)), m = Math.min(frames - 1, k + 1), x = p - k
    const at = (a: number[]) => a[k] + (a[m] - a[k]) * x
    const rpm = at(track.rpm), revs = rpm / 6400, speed = Math.abs(at(track.speed)), throttle = at(track.throttle)
    const running = track.state[k] === 2
    open += 0.0012 * (throttle - open)
    // The limiter and a lifted foot cut the fuel at once; the sound follows in a firing or two.
    const burns = running ? clamp01(track.combustion[k] / 108) : 0
    load += 0.0016 * (burns - load)
    fuel += (running && track.combustion[k] > 0.5 ? 0.002 : 0.0007) * ((running && track.combustion[k] > 0.5 ? 1 : 0) - fuel)
    const before = angle
    angle += (rpm * 6) / rate
    if (angle >= 720) angle -= 720
    const white = rnd()
    // How the pressure in the cylinder grows with the revs as well as the load.
    const push = 0.5 + 0.75 * revs
    let gas = 0, flow = 0, shove = 0, suck = 0, struck = 0
    for (let c = 0; c < 3; c++) {
      if (crossed(before, angle, wrap(FIRES[c] + 600))) late[c] = 14 * r.jitter * (rnd() + rnd())
      const fire = FIRES[c] + late[c]
      if (crossed(before, angle, wrap(fire + 130))) {
        S[c] = (Math.min(1, rpm / 700) * (0.06 + 0.16 * revs) + fuel * (0.1 + 0.88 * load ** 0.8)) * push * strength[c] * (1 + r.jitter * rnd())
        // Unburnt fuel lights in the hot pipe for a second or so after a hard pull.
        if (r.crackle > 0 && fuel < 0.5 && hot > 0.3 && rpm > 2300 && Math.abs(rnd()) < 0.42 * hot) {
          pop = 0.5 + 0.5 * Math.abs(rnd())
        }
      }
      if (crossed(before, angle, wrap(fire + 4))) knockLeft[c] = Math.floor(rate * 0.0005)
      const a = wrap(angle - fire - 130)
      let q = 0
      if (a < r.blowdown) {
        const u = a / r.blowdown
        q = S[c] * (u < 0.06 ? u / 0.06 : (1 - (u - 0.06) / 0.94) ** 2 * Math.exp(-2.6 * (u - 0.06)))
      }
      if (a > 40 && a < 230) q += 0.15 * S[c] * Math.sin((Math.PI * (a - 40)) / 190) ** 2
      const g = runners[c].step(q)
      gas += g
      flow += g
      const w = wrap(angle - fire)
      if (w < 60) shove += (0.04 + fuel * (0.05 + 0.92 * load)) * (0.7 + 0.5 * revs) * strength[c] * Math.sin((Math.PI * w) / 60) ** 2
      if (knockLeft[c] > 0) {
        knockLeft[c]--
        struck += fuel * (0.12 + 0.3 * load) * (0.5 + 0.5 * white)
      }
      // Suction: a gulp with a sharp start as the valve opens against the plenum's vacuum.
      const s = wrap(angle - fire - 362)
      if (s < 215) suck += Math.sin((Math.PI * s) / 215) ** 0.7 * (1 - 0.35 * (s / 215)) * (0.94 + 0.12 * strength[c])
      for (let v = 0; v < CLOSES.length; v++) if (crossed(before, angle, wrap(FIRES[c] + CLOSES[v]))) tap += (0.4 + 0.6 * Math.abs(rnd())) * (0.4 + 0.45 * revs)
      if (running && crossed(before, angle, wrap(FIRES[c] + 300))) inject += 0.8 + 0.4 * Math.abs(rnd())
    }
    hot += (load > 0.6 && rpm > 3000 ? 0.00004 : -0.000014) * 1
    hot = clamp01(hot)
    // Eddies spread each overtone a little, as in every recording of a real engine.
    const eddy = Math.max(-2, Math.min(2, 13 * stir2.step(stir.step(rnd()))))
    const smooth = converter2.step(converter.step(gas))
    const rough = roughBand.step(white, 650 + 2100 * revs) * flow * (0.9 + 0.8 * r.rasp)
    burst = burst * 0.9985 + pop
    pop = 0
    const bang = r.crackle * burst * (0.5 * rnd() + 1.6 * popBand.step(rnd(), 900))
    const raw = pipe.step(smooth + rough + 0.55 * bang) * (1 + 0.22 * eddy)
    // The pipe's mouth is small for the longest waves.
    const wave = raw - 0.95 * deepWave.step(raw)
    const bent = Math.tanh((5 + 9 * r.rasp) * wave + 0.35 * r.rasp) / (1 + 1.1 * r.rasp)
    out.exhaust[i] = r.level.exhaust * (1.7 * (bent - raspDc.step(bent)) + 0.9 * pipeBand.step(rnd(), 520 + 1500 * revs) * Math.min(1.2, flow) * (0.15 + 0.6 * load) * (0.5 + revs))
    // Weight, driven until its overtones carry it.
    const jolt = shove - shakeDc.step(shove)
    let low = 0
    for (const s of shake) low += s.step(jolt)
    low -= cut.step(low)
    low -= cut2.step(low)
    out.weight[i] = (r.level.weight * 0.3 * (1 + 0.12 * eddy) * Math.tanh(r.drive * (1.9 * low + 0.5 * (smooth - gasDc.step(smooth))))) / Math.sqrt(r.drive)
    // Intake.
    const gulp = suck * (running || rpm > 60 ? 1 : 0) * (0.09 + 0.91 * open ** 1.4) * (0.2 + 1.1 * revs)
    const pull = gulp - suckDc.step(gulp)
    let horn = 0
    for (const d of duct) horn += d.step(pull * (1 + 0.5 * white * r.honk))
    out.intake[i] = r.level.intake * (0.34 * Math.tanh(1.5 * horn * (1 + 0.25 * eddy)) + 0.1 * gulp * rush.step(rnd(), 900 + 1900 * revs))
    // Mechanical.
    let iron = 0, click = 0
    for (const b of block) iron += b.step(struck * 0.35 + tap * 0.14)
    for (const t of tick) click += t.step(tap * 0.1 + inject * 0.24)
    tap *= 0.35
    inject *= 0.3
    const wob = 1 + 0.05 * wander.step(rnd())
    chainPh += (TAU * rpm * CHAIN * wob) / 60 / rate
    chainPh2 += (TAU * rpm * CHAIN * 2.003 * wob) / 60 / rate
    altPh += (TAU * rpm * 2.6 * 6 * wob) / 60 / rate
    const turning = Math.min(1, rpm / 700)
    out.mech[i] = r.level.mech * (
      0.42 * iron + 0.3 * click
      + turning * (1.8 + 0.2 * revs) * (0.04 * bed1.step(rnd(), 300) + 0.05 * bed2.step(rnd(), 1050) + 0.05 * bed3.step(rnd(), 3600)) * (1 + 0.35 * eddy)
      + turning * revs * (0.0035 * Math.sin(chainPh) + 0.002 * Math.sin(chainPh2) + 0.0025 * Math.sin(altPh))
    )
    // Tyres, road and wind.
    const road = at(track.road), wind = at(track.wind), crunch = at(track.crunch), rattle = at(track.rattle), slide = at(track.squeal)
    // A squeal takes hold and lets go over some hundredths of a second.
    squeal += (slide > squeal ? 0.0011 : 0.0004) * (slide - squeal)
    const pitch = 0.88 + 0.12 * squeal + 0.004 * speed + 0.03 * wander.y * 6
    squealAt += pitch
    squealAt2 += pitch * 0.927
    const rumble = roadLow2.step(roadLow.step(rnd()))
    let y = 0
    if (squeal > 0.004) y += squeal ** 1.3 * 0.62 * (loop(samples.squealA, squealAt) + 0.6 * squeal * loop(samples.squealB, squealAt2))
    y += road ** 1.2 * (4.4 * (rumble - roadDeep.step(rumble)) + 0.1 * roadHiss.step(rnd(), 950)) * (1 + 0.15 * eddy)
    y += wind * (0.1 * windBand.step(rnd(), 520) + 0.5 * windLow.step(rnd()) * 0.4)
    if (crunch > 0.003) {
      // Stones pressed together under the tread, many a second and none alike; the bed of the road below them.
      if (Math.abs(rnd()) < (22 + 260 * crunch) / rate) pebble += 0.25 + Math.abs(rnd()) ** 3
      let s = 0
      for (const z of stone) s += z.step(pebble * 0.8)
      pebble *= 0.4
      y += crunch ** 0.8 * (0.3 * s * (0.5 + rattle) + 0.26 * crunchBand.step(rnd(), 1700) * (1 + 0.5 * eddy) + 0.3 * crunchLow.step(rnd(), 260))
    }
    // Stones in the arches: a tick on the liner and the hollow behind it.
    if (track.hits[k] > 0 && Math.abs(rnd()) < (track.hits[k] * track.rate) / rate) wheelHits += 0.5 + 0.5 * Math.abs(rnd())
    let hollow = 0
    for (const z of arch) hollow += z.step(wheelHits)
    y += 0.06 * hollow + 0.05 * wheelHits * white
    wheelHits *= 0.93
    out.tyres[i] = r.level.tyres * y
    // The starter while it turns the engine over, let go as the engine catches; the gears.
    crank += (track.state[k] === 1 ? 0.004 : 0.0006) * ((track.state[k] === 1 ? 1 : 0) - crank)
    if (crank > 0.002) {
      out.rest[i] += r.level.rest * 0.5 * crank * (samples.starter[Math.min(samples.starter.length - 1, Math.floor(starterAt))] ?? 0)
      starterAt += 1
    }
    const gear = track.gear[k], teeth = TEETH[gear]
    if (teeth) {
      gearPh += (TAU * at(track.input) * teeth) / 60 / rate
      out.rest[i] += r.level.rest * (gear === '1' ? 1.6 : gear === '2' ? 1.1 : 0.6) * 0.006 * (0.25 + 0.75 * load) * Math.min(1, speed / 4) * (Math.sin(gearPh) + 0.35 * Math.sin(2 * gearPh))
    }
  }
  return out
}

/** Echoes, s and level: the ground and the road's edges outside; the cabin's own glass and roof. */
const ECHO: Record<Place, [number, number, number][]> = {
  outside: [[0.0041, 0.34, 0.27], [0.0113, 0.14, 0.2], [0.0197, 0.15, 0.1], [0.0353, 0.07, 0.1]],
  cab: [[0.0006, 0.2, 0.12], [0.0011, 0.1, 0.2], [0.0047, 0.22, 0.17], [0.0071, 0.13, 0.18]],
}
/** How much of each stem reaches the place, and where it sits, −1 left to 1 right: behind the car, or in the right-hand driver's seat. */
const HEAR: Record<Place, Record<Stem, [number, number]>> = {
  outside: { exhaust: [1, 0.15], weight: [0.8, 0], intake: [0.6, -0.1], mech: [0.65, -0.05], tyres: [1, 0], rest: [0.7, 0] },
  cab: { exhaust: [0.45, 0], weight: [1.1, -0.1], intake: [0.95, -0.25], mech: [1, -0.15], tyres: [0.85, 0], rest: [1.5, -0.3] },
}

/** A stem as heard from a place, in stereo. */
export function placeStem(x: Float32Array, stem: Stem, place: Place, rate = 48000): [Float32Array, Float32Array] {
  const n = x.length, L = new Float32Array(n), R = new Float32Array(n), y = new Float32Array(n)
  const [gain, pan] = HEAR[place][stem]
  const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4) * Math.SQRT2, gr = gain * Math.sin(((pan + 1) * Math.PI) / 4) * Math.SQRT2
  if (place === 'cab') {
    // Through the bulkhead and the glass: the highs go, and the small box booms. The gear lever is inside with the driver.
    const a = new Low(stem === 'rest' ? 6000 : 1700, rate), b = new Low(stem === 'rest' ? 9000 : 3600, rate)
    const booms = [new Mode(68, 2.6, 1, rate, true), new Mode(112, 3, 1, rate, true), new Mode(158, 3.4, 1, rate, true)]
    for (let i = 0; i < n; i++) {
      let v = 0.92 * a.step(b.step(x[i])) + 0.08 * x[i]
      if (stem !== 'rest' && stem !== 'mech') for (const m of booms) v += 0.2 * m.step(x[i])
      y[i] = v
    }
  } else {
    const a = new Low(10000, rate)
    for (let i = 0; i < n; i++) y[i] = a.step(x[i])
  }
  const soft = new Low(place === 'cab' ? 1500 : 4000, rate), dull = new Float32Array(n)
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
