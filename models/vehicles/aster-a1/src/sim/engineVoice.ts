/**
 * The engine's sound worked out from the engine itself (TEST_DRIVE 11), sample by sample, with no recordings: a
 * physically informed model after Baldan, Lachambre, Delle Monache and Boussard, "Physically informed car engine
 * sound synthesis for virtual and augmented environments" (2015), written for this car.
 *
 * - **Sources.** The crank turns at the simulation's revs. Each of the three cylinders (firing order 1-3-2, one
 *   every 240° of crank, docs/ENGINE_RIG.md) pushes a blowdown pulse into the exhaust when its exhaust valve opens,
 *   as strong as the load it fired with (a little uneven, as real combustion is, which gives a three its thrum),
 *   draws a suction pulse from the intake while its intake valve is open, and knocks the block when it fires.
 * - **Exhaust.** The pulses run down each manifold runner into a chain of tubes (Kelly-Lochbaum waveguides): the
 *   close-coupled catalytic converter, front pipe, centre resonator, mid pipe, rear silencer and tailpipe, with the
 *   lengths taken from the model (about 3.7 m from the ports to the rear bumper) and the speed of sound of hot gas.
 *   Every change of section reflects part of the wave; the silencer and converter soak up the highs; the open
 *   tailpipe reflects most of the wave back and radiates the rest.
 * - **Intake.** The suction runs out through the runner, plenum, duct and airbox to the snorkel, louder with the
 *   throttle open (the throttle plate blocks it when shut).
 * - **Block.** The firing knocks ring a few of the block's resonances (the mechanical sound heard near the bonnet).
 *
 * The listener's place decides the mix of the three (`listenerMix` in sound.ts). Pure arithmetic with no audio API,
 * so it runs in node for the tests and in an AudioWorklet in the browser (scene/engineWorklet.ts). Nothing here
 * allocates after construction.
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
  cylinders: 3,
  /** Crank angle (°) at which each cylinder fires, in a 720° cycle: 1 at 0, 3 at 240, 2 at 480. */
  firing: [0, 480, 240],
  /** The exhaust valve opens this far after firing TDC, and the blowdown lasts this long (crank °). */
  exhaustOpen: 130,
  blowdown: 120,
  /** The intake valve is open from TDC of the intake stroke (360° after firing) for this long. */
  intakeOpen: 360,
  intakeLength: 230,
  /** Speed of sound in the exhaust gas (about 650 K) and in the intake air, m/s. */
  exhaustC: 510,
  intakeC: 343,
  /** Manifold runner lengths, cylinders 1 to 3, m (Eng_Exhaust is about 0.35 m tall). */
  runners: [0.36, 0.42, 0.48],
  exhaust: [
    { name: 'catalytic converter', length: 0.32, area: 1.8, lowpass: 0.55, gain: 0.97 },
    { name: 'front pipe', length: 1.1, area: 1, lowpass: 0.9, gain: 0.995 },
    { name: 'centre resonator', length: 0.38, area: 2.5, lowpass: 0.6, gain: 0.96 },
    { name: 'mid pipe', length: 0.8, area: 1, lowpass: 0.9, gain: 0.995 },
    { name: 'rear silencer', length: 0.45, area: 3.5, lowpass: 0.3, gain: 0.92 },
    { name: 'tailpipe', length: 0.32, area: 1.1, lowpass: 0.92, gain: 0.997 },
  ] as Tube[],
  intake: [
    { name: 'runner', length: 0.3, area: 1, lowpass: 0.9, gain: 0.99 },
    { name: 'plenum', length: 0.22, area: 6, lowpass: 0.7, gain: 0.92 },
    { name: 'duct', length: 0.45, area: 1.6, lowpass: 0.85, gain: 0.98 },
    { name: 'airbox', length: 0.3, area: 10, lowpass: 0.45, gain: 0.8 },
    { name: 'snorkel', length: 0.2, area: 1.4, lowpass: 0.9, gain: 0.99 },
  ] as Tube[],
  /** Reflection at the valve end (closed valves reflect, in phase) and at the open end (inverted). */
  closedEnd: 0.65,
  openEnd: -0.82,
  /** Block resonances, Hz and Q. */
  block: [[820, 9], [1650, 12], [2900, 14]] as [number, number][],
  /** Pulse strength: with no load (overrun, a closed throttle), and the spread from one firing to the next. */
  idlePulse: 0.14,
  jitter: 0.09,
  /** A cylinder turning without firing (cranking, fuel cut, coasting to a stop) pushes only its compression. */
  deadPulse: 0.07,
  /**
   * Pulses grow with the revs (more gas, faster): this much at no revs, 1 at `revsRef` rpm and more beyond. A
   * running engine gets 6 to 9 dB louder per doubling of its revs.
   */
  revsBase: 0.35,
  revsRef: 3000,
  /** The snorkel sits about a metre further from the listener behind the car than the tailpipe, m. */
  intakeOffset: 1.0,
  /** Output trims so the three sources sit at similar loudness at full mix. */
  trim: { exhaust: 1, intake: 0.9, block: 1.4 },
}

/** What the voice is told each block: the revs, the load (0 to 1), the throttle (0 to 1), whether fuel burns. */
export interface VoiceParams {
  rpm: number
  load: number
  throttle: number
  firing: boolean
  /** How much of each source the listener hears, 0 to 1. */
  exhaust: number
  intake: number
  block: number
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

/** A two-pole resonator (bandpass), for the block's modes. */
class Resonator {
  private y1 = 0
  private y2 = 0
  private readonly a1: number
  private readonly a2: number
  private readonly b0: number
  constructor(hz: number, q: number, rate: number) {
    const w = (2 * Math.PI * hz) / rate
    const r = Math.exp(-w / (2 * q))
    this.a1 = 2 * r * Math.cos(w)
    this.a2 = -r * r
    this.b0 = 1 - r
  }
  step(x: number) {
    const y = this.b0 * x + this.a1 * this.y1 + this.a2 * this.y2
    this.y2 = this.y1
    this.y1 = y
    return y
  }
}

const SHAPE_RISE = 0.08

/** The blowdown pulse over its window, x 0 to 1: a fast rise, then the cylinder emptying. */
export function blowdownShape(x: number) {
  if (x <= 0 || x >= 1) return 0
  if (x < SHAPE_RISE) return x / SHAPE_RISE
  const t = (x - SHAPE_RISE) / (1 - SHAPE_RISE)
  return (1 - t) * (1 - t) * Math.exp(-2.2 * t)
}

export class EngineVoice {
  readonly rate: number
  private readonly exhaust: Waveguide
  private readonly intake: Waveguide
  private readonly runners: Delay[]
  private readonly block: Resonator[]
  private readonly intakeDelay: Delay
  /** Crank angle in the 720° cycle, and the revs at the end of the last block. */
  private angle = 0
  private rpm = 0
  /** Each cylinder's pulse strength, latched when its valve opens; and the knock it fired with. */
  private readonly strength: Float32Array
  private readonly knock: Float32Array
  private seed = 0x2545f491
  private noise = 0
  private readonly spec: typeof ENGINE_ACOUSTICS
  constructor(rate = 48000, spec = ENGINE_ACOUSTICS) {
    this.rate = rate
    this.spec = spec
    this.exhaust = new Waveguide(spec.exhaust, spec.exhaustC, rate, spec.closedEnd, spec.openEnd)
    this.intake = new Waveguide(spec.intake, spec.intakeC, rate, spec.closedEnd, spec.openEnd)
    this.runners = spec.runners.map((l) => new Delay(Math.round((l / spec.exhaustC) * rate)))
    this.block = spec.block.map(([hz, q]) => new Resonator(hz, q, rate))
    this.intakeDelay = new Delay(Math.round((spec.intakeOffset / 343) * rate))
    this.strength = new Float32Array(spec.cylinders)
    this.knock = new Float32Array(spec.cylinders)
  }

  private random() {
    // xorshift32: cheap, and the same every run, so the tests are repeatable.
    let x = this.seed
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    this.seed = x >>> 0
    return this.seed / 4294967296
  }

  /**
   * Fills `out[0..n)` with the engine's sound for these parameters. The revs move smoothly from the last block's
   * to these over the block, so a change never clicks.
   */
  process(out: Float32Array, n: number, p: VoiceParams) {
    const s = this.spec
    const from = this.rpm
    const to = Math.max(0, p.rpm)
    const load = Math.max(0, Math.min(1, p.load))
    const intakeOpen = 0.12 + 0.88 * Math.max(0, Math.min(1, p.throttle))
    for (let i = 0; i < n; i++) {
      const rpm = from + ((to - from) * (i + 1)) / n
      const before = this.angle
      this.angle += (rpm * 6) / this.rate
      if (this.angle >= 720) this.angle -= 720
      // Turbulent flow noise rides on the pulses: a little lowpassed white noise.
      this.noise += 0.5 * (this.random() * 2 - 1 - this.noise)

      const revs = s.revsBase + (1 - s.revsBase) * (rpm / s.revsRef) ** 1.4
      let exhaustIn = 0
      let intakeIn = 0
      let blockIn = 0
      for (let c = 0; c < s.cylinders; c++) {
        const fire = s.firing[c]
        // The exhaust valve opens: latch how hard this cylinder blows down.
        const open = wrap(fire + s.exhaustOpen)
        if (crossed(before, this.angle, open)) {
          this.strength[c] = p.firing
            ? (s.idlePulse + (1 - s.idlePulse) * load) * revs * (1 + s.jitter * (this.random() * 2 - 1))
            : s.deadPulse * Math.min(1, rpm / 300)
        }
        if (crossed(before, this.angle, fire)) this.knock[c] = p.firing ? 0.3 + 0.7 * load : 0.05 * Math.min(1, rpm / 300)
        const x = phase(this.angle, open, s.blowdown)
        const pulse = blowdownShape(x) * this.strength[c]
        this.runners[c].push(pulse * (1 + 0.35 * this.noise))
        exhaustIn += this.runners[c].out
        const ix = phase(this.angle, wrap(fire + s.intakeOpen), s.intakeLength)
        if (ix > 0 && ix < 1) intakeIn -= Math.sin(Math.PI * ix) * (0.3 + 0.7 * load) * revs
        // The knock: a short click at firing, decaying over a few degrees.
        const kx = phase(this.angle, fire, 12)
        if (kx > 0 && kx < 1) blockIn += this.knock[c] * (1 - kx) * (this.random() * 2 - 1)
      }
      const ex = this.exhaust.step(exhaustIn)
      this.intakeDelay.push(this.intake.step(intakeIn * intakeOpen))
      const inn = this.intakeDelay.out
      let bl = 0
      for (const r of this.block) bl += r.step(blockIn)
      out[i] = s.trim.exhaust * p.exhaust * ex + s.trim.intake * p.intake * inn + s.trim.block * p.block * bl
    }
    this.rpm = to
  }
}

const wrap = (a: number) => ((a % 720) + 720) % 720

/** True if the crank went past `mark` going from `a` to `b` (both in [0, 720), b just ahead of a). */
function crossed(a: number, b: number, mark: number) {
  return b >= a ? mark > a && mark <= b : mark > a || mark <= b
}

/** How far through a window starting at `start` and `length` degrees long the crank is: 0 to 1, or outside. */
function phase(angle: number, start: number, length: number) {
  const d = wrap(angle - start)
  return d < length ? d / length : -1
}
