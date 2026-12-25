import { listenerMix, newListener, newMix, soundMix, type ListenerMix, type SoundFrame, type SoundMix } from '../sim/sound.ts'
import type { EffectsOut } from '../sim/effects.ts'
import workletUrl from './engineWorklet.ts?worker&url'
import { noteProblem, shown } from '../ui/loadWatch.ts'

/**
 * The test drive's sound through Web Audio (TEST_DRIVE 11), made as it plays, so it needs no sound files:
 *
 * - **Engine:** the physical model of this engine (sim/engineVoice.ts) in an AudioWorklet: three cylinders firing
 *   1-3-2, their pulses through the exhaust's pipes and silencers, the intake and the block, mixed for where the
 *   camera is (`listenerMix`). Where AudioWorklet is missing, a sawtooth at the firing frequency (rpm / 40 Hz) with
 *   a square an octave down, through a lowpass that opens with load, stands in.
 * - **Starting:** the engine's own model turning over on the starter (compression pulses, no firing); the buzzing
 *   square that stood in for the starter motor sounded like a beep and was taken out (2026-12-16).
 * - **Tyres:** squeal (noise through a narrow band, with a sine at its centre) past the grip on hard ground;
 *   crunch (noise, mid band) on loose ground.
 * - **Road roar and wind:** low and wide noise growing with speed.
 * - **Indicator relay:** a short click of filtered noise as it closes, and a duller one as it opens.
 * - **Knocks:** a short falling thump for a bump stop or the underbody touching, a heavier one for a solid.
 * - **The ground (world revamp phase 7):** the crunch's band follows the surface (gravel bright, mud low); gravel rattles
 *   (a loop of small clicks, faster with speed); thrown stones ping in the wheel arches; the underside scrapes; a wheel
 *   going into a puddle splashes, and wading hisses. From sim/effects.ts, so a replay sounds as it looks.
 *
 * A browser only lets sound start after the person has pressed something. `CarSound` is made as the test drive
 * opens, suspended, so the engine's worklet has loaded by the time it is heard, and resumed by the first key, touch
 * or click (TestDriveRig).
 *
 * **Latency** (sound late after the action, worst on phones): the frame's levels go in as targets the audio thread
 * glides to. The glides are short (`SMOOTH`, 15 ms; revs 6 ms), just enough to hide the steps between frames, so the
 * sound answers a pedal within a frame or two on top of the device's own output delay.
 */

/** Time constants of the glides to each frame's levels, s: levels, revs and load, where the listener is, road and wind. */
const SMOOTH = 0.015
const SMOOTH_REVS = 0.006
const SMOOTH_PLACE = 0.03
const SMOOTH_ROAD = 0.045
/** The physical model's level into the mix (its full-load output is about 0.15 rms). */
const VOICE_GAIN = 2.2

/** Where each parameter was last sent. */
const sent = new WeakMap<AudioParam, number>()

/**
 * Glides a parameter to `value`, unless it is on its way there already: twenty of these a frame took a phone's main
 * thread nearly a millisecond, most of them to say what the last frame said.
 */
function glide(p: AudioParam, value: number, t: number, smooth: number) {
  // A value that is not a number throws, and the throw stopped the whole frame: the island's warm-up and the drawing too
  // (a phone stayed on the sky's colour, 2026-12-25). Left out; `update` says once which it was.
  if (!Number.isFinite(value)) return
  const last = sent.get(p)
  if (last !== undefined && Math.abs(value - last) <= Math.abs(last) * 0.002) return
  sent.set(p, value)
  p.setTargetAtTime(value, t, smooth)
}

export class CarSound {
  readonly context: AudioContext
  private readonly master: GainNode
  private readonly engineSaw: OscillatorNode
  private readonly engineSub: OscillatorNode
  private readonly engineTone: BiquadFilterNode
  private readonly engineGain: GainNode
  private readonly squealBand: BiquadFilterNode
  private readonly squealSine: OscillatorNode
  private readonly squealGain: GainNode
  private readonly crunchGain: GainNode
  private readonly crunchBand: BiquadFilterNode
  private readonly rattleGain: GainNode
  private readonly rattle: AudioBufferSourceNode
  private readonly scrapeGain: GainNode
  private readonly scrapeBand: BiquadFilterNode
  private readonly wadeGain: GainNode
  /** Real time (s) before which no more pings are started this frame, so a spray of stones does not swamp the mix. */
  private pingFree = 0
  private readonly roadGain: GainNode
  private readonly windGain: GainNode
  /** Everything heard from the car (all but the wind), through the listener's lowpass and distance gain. */
  private readonly carBus: GainNode
  private readonly air: BiquadFilterNode
  private readonly distance: GainNode
  /** The physical engine, once its worklet has loaded. */
  private voice: AudioWorkletNode | null = null
  private readonly voiceGain: GainNode
  /** The worklet's parameters, looked up once (a Map lookup per parameter per frame otherwise). */
  private params: Record<'rpm' | 'load' | 'throttle' | 'firing' | 'exhaust' | 'intake' | 'block', AudioParam> | null = null
  private readonly mix: SoundMix = newMix()
  private readonly listener: ListenerMix = newListener()
  private readonly noise: AudioBuffer
  private volume = 0.6
  private closed = false

  constructor() {
    // 'interactive' asks for the smallest output buffer the device allows (the default, said outright).
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    this.context = ctx
    this.master = gain(ctx, 0)
    // A gentle limiter: a bump stop on full throttle must not clip.
    const limit = ctx.createDynamicsCompressor()
    limit.threshold.value = -10
    limit.knee.value = 8
    limit.ratio.value = 6
    limit.attack.value = 0.003
    limit.release.value = 0.15
    this.master.connect(limit).connect(ctx.destination)
    this.carBus = gain(ctx, 1)
    this.air = filter(ctx, 'lowpass', 18000, 0.5)
    this.distance = gain(ctx, 1)
    this.carBus.connect(this.air).connect(this.distance).connect(this.master)

    // Engine: the oscillators stand in until the physical model has loaded (and for good where it cannot).
    this.engineTone = ctx.createBiquadFilter()
    this.engineTone.type = 'lowpass'
    this.engineTone.Q.value = 2.5
    this.engineGain = gain(ctx, 0)
    this.engineTone.connect(this.engineGain).connect(this.carBus)
    this.voiceGain = gain(ctx, 0)
    this.voiceGain.connect(this.carBus)
    void this.loadVoice()
    this.engineSaw = osc(ctx, 'sawtooth', 30)
    this.engineSaw.connect(this.engineTone)
    this.engineSub = osc(ctx, 'square', 15)
    this.engineSub.connect(gain(ctx, 0.35)).connect(this.engineTone)

    // Noise for the tyres, road and wind.
    const noise = ctx.createBufferSource()
    this.noise = noise.buffer = noiseBuffer(ctx)
    noise.loop = true
    noise.start()

    this.squealBand = ctx.createBiquadFilter()
    this.squealBand.type = 'bandpass'
    this.squealBand.Q.value = 12
    this.squealGain = gain(ctx, 0)
    noise.connect(this.squealBand).connect(gain(ctx, 3)).connect(this.squealGain).connect(this.carBus)
    this.squealSine = osc(ctx, 'sine', 780)
    this.squealSine.connect(gain(ctx, 0.12)).connect(this.squealGain)

    this.crunchGain = gain(ctx, 0)
    this.crunchBand = filter(ctx, 'bandpass', 1400, 0.6)
    noise.connect(this.crunchBand).connect(this.crunchGain).connect(this.carBus)
    // Gravel: a loop of small clicks, played faster with speed.
    this.rattle = ctx.createBufferSource()
    this.rattle.buffer = rattleBuffer(ctx)
    this.rattle.loop = true
    this.rattle.start()
    this.rattleGain = gain(ctx, 0)
    this.rattle.connect(filter(ctx, 'highpass', 700, 0.5)).connect(this.rattleGain).connect(this.carBus)
    // The underside on the ground: a rough, mid noise whose band rises with speed.
    this.scrapeBand = filter(ctx, 'bandpass', 700, 1.4)
    this.scrapeGain = gain(ctx, 0)
    noise.connect(this.scrapeBand).connect(this.scrapeGain).connect(this.carBus)
    // Wading: water rushing past the tyres.
    this.wadeGain = gain(ctx, 0)
    noise.connect(filter(ctx, 'lowpass', 1100, 0.5)).connect(this.wadeGain).connect(this.carBus)
    this.roadGain = gain(ctx, 0)
    noise.connect(filter(ctx, 'lowpass', 260, 0.7)).connect(this.roadGain).connect(this.carBus)
    this.windGain = gain(ctx, 0)
    noise.connect(filter(ctx, 'bandpass', 700, 0.4)).connect(this.windGain).connect(this.master)
  }

  /** Loads the engine's physical model; until it is running (or if it cannot), the oscillators play. */
  private async loadVoice() {
    const ctx = this.context
    if (!ctx.audioWorklet) return
    try {
      await ctx.audioWorklet.addModule(workletUrl)
      if (this.closed) return
      this.voice = new AudioWorkletNode(ctx, 'aster-engine', { numberOfInputs: 0, outputChannelCount: [1] })
      this.voice.connect(this.voiceGain)
      this.engineSaw.stop()
      this.engineSub.stop()
      this.engineGain.disconnect()
    } catch (e) {
      console.warn('Engine sound: the physical model could not load, so a simpler one plays.', e)
    }
  }

  /** True once the physical model is playing. */
  get physical() {
    return this.voice !== null
  }

  /**
   * Where the listener is: in the cabin (bonnet camera), or `distance` m from the car, `behind` the cosine between
   * the car's rear and the direction to the camera (see `listenerMix`).
   */
  setListener(cabin: boolean, distance: number, behind: number) {
    listenerMix(cabin, distance, behind, this.listener)
  }

  /** Resumes the context (browsers start it suspended until a press; iOS also after a call or another app). */
  resume() {
    if (this.context.state !== 'running' && !this.closed) void this.context.resume().catch(() => {})
  }


  setVolume(volume: number) {
    this.volume = volume
  }

  /**
   * Sets the sound from a frame. `timeScale` lowers the pitch in slow motion (as a slowed recording would, but
   * gentler, so the note stays recognisable); `silent` fades everything out (paused, muted, closed).
   */
  update(f: SoundFrame, timeScale: number, silent: boolean) {
    if (this.closed) return
    const t = this.context.currentTime
    const m = soundMix(f, this.mix)
    const pitch = timeScale < 1 ? 0.55 + 0.45 * timeScale : 1
    glide(this.master.gain, silent ? 0 : this.volume, t, silent ? 0.08 : SMOOTH)
    if (silent) return
    const l = this.listener
    const bad = [...Object.entries(m), ...Object.entries(l).map(([k, v]) => [`listener ${k}`, v] as const)]
      .filter(([, v]) => typeof v === 'number' && !Number.isFinite(v))
    if (bad.length || !Number.isFinite(f.speed)) {
      noteProblem('sound', `Sound: not a number: ${bad.map(([k]) => k).join(', ') || 'speed'} (${shown({ speed: f.speed, rpm: f.rpm, timeScale })})`)
    }
    glide(this.distance.gain, l.gain, t, SMOOTH_PLACE)
    glide(this.air.frequency, l.cutoff, t, SMOOTH_PLACE)
    if (this.voice) {
      const p = this.voice.parameters
      const v = this.params ??= {
        rpm: p.get('rpm')!, load: p.get('load')!, throttle: p.get('throttle')!, firing: p.get('firing')!,
        exhaust: p.get('exhaust')!, intake: p.get('intake')!, block: p.get('block')!,
      }
      glide(v.rpm, m.rpm * pitch, t, SMOOTH_REVS)
      glide(v.load, m.load, t, SMOOTH_REVS)
      glide(v.throttle, m.throttle, t, SMOOTH_REVS)
      if (v.firing.value !== (m.firing ? 1 : 0)) v.firing.setValueAtTime(m.firing ? 1 : 0, t)
      glide(v.exhaust, l.exhaust, t, SMOOTH_PLACE)
      glide(v.intake, l.intake, t, SMOOTH_PLACE)
      glide(v.block, l.block, t, SMOOTH_PLACE)
      glide(this.voiceGain.gain, VOICE_GAIN, t, SMOOTH)
    }
    const hz = Math.max(8, m.engineHz * pitch)
    glide(this.engineSaw.frequency, hz, t, SMOOTH_REVS)
    glide(this.engineSub.frequency, hz / 2, t, SMOOTH_REVS)
    glide(this.engineTone.frequency, m.tone * pitch, t, SMOOTH)
    glide(this.engineGain.gain, m.engine * 0.5, t, SMOOTH)
    glide(this.squealBand.frequency, m.squealHz * pitch, t, SMOOTH)
    glide(this.squealSine.frequency, m.squealHz * pitch, t, SMOOTH)
    glide(this.squealGain.gain, m.squeal * 0.35, t, SMOOTH)
    glide(this.crunchGain.gain, m.crunch * 0.25, t, SMOOTH)
    glide(this.crunchBand.frequency, m.crunchHz * pitch, t, SMOOTH_ROAD)
    glide(this.rattleGain.gain, m.rattle * 0.3, t, SMOOTH)
    glide(this.rattle.playbackRate, (0.6 + Math.abs(f.speed) / 18) * pitch, t, SMOOTH_ROAD)
    glide(this.roadGain.gain, m.road * 0.5, t, SMOOTH_ROAD)
    glide(this.windGain.gain, m.wind * 0.25, t, SMOOTH_ROAD)
  }

  /**
   * The ground's own sounds from the effects (sim/effects.ts): stones hitting the arches, a scrape, a splash, wading. Call
   * after `update`, with the car's speed, m/s, and `silent` as there.
   */
  ground(out: EffectsOut, speed: number, timeScale: number, silent: boolean) {
    if (this.closed) return
    const t = this.context.currentTime
    const pitch = timeScale < 1 ? 0.55 + 0.45 * timeScale : 1
    glide(this.scrapeGain.gain, silent ? 0 : out.scrape * 0.45, t, SMOOTH)
    glide(this.scrapeBand.frequency, (450 + 70 * Math.min(speed, 15)) * pitch, t, SMOOTH_ROAD)
    glide(this.wadeGain.gain, silent ? 0 : out.wade * 0.4, t, SMOOTH_ROAD)
    if (silent) return
    if (out.splash > 0) this.splash(out.splash)
    // At most a few pings a frame, spread over it.
    for (let k = 0; k < Math.min(out.hits, 4); k++) if (t + k * 0.004 >= this.pingFree) this.ping(t + k * 0.004 + Math.random() * 0.012)
    if (out.hits) this.pingFree = t + 0.008
  }

  /** A stone striking the arch liner: a short bright tick. */
  private ping(at: number) {
    const ctx = this.context
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const band = filter(ctx, 'bandpass', 2400 + Math.random() * 2600, 6)
    const g = gain(ctx, 0)
    src.connect(band).connect(g).connect(this.carBus)
    const level = 0.25 + 0.35 * Math.random()
    g.gain.setValueAtTime(0, at)
    g.gain.linearRampToValueAtTime(level, at + 0.0008)
    g.gain.exponentialRampToValueAtTime(0.0005, at + 0.03)
    src.start(at, Math.random() * 1.5, 0.04)
    src.onended = () => g.disconnect()
  }

  /** A wheel going into water: a rush of noise falling away, with a low thump. `strength` 0 to 1. */
  private splash(strength: number) {
    const ctx = this.context
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const low = filter(ctx, 'lowpass', 2600, 0.6)
    const g = gain(ctx, 0)
    src.connect(low).connect(g).connect(this.carBus)
    low.frequency.setValueAtTime(2600, t)
    low.frequency.exponentialRampToValueAtTime(500, t + 0.5)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.7 * strength, t + 0.015)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6)
    src.start(t, Math.random() * 1.2, 0.65)
    src.onended = () => g.disconnect()
    this.knock(0.25 * strength)
  }

  /** A short knock: `strength` 0 to 1 (a bump stop about 0.5, a solid 1). */
  knock(strength: number) {
    if (this.closed) return
    const ctx = this.context
    const t = ctx.currentTime
    const o = osc(ctx, 'sine', 110)
    const g = gain(ctx, 0)
    o.connect(g).connect(this.carBus)
    o.frequency.setValueAtTime(110, t)
    o.frequency.exponentialRampToValueAtTime(38, t + 0.18)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.9 * Math.min(1, strength), t + 0.008)
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25)
    o.stop(t + 0.3)
    o.onended = () => g.disconnect()
  }

  /** The indicator relay: its tick as the lamps light, its tock as they go out. `level` 0 to 1: full in the cabin. */
  relay(on: boolean, level: number) {
    if (this.closed || level <= 0) return
    const ctx = this.context
    const t = ctx.currentTime
    const click = ctx.createBufferSource()
    click.buffer = this.noise
    const band = filter(ctx, 'bandpass', on ? 3100 : 2100, 2.2)
    const g = gain(ctx, 0)
    // Straight out: it is inside the car with the listener, not behind the bulkhead with the engine.
    click.connect(band).connect(g).connect(this.master)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime((on ? 0.55 : 0.42) * level, t + 0.001)
    g.gain.exponentialRampToValueAtTime(0.0005, t + (on ? 0.022 : 0.03))
    click.start(t, Math.random() * 1.5, 0.05)
    click.onended = () => g.disconnect()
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

/**
 * Two seconds of gravel: some 900 small clicks of noise at random times and strengths, each dying away in 1 to 5 ms,
 * over a faint bed of noise. Looped, and played faster with speed.
 */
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

/** Two seconds of white noise, looped. */
function noiseBuffer(ctx: AudioContext) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}
