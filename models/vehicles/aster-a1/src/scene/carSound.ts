import { listenerMix, newListener, newMix, soundMix, type ListenerMix, type SoundFrame, type SoundMix } from '../sim/sound.ts'
import workletUrl from './engineWorklet.ts?worker&url'

/**
 * The test drive's sound through Web Audio (TEST_DRIVE 11), made as it plays, so it needs no sound files:
 *
 * - **Engine:** the physical model of this engine (sim/engineVoice.ts) in an AudioWorklet: three cylinders firing
 *   1-3-2, their pulses through the exhaust's pipes and silencers, the intake and the block, mixed for where the
 *   camera is (`listenerMix`). Where AudioWorklet is missing, a sawtooth at the firing frequency (rpm / 40 Hz) with
 *   a square an octave down, through a lowpass that opens with load, stands in.
 * - **Starter:** a buzzing square while the key is turned.
 * - **Tyres:** squeal (noise through a narrow band, with a sine at its centre) past the grip on hard ground;
 *   crunch (noise, mid band) on loose ground.
 * - **Road roar and wind:** low and wide noise growing with speed.
 * - **Knocks:** a short falling thump for a bump stop or the underbody touching, a heavier one for a solid.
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

export class CarSound {
  readonly context: AudioContext
  private readonly master: GainNode
  private readonly engineSaw: OscillatorNode
  private readonly engineSub: OscillatorNode
  private readonly engineTone: BiquadFilterNode
  private readonly engineGain: GainNode
  private readonly starter: OscillatorNode
  private readonly starterGain: GainNode
  private readonly squealBand: BiquadFilterNode
  private readonly squealSine: OscillatorNode
  private readonly squealGain: GainNode
  private readonly crunchGain: GainNode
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

    // Starter.
    this.starterGain = gain(ctx, 0)
    this.starter = osc(ctx, 'square', 190)
    const starterBand = ctx.createBiquadFilter()
    starterBand.type = 'bandpass'
    starterBand.frequency.value = 600
    this.starter.connect(starterBand).connect(this.starterGain).connect(this.carBus)

    // Noise for the tyres, road and wind.
    const noise = ctx.createBufferSource()
    noise.buffer = noiseBuffer(ctx)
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
    noise.connect(filter(ctx, 'bandpass', 1400, 0.6)).connect(this.crunchGain).connect(this.carBus)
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
    this.master.gain.setTargetAtTime(silent ? 0 : this.volume, t, silent ? 0.08 : SMOOTH)
    if (silent) return
    const l = this.listener
    this.distance.gain.setTargetAtTime(l.gain, t, SMOOTH_PLACE)
    this.air.frequency.setTargetAtTime(l.cutoff, t, SMOOTH_PLACE)
    if (this.voice) {
      const p = this.voice.parameters
      const v = this.params ??= {
        rpm: p.get('rpm')!, load: p.get('load')!, throttle: p.get('throttle')!, firing: p.get('firing')!,
        exhaust: p.get('exhaust')!, intake: p.get('intake')!, block: p.get('block')!,
      }
      v.rpm.setTargetAtTime(m.rpm * pitch, t, SMOOTH_REVS)
      v.load.setTargetAtTime(m.load, t, SMOOTH_REVS)
      v.throttle.setTargetAtTime(m.throttle, t, SMOOTH_REVS)
      v.firing.setValueAtTime(m.firing ? 1 : 0, t)
      v.exhaust.setTargetAtTime(l.exhaust, t, SMOOTH_PLACE)
      v.intake.setTargetAtTime(l.intake, t, SMOOTH_PLACE)
      v.block.setTargetAtTime(l.block, t, SMOOTH_PLACE)
      this.voiceGain.gain.setTargetAtTime(VOICE_GAIN, t, SMOOTH)
    }
    const hz = Math.max(8, m.engineHz * pitch)
    this.engineSaw.frequency.setTargetAtTime(hz, t, SMOOTH_REVS)
    this.engineSub.frequency.setTargetAtTime(hz / 2, t, SMOOTH_REVS)
    this.engineTone.frequency.setTargetAtTime(m.tone * pitch, t, SMOOTH)
    this.engineGain.gain.setTargetAtTime(m.engine * 0.5, t, SMOOTH)
    this.starterGain.gain.setTargetAtTime(m.starter * 0.25, t, SMOOTH)
    this.starter.frequency.setTargetAtTime(190 * pitch, t, SMOOTH)
    this.squealBand.frequency.setTargetAtTime(m.squealHz * pitch, t, SMOOTH)
    this.squealSine.frequency.setTargetAtTime(m.squealHz * pitch, t, SMOOTH)
    this.squealGain.gain.setTargetAtTime(m.squeal * 0.35, t, SMOOTH)
    this.crunchGain.gain.setTargetAtTime(m.crunch * 0.25, t, SMOOTH)
    this.roadGain.gain.setTargetAtTime(m.road * 0.5, t, SMOOTH_ROAD)
    this.windGain.gain.setTargetAtTime(m.wind * 0.25, t, SMOOTH_ROAD)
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

/** Two seconds of white noise, looped. */
function noiseBuffer(ctx: AudioContext) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}
