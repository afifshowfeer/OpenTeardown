import { FIRINGS_PER_REV, newTruckListener, newTruckMix, TRUCK_SOUND, truckListener, truckMix, type SoundEvents, type TruckListener, type TruckMix } from '../sim/truckSound.ts'
import type { Truck } from '../sim/truck.ts'
import workletUrl from './truckWorklet.ts?worker&url'

/**
 * The Titan's sound through Web Audio (TRUCK.md phase 10), made as it plays: no sound files. The car's pattern
 * (aster-a1 scene/carSound.ts), as the truck's own copy (shared at the join, TRUCK.md phase 5):
 *
 * - **Engine:** the physical voice in an AudioWorklet (truckWorklet.ts), mixed for where the camera is. Where AudioWorklet is
 *   missing, a sawtooth at the firing frequency (rpm / 20 Hz) stands in. The exhaust brake muffles the pipe and hisses.
 * - **Turbo:** a whine with boost; a whoosh when the accelerator lifts with boost up.
 * - **Mechanisms** (from `SoundEvents`, so a replay sounds as it looks): gear grind, collars going in and out, the range and
 *   splitter's air, the dryer's purge, brake chambers letting go, the spring brakes, locks and front drive, the clutch brake,
 *   ABS chatter. The low air buzzer (on the dash) and the reversing beeper (at the back).
 * - **Tyres, road and wind:** the car's, scaled for the truck's load.
 *
 * Slow motion lowers the pitch as the car's does and draws out the mechanisms' sounds; paused, in the menu or muted, it fades
 * out. Made as the view opens, suspended; resumed by the first key, touch or click (TruckRig).
 */

const SMOOTH = 0.015
const SMOOTH_REVS = 0.006
const SMOOTH_PLACE = 0.03
const SMOOTH_ROAD = 0.045
/** The physical model's level into the mix (louder than the car's: a big diesel). */
const VOICE_GAIN = 2.6

const sent = new WeakMap<AudioParam, number>()
/** Glides a parameter to `value` unless it is on its way there already (the car's rule: few calls a frame). */
function glide(p: AudioParam, value: number, t: number, smooth: number) {
  // Before the truck is ready its figures may not be numbers yet: a throw here would stop the frame (and the island's load).
  if (!Number.isFinite(value)) return
  const last = sent.get(p)
  if (last !== undefined && Math.abs(value - last) <= Math.abs(last) * 0.002) return
  sent.set(p, value)
  p.setTargetAtTime(value, t, smooth)
}

type VoiceParam = 'rpm' | 'load' | 'throttle' | 'firing' | 'exhaust' | 'intake' | 'block'

export class TruckSound {
  readonly context: AudioContext
  private readonly master: GainNode
  private readonly truckBus: GainNode
  private readonly air: BiquadFilterNode
  private readonly distance: GainNode
  private readonly noise: AudioBuffer
  private voice: AudioWorkletNode | null = null
  private params: Record<VoiceParam, AudioParam> | null = null
  private readonly voiceGain: GainNode
  private readonly saw: OscillatorNode
  private readonly sawTone: BiquadFilterNode
  private readonly sawGain: GainNode
  private readonly whine: OscillatorNode
  private readonly whine2: OscillatorNode
  private readonly whineGain: GainNode
  private readonly flapGain: GainNode
  private readonly absGain: GainNode
  private readonly buzzerGain: GainNode
  private readonly beeperGain: GainNode
  private readonly squealBand: BiquadFilterNode
  private readonly squealSine: OscillatorNode
  private readonly squealGain: GainNode
  private readonly crunchBand: BiquadFilterNode
  private readonly crunchGain: GainNode
  private readonly rattle: AudioBufferSourceNode
  private readonly rattleGain: GainNode
  private readonly roadGain: GainNode
  private readonly windGain: GainNode
  private readonly mix: TruckMix = newTruckMix()
  private readonly listener: TruckListener = newTruckListener()
  private volume = 0.7
  private closed = false

  constructor() {
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    this.context = ctx
    this.master = gain(ctx, 0)
    const limit = ctx.createDynamicsCompressor()
    limit.threshold.value = -10
    limit.knee.value = 8
    limit.ratio.value = 6
    limit.attack.value = 0.003
    limit.release.value = 0.15
    this.master.connect(limit).connect(ctx.destination)
    this.truckBus = gain(ctx, 1)
    this.air = filter(ctx, 'lowpass', 18000, 0.5)
    this.distance = gain(ctx, 1)
    this.truckBus.connect(this.air).connect(this.distance).connect(this.master)

    // Engine: the oscillator stands in until the voice has loaded.
    this.voiceGain = gain(ctx, 0)
    this.voiceGain.connect(this.truckBus)
    this.sawTone = filter(ctx, 'lowpass', 400, 2)
    this.sawGain = gain(ctx, 0)
    this.saw = osc(ctx, 'sawtooth', 30)
    this.saw.connect(this.sawTone).connect(this.sawGain).connect(this.truckBus)
    void this.loadVoice()

    const noise = ctx.createBufferSource()
    this.noise = noise.buffer = noiseBuffer(ctx)
    noise.loop = true
    noise.start()

    // Turbo whine: a sine and its blade-pass overtone.
    this.whineGain = gain(ctx, 0)
    this.whine = osc(ctx, 'sine', TRUCK_SOUND.whine.low)
    this.whine2 = osc(ctx, 'sine', TRUCK_SOUND.whine.low * 1.5)
    this.whine.connect(this.whineGain)
    this.whine2.connect(gain(ctx, 0.35)).connect(this.whineGain)
    this.whineGain.connect(this.truckBus)
    // The exhaust brake's flap: gas hissing past it.
    this.flapGain = gain(ctx, 0)
    noise.connect(filter(ctx, 'bandpass', 900, 1.2)).connect(this.flapGain).connect(this.truckBus)
    // ABS: the modulators' valves chattering, noise gated by a square at 9 Hz.
    this.absGain = gain(ctx, 0)
    const chatter = gain(ctx, 0)
    const lfo = osc(ctx, 'square', 9)
    lfo.connect(gain(ctx, 0.5)).connect(chatter.gain)
    noise.connect(filter(ctx, 'highpass', 2500, 0.7)).connect(chatter).connect(this.absGain).connect(this.truckBus)
    // The low air buzzer is on the dash, by the driver: straight to the master, not through the truck's distance.
    this.buzzerGain = gain(ctx, 0)
    osc(ctx, 'square', TRUCK_SOUND.buzzer).connect(filter(ctx, 'lowpass', 1800, 0.7)).connect(this.buzzerGain).connect(this.master)
    // The reversing beeper is on the back of the frame.
    this.beeperGain = gain(ctx, 0)
    osc(ctx, 'sine', TRUCK_SOUND.beeper.hz).connect(this.beeperGain).connect(this.truckBus)

    // Tyres, gravel, road and wind (the car's).
    this.squealBand = filter(ctx, 'bandpass', TRUCK_SOUND.squeal.pitch, 12)
    this.squealGain = gain(ctx, 0)
    noise.connect(this.squealBand).connect(gain(ctx, 3)).connect(this.squealGain).connect(this.truckBus)
    this.squealSine = osc(ctx, 'sine', TRUCK_SOUND.squeal.pitch)
    this.squealSine.connect(gain(ctx, 0.12)).connect(this.squealGain)
    this.crunchBand = filter(ctx, 'bandpass', 1400, 0.6)
    this.crunchGain = gain(ctx, 0)
    noise.connect(this.crunchBand).connect(this.crunchGain).connect(this.truckBus)
    this.rattle = ctx.createBufferSource()
    this.rattle.buffer = rattleBuffer(ctx)
    this.rattle.loop = true
    this.rattle.start()
    this.rattleGain = gain(ctx, 0)
    this.rattle.connect(filter(ctx, 'highpass', 600, 0.5)).connect(this.rattleGain).connect(this.truckBus)
    this.roadGain = gain(ctx, 0)
    noise.connect(filter(ctx, 'lowpass', 200, 0.7)).connect(this.roadGain).connect(this.truckBus)
    this.windGain = gain(ctx, 0)
    noise.connect(filter(ctx, 'bandpass', 600, 0.4)).connect(this.windGain).connect(this.master)
  }

  private async loadVoice() {
    const ctx = this.context
    if (!ctx.audioWorklet) return
    try {
      await ctx.audioWorklet.addModule(workletUrl)
      if (this.closed) return
      this.voice = new AudioWorkletNode(ctx, 'titan-engine', { numberOfInputs: 0, outputChannelCount: [1] })
      this.voice.connect(this.voiceGain)
      this.saw.stop()
      this.sawGain.disconnect()
    } catch (e) {
      console.warn('Engine sound: the physical model could not load, so a simpler one plays.', e)
    }
  }

  get physical() {
    return this.voice !== null
  }

  /** Where the listener is: in the cab, or `distance` m from the engine, `side` the cosine to the truck's left. */
  setListener(cab: boolean, distance: number, side: number) {
    truckListener(cab, distance, side, this.listener)
  }

  resume() {
    if (this.context.state !== 'running' && !this.closed) void this.context.resume().catch(() => {})
  }

  setVolume(volume: number) {
    this.volume = volume
  }

  /**
   * The frame's sound from the truck, and the mechanisms' sounds since the last frame (cleared here). `timeScale` lowers
   * the pitch in slow motion; `silent` fades everything out.
   */
  update(t: Truck, events: SoundEvents, timeScale: number, silent: boolean) {
    if (this.closed) return
    const now = this.context.currentTime
    const pitch = timeScale < 1 ? 0.55 + 0.45 * timeScale : 1
    glide(this.master.gain, silent ? 0 : this.volume, now, silent ? 0.08 : SMOOTH)
    if (silent) {
      events.clear()
      return
    }
    const m = truckMix(t, this.mix)
    const l = this.listener
    glide(this.distance.gain, l.gain, now, SMOOTH_PLACE)
    glide(this.air.frequency, l.cutoff, now, SMOOTH_PLACE)
    const flap = m.exhaustBrake
    if (this.voice) {
      const p = this.voice.parameters
      const v = this.params ??= {
        rpm: p.get('rpm')!, load: p.get('load')!, throttle: p.get('throttle')!, firing: p.get('firing')!,
        exhaust: p.get('exhaust')!, intake: p.get('intake')!, block: p.get('block')!,
      }
      glide(v.rpm, m.rpm * pitch, now, SMOOTH_REVS)
      glide(v.load, m.load, now, SMOOTH_REVS)
      glide(v.throttle, m.throttle, now, SMOOTH_REVS)
      if (v.firing.value !== (m.firing ? 1 : 0)) v.firing.setValueAtTime(m.firing ? 1 : 0, now)
      // The flap shut muffles the pipe.
      glide(v.exhaust, l.exhaust * (1 - 0.45 * flap), now, SMOOTH_PLACE)
      glide(v.intake, l.intake, now, SMOOTH_PLACE)
      glide(v.block, l.block, now, SMOOTH_PLACE)
      glide(this.voiceGain.gain, VOICE_GAIN, now, SMOOTH)
    } else {
      glide(this.saw.frequency, Math.max(8, (m.rpm / 60) * FIRINGS_PER_REV * pitch), now, SMOOTH_REVS)
      glide(this.sawTone.frequency, (300 + 1400 * m.load) * pitch, now, SMOOTH)
      glide(this.sawGain.gain, m.rpm > 50 ? 0.12 + 0.25 * m.load : 0, now, SMOOTH)
    }
    glide(this.whine.frequency, m.whineHz * pitch, now, SMOOTH)
    glide(this.whine2.frequency, m.whineHz * 1.5 * pitch, now, SMOOTH)
    glide(this.whineGain.gain, m.whine, now, SMOOTH)
    glide(this.flapGain.gain, flap * 0.18, now, SMOOTH)
    glide(this.absGain.gain, m.abs * 0.18, now, SMOOTH)
    glide(this.buzzerGain.gain, m.buzzer ? 0.06 : 0, now, 0.005)
    glide(this.beeperGain.gain, m.beeper ? 0.22 : 0, now, 0.004)
    glide(this.squealBand.frequency, m.squealHz * pitch, now, SMOOTH)
    glide(this.squealSine.frequency, m.squealHz * pitch, now, SMOOTH)
    glide(this.squealGain.gain, m.squeal * 0.35, now, SMOOTH)
    glide(this.crunchBand.frequency, m.crunchHz * pitch, now, SMOOTH_ROAD)
    glide(this.crunchGain.gain, m.crunch * 0.3, now, SMOOTH)
    glide(this.rattleGain.gain, m.rattle * 0.3, now, SMOOTH)
    glide(this.rattle.playbackRate, (0.5 + m.speed / 16) * pitch, now, SMOOTH_ROAD)
    glide(this.roadGain.gain, m.road * 0.55, now, SMOOTH_ROAD)
    glide(this.windGain.gain, m.wind * 0.22, now, SMOOTH_ROAD)
    this.mechanisms(events, pitch)
    events.clear()
  }

  /** The mechanisms' one-shot sounds. `pitch` (below 1 in slow motion) lowers them and draws them out. */
  private mechanisms(e: SoundEvents, pitch: number) {
    const s = 1 / pitch
    if (e.knocks) this.grind(e.grind, pitch, s)
    if (e.collarIn) this.clunk(0.55, 70, pitch, s)
    if (e.collarOut) this.tick(0.25, 2600, pitch, s)
    if (e.range) this.hiss(0.22, 2600, 0.22, pitch, s)
    if (e.split) this.hiss(0.18, 3400, 0.12, pitch, s)
    if (e.purge) this.hiss(0.55, 1800, 0.8, pitch, s, 0.7)
    if (e.release > TRUCK_SOUND.releaseFloor) this.hiss(Math.min(0.5, 0.08 + 0.05 * e.release), 3200, 0.35, pitch, s)
    if (e.springOn) {
      this.hiss(0.5, 2200, 1.0, pitch, s, 0.6)
      this.clunk(0.45, 55, pitch, s)
    }
    if (e.springOff) this.hiss(0.25, 2800, 0.6, pitch, s, 0.9)
    if (e.locksIn || e.frontIn) {
      this.hiss(0.15, 3000, 0.15, pitch, s)
      this.clunk(0.7, 48, pitch, s)
    }
    if (e.locksOut || e.frontOut) this.clunk(0.4, 60, pitch, s)
    if (e.clutchBrake) this.squeak(pitch, s)
    if (e.dump > 0) this.whoosh(e.dump, pitch, s)
  }

  /** A noise burst through a band: `level`, centre Hz, length s; `q` its width. */
  private hiss(level: number, hz: number, length: number, pitch: number, stretch: number, q = 1.2) {
    const ctx = this.context, t = ctx.currentTime, d = length * stretch
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const g = gain(ctx, 0)
    src.connect(filter(ctx, 'bandpass', hz * pitch, q)).connect(g).connect(this.truckBus)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + 0.01 * stretch)
    g.gain.setTargetAtTime(0, t + 0.3 * d, 0.3 * d)
    src.start(t, Math.random() * 1.2, d + 0.2)
    src.onended = () => g.disconnect()
  }

  /** A heavy metal clunk: a falling low thump with a short bright edge. */
  private clunk(level: number, hz: number, pitch: number, stretch: number) {
    const ctx = this.context, t = ctx.currentTime
    const o = osc(ctx, 'sine', hz * 1.8 * pitch)
    const g = gain(ctx, 0)
    o.connect(g).connect(this.truckBus)
    o.frequency.exponentialRampToValueAtTime(hz * pitch, t + 0.08 * stretch)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + 0.004)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18 * stretch)
    o.stop(t + 0.22 * stretch)
    o.onended = () => g.disconnect()
    this.tick(level * 0.5, 1900, pitch, stretch)
  }

  /** A short bright tick (a collar leaving its dog, the edge of a clunk). */
  private tick(level: number, hz: number, pitch: number, stretch: number) {
    const ctx = this.context, t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const g = gain(ctx, 0)
    src.connect(filter(ctx, 'bandpass', hz * pitch, 3)).connect(g).connect(this.truckBus)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(level, t + 0.001)
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.03 * stretch)
    src.start(t, Math.random() * 1.5, 0.05 * stretch)
    src.onended = () => g.disconnect()
  }

  /** Dogs skating over each other: a rasp of teeth (a sawtooth at the tooth rate, roughened by noise). */
  private grind(strength: number, pitch: number, stretch: number) {
    const ctx = this.context, t = ctx.currentTime, d = 0.18 * stretch
    const teeth = osc(ctx, 'sawtooth', (140 + 160 * strength) * pitch)
    const rough = ctx.createBufferSource()
    rough.buffer = this.noise
    const band = filter(ctx, 'bandpass', 2200 * pitch, 2)
    const g = gain(ctx, 0)
    teeth.connect(band)
    rough.connect(band)
    band.connect(g).connect(this.truckBus)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.5 * strength, t + 0.005)
    g.gain.setTargetAtTime(0, t + 0.6 * d, 0.25 * d)
    teeth.stop(t + d + 0.2)
    rough.start(t, Math.random() * 1.2, d + 0.2)
    teeth.onended = () => g.disconnect()
  }

  /** The clutch brake stopping the gearbox's input: a short squeal. */
  private squeak(pitch: number, stretch: number) {
    const ctx = this.context, t = ctx.currentTime, d = 0.25 * stretch
    const o = osc(ctx, 'triangle', 950 * pitch)
    const g = gain(ctx, 0)
    o.connect(g).connect(this.truckBus)
    o.frequency.linearRampToValueAtTime(700 * pitch, t + d)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.08, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.001, t + d)
    o.stop(t + d + 0.05)
    o.onended = () => g.disconnect()
  }

  /** The turbo's whoosh as the accelerator lifts: air rushing, its band falling. */
  private whoosh(strength: number, pitch: number, stretch: number) {
    const ctx = this.context, t = ctx.currentTime, d = 0.45 * stretch
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const band = filter(ctx, 'bandpass', 2400 * pitch, 1.5)
    const g = gain(ctx, 0)
    src.connect(band).connect(g).connect(this.truckBus)
    band.frequency.exponentialRampToValueAtTime(500 * pitch, t + d)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.4 * strength, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.001, t + d)
    src.start(t, Math.random() * 1.2, d + 0.05)
    src.onended = () => g.disconnect()
  }

  close() {
    this.closed = true
    void this.context.close()
  }
}

function gain(ctx: AudioContext, value: number) {
  const g = ctx.createGain()
  g.gain.value = value
  return g
}

function osc(ctx: AudioContext, type: OscillatorType, hz: number) {
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.value = hz
  o.start()
  return o
}

function filter(ctx: AudioContext, type: BiquadFilterType, hz: number, q: number) {
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = hz
  f.Q.value = q
  return f
}

/** Two seconds of gravel clicks over a faint bed of noise (the car's). */
function rattleBuffer(ctx: AudioContext) {
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, rate * 2, rate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.04
  for (let k = 0; k < 900; k++) {
    const at = Math.floor(Math.random() * data.length)
    const decay = rate * (0.001 + 0.004 * Math.random())
    const level = 0.2 + 0.8 * Math.random() ** 2
    for (let j = 0; j < decay * 4 && at + j < data.length; j++) data[at + j] += (Math.random() * 2 - 1) * level * Math.exp(-j / decay)
  }
  return buffer
}

function noiseBuffer(ctx: AudioContext) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}
