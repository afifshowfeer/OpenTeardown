import { CHOSEN_MIX, FIRINGS_PER_REV, newTruckListener, newTruckMix, PLACE_LEVEL, sliderLevel, TRUCK_SOUND, truckListener, truckMix, type SoundEvents, type TruckListener, type TruckMix } from '../sim/truckSound.ts'
import type { Truck } from '../sim/truck.ts'
import { STEMS, type Stem, type TruckVoiceParams } from '../sim/truckVoice.ts'
import workletUrl from './truckWorklet.ts?worker&url'
import clunkUrl from '../../sounds/clunk.wav?url'
import puffUrl from '../../sounds/puff.wav?url'
import purgeUrl from '../../sounds/purge.wav?url'
import releaseUrl from '../../sounds/release.wav?url'

/**
 * The Titan's sound through Web Audio (TRUCK_REVAMP.md phase 10; first made in TRUCK.md phase 10):
 *
 * - **Engine:** the V6's voice in an AudioWorklet (truckWorklet.ts), in six parts. Each part has its level and its side for where
 *   the camera is (sim/truckSound.ts `truckListener`), then goes through the place it is heard in: outside, the ground's and the
 *   yard's echoes; in the cab, its walls, its boom and its own short echoes. Where AudioWorklet is missing, a sawtooth at the
 *   firing frequency (rpm / 20 Hz) stands in.
 * - **Mechanisms** (from `SoundEvents`, so a replay sounds as it looks): the air's hisses and the clunks are four short
 *   recordings (sounds/, CREDITS.md); the gear grind, the clutch brake's squeal, ABS and the indicators' relay are made here.
 *   They join the engine's `air` and `rest` parts, and so are placed with them. The low air buzzer is on the dash.
 * - **Tyres, road and wind:** the car's (aster-a1 scene/carSound.ts), scaled for the truck's load.
 *
 * Slow motion lowers the pitch as the car's does and draws out the mechanisms' sounds; paused, in the menu or muted, it fades
 * out. In the Engine view (`true to the crank`) slow motion slows the crank itself, so that each cylinder is heard as it is seen.
 * Made as the view opens, suspended; resumed by the first key, touch or click (useTruckSound.ts).
 */

const SMOOTH = 0.015
const SMOOTH_REVS = 0.006
const SMOOTH_PLACE = 0.03
const SMOOTH_ROAD = 0.045
/** The level into the limiter, and the volume's scale after it: at the usual volume (0.7) the loudest moment, full load heard from
 *  behind, stays just under the most a browser can play, as in the listening test. */
const INTO_LIMITER = 0.7
const HEADROOM = 0.88
/** No two hisses of the brake chambers nearer than this, s: what they let go meanwhile is in the next. */
const HISS_APART = 0.12
/** Below this many turns a minute the voice keeps to the drawn crank (the Engine view in slow motion). */
const KEEP_TO_CRANK = 150

const RECORDINGS = { release: releaseUrl, purge: purgeUrl, puff: puffUrl, clunk: clunkUrl }
type Recording = keyof typeof RECORDINGS

/** Echoes, s, then their level left and right: the ground and the yard outside; the cab's own walls. */
const ECHO = {
  outside: [[0.0052, 0.36, 0.3], [0.0127, 0.16, 0.24], [0.0213, 0.2, 0.13], [0.0371, 0.09, 0.13], [0.0533, 0.1, 0.06]],
  cab: [[0.0008, 0.22, 0.12], [0.0013, 0.1, 0.2], [0.0067, 0.26, 0.2], [0.0098, 0.16, 0.22]],
}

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

type VoiceParam = keyof TruckVoiceParams

export class TruckSound {
  readonly context: AudioContext
  /** Everything heard, into the limiter; then the volume, after it, so that turning it up does not squeeze the sound. */
  private readonly bus: GainNode
  private readonly master: GainNode
  /** The parts' way in (the voice's outputs and the one-shots), their level and side, in `STEMS`' order. */
  private readonly stems: GainNode[]
  private readonly sides: StereoPannerNode[]
  private readonly outside: GainNode
  private readonly inCab: GainNode
  /** The air between the truck and the ear. */
  private readonly air: BiquadFilterNode
  private readonly distance: GainNode
  /** The road under it: tyres, gravel, roar. */
  private readonly road: BiquadFilterNode
  private readonly noise: AudioBuffer
  private voice: AudioWorkletNode | null = null
  private params: Record<VoiceParam, AudioParam> | null = null
  private readonly recordings: Partial<Record<Recording, AudioBuffer>> = {}
  private readonly saw: OscillatorNode
  private readonly sawTone: BiquadFilterNode
  private readonly sawGain: GainNode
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
  private relayWas = false
  private letGo = 0
  private hissed = -1
  private closed = false

  constructor() {
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    this.context = ctx
    this.bus = gain(ctx, INTO_LIMITER)
    this.master = gain(ctx, 0)
    const limit = ctx.createDynamicsCompressor()
    limit.threshold.value = -10
    limit.knee.value = 8
    limit.ratio.value = 6
    limit.attack.value = 0.003
    limit.release.value = 0.15
    this.bus.connect(limit).connect(this.master)
    ceiling(ctx, this.master).connect(ctx.destination)
    this.air = filter(ctx, 'lowpass', 18000, 0.5)
    this.distance = gain(ctx, 1)
    this.air.connect(this.distance).connect(this.bus)
    this.road = filter(ctx, 'lowpass', 18000, 0.5)
    this.road.connect(this.distance)

    // The parts: into the place they are heard in. The exhaust and the rumble also set the cab booming.
    const heavy = gain(ctx, 1), light = gain(ctx, 1)
    this.stems = STEMS.map(() => gain(ctx, 0))
    this.sides = STEMS.map((s, i) => {
      const side = ctx.createStereoPanner()
      this.stems[i].connect(side).connect(s === 'exhaust' || s === 'rumble' ? heavy : light)
      return side
    })
    this.outside = gain(ctx, 0)
    this.outside.connect(this.air)
    const open = onePole(ctx, 9000)
    heavy.connect(open)
    light.connect(open)
    open.connect(this.outside)
    echoes(ctx, open, 3800, ECHO.outside).connect(this.outside)
    this.inCab = gain(ctx, 0)
    this.inCab.connect(this.bus)
    // Through the cab's walls: the highs go, and the box booms.
    const walls = onePole(ctx, 5200), wallsOut = gain(ctx, 1), through = gain(ctx, 0.16)
    heavy.connect(walls)
    light.connect(walls)
    walls.connect(onePole(ctx, 2600)).connect(gain(ctx, 0.75)).connect(wallsOut)
    heavy.connect(through)
    light.connect(through)
    through.connect(wallsOut)
    for (const [hz, q] of [[74, 3], [118, 4], [171, 4]]) heavy.connect(resonance(ctx, hz, q)).connect(gain(ctx, 0.17)).connect(wallsOut)
    wallsOut.connect(this.inCab)
    echoes(ctx, wallsOut, 1800, ECHO.cab).connect(this.inCab)

    // Engine: the oscillator stands in until the voice has loaded.
    this.sawTone = filter(ctx, 'lowpass', 400, 2)
    this.sawGain = gain(ctx, 0)
    this.saw = osc(ctx, 'sawtooth', 30)
    this.saw.connect(this.sawTone).connect(this.sawGain).connect(this.stem('exhaust'))
    void this.loadRecordings()
    void this.loadVoice()

    const noise = ctx.createBufferSource()
    this.noise = noise.buffer = noiseBuffer(ctx)
    noise.loop = true
    noise.start()

    // ABS: the modulators' valves chattering, noise gated by a square at 9 Hz.
    this.absGain = gain(ctx, 0)
    const chatter = gain(ctx, 0)
    const lfo = osc(ctx, 'square', 9)
    lfo.connect(gain(ctx, 0.5)).connect(chatter.gain)
    noise.connect(filter(ctx, 'highpass', 2500, 0.7)).connect(chatter).connect(this.absGain).connect(this.stem('air'))
    // The low air buzzer is on the dash, by the driver: straight to the master, not through the truck's distance.
    this.buzzerGain = gain(ctx, 0)
    osc(ctx, 'square', TRUCK_SOUND.buzzer).connect(filter(ctx, 'lowpass', 1800, 0.7)).connect(this.buzzerGain).connect(this.bus)
    // The reversing beeper is on the back of the frame.
    this.beeperGain = gain(ctx, 0)
    osc(ctx, 'sine', TRUCK_SOUND.beeper.hz).connect(this.beeperGain).connect(this.road)

    // Tyres, gravel, road and wind (the car's).
    this.squealBand = filter(ctx, 'bandpass', TRUCK_SOUND.squeal.pitch, 12)
    this.squealGain = gain(ctx, 0)
    noise.connect(this.squealBand).connect(gain(ctx, 3)).connect(this.squealGain).connect(this.road)
    this.squealSine = osc(ctx, 'sine', TRUCK_SOUND.squeal.pitch)
    this.squealSine.connect(gain(ctx, 0.12)).connect(this.squealGain)
    this.crunchBand = filter(ctx, 'bandpass', 1400, 0.6)
    this.crunchGain = gain(ctx, 0)
    noise.connect(this.crunchBand).connect(this.crunchGain).connect(this.road)
    this.rattle = ctx.createBufferSource()
    this.rattle.buffer = rattleBuffer(ctx)
    this.rattle.loop = true
    this.rattle.start()
    this.rattleGain = gain(ctx, 0)
    this.rattle.connect(filter(ctx, 'highpass', 600, 0.5)).connect(this.rattleGain).connect(this.road)
    this.roadGain = gain(ctx, 0)
    noise.connect(filter(ctx, 'lowpass', 200, 0.7)).connect(this.roadGain).connect(this.road)
    this.windGain = gain(ctx, 0)
    noise.connect(filter(ctx, 'bandpass', 600, 0.4)).connect(this.windGain).connect(this.bus)
  }

  /** Where a sound joins one of the parts. */
  private stem(s: Stem) { return this.stems[STEMS.indexOf(s)] }

  private async loadRecordings() {
    await Promise.all((Object.keys(RECORDINGS) as Recording[]).map(async (k) => {
      try {
        const file = await fetch(RECORDINGS[k])
        if (!file.ok) throw new Error(`${file.status}`)
        const buffer = await this.context.decodeAudioData(await file.arrayBuffer())
        if (!this.closed) this.recordings[k] = buffer
      } catch (e) {
        if (!this.closed) console.warn(`Truck sound: the recording "${k}" could not load, so it stays silent.`, e)
      }
    }))
  }

  private async loadVoice() {
    const ctx = this.context
    if (!ctx.audioWorklet) return
    try {
      await ctx.audioWorklet.addModule(workletUrl)
      if (this.closed) return
      this.voice = new AudioWorkletNode(ctx, 'titan-engine', { numberOfInputs: 0, numberOfOutputs: STEMS.length, outputChannelCount: STEMS.map(() => 1) })
      this.stems.forEach((g, i) => this.voice!.connect(g, i))
      this.saw.stop()
      this.sawGain.disconnect()
    } catch (e) {
      if (this.closed) return
      console.warn('Engine sound: the physical model could not load, so a simpler one plays.', e)
    }
  }

  get physical() {
    return this.voice !== null && Object.keys(this.recordings).length === Object.keys(RECORDINGS).length
  }

  /** Where the listener is: in the cab, or `distance` m from the engine (the rest: sim/truckSound.ts `truckListener`). */
  setListener(cab: boolean, distance: number, left: number, ahead: number, across: number) {
    truckListener(cab, distance, left, ahead, across, this.listener)
  }

  resume() {
    if (this.context.state !== 'running' && !this.closed) void this.context.resume().catch(() => {})
  }

  setVolume(volume: number) {
    this.volume = volume
  }

  /**
   * The frame's sound from the truck, and the mechanisms' sounds since the last frame (cleared here). `timeScale` lowers
   * the pitch in slow motion, or with `trueCrank` slows the crank itself; `silent` fades everything out.
   */
  update(t: Truck, events: SoundEvents, timeScale: number, silent: boolean, trueCrank = false) {
    if (this.closed) return
    const now = this.context.currentTime
    const pitch = timeScale < 1 ? 0.55 + 0.45 * timeScale : 1
    glide(this.master.gain, silent ? 0 : this.volume * HEADROOM, now, silent ? 0.08 : SMOOTH)
    if (silent) {
      events.clear()
      return
    }
    const m = truckMix(t, this.mix)
    const l = this.listener
    for (let i = 0; i < STEMS.length; i++) {
      // A panner takes 3 dB off what is in the middle.
      glide(this.stems[i].gain, l.level[i] * SLIDERS[i] * Math.SQRT2, now, SMOOTH_PLACE)
      glide(this.sides[i].pan, l.side[i], now, SMOOTH_PLACE)
    }
    glide(this.outside.gain, l.cab ? 0 : PLACE_LEVEL.outside, now, SMOOTH_PLACE)
    glide(this.inCab.gain, l.cab ? PLACE_LEVEL.cab : 0, now, SMOOTH_PLACE)
    glide(this.distance.gain, l.gain, now, SMOOTH_PLACE)
    glide(this.air.frequency, l.cutoff, now, SMOOTH_PLACE)
    glide(this.road.frequency, l.road, now, SMOOTH_PLACE)
    if (this.voice) {
      const p = this.voice.parameters
      const v = this.params ??= {
        rpm: p.get('rpm')!, load: p.get('load')!, burning: p.get('burning')!, boost: p.get('boost')!, stage: p.get('stage')!, input: p.get('input')!,
        gears: p.get('gears')!, starter: p.get('starter')!, dump: p.get('dump')!, crank: p.get('crank')!,
      }
      const slow = trueCrank ? timeScale : pitch, rpm = m.rpm * slow
      glide(v.rpm, rpm, now, SMOOTH_REVS)
      glide(v.load, m.load, now, SMOOTH_REVS)
      glide(v.boost, m.boost, now, SMOOTH)
      glide(v.input, m.input * slow, now, SMOOTH)
      glide(v.gears, m.gears, now, SMOOTH)
      put(v.burning, m.burning ? 1 : 0, now)
      put(v.stage, m.stage, now)
      put(v.starter, m.starter ? 1 : 0, now)
      put(v.crank, trueCrank && rpm < KEEP_TO_CRANK ? ((t.engine.crank * 180) / Math.PI) % 720 : -1, now)
      if (events.dump > 0) {
        v.dump.setValueAtTime(Math.min(1, events.dump), now)
        v.dump.setValueAtTime(0, now + 0.05)
      }
    } else {
      glide(this.saw.frequency, Math.max(8, (m.rpm / 60) * FIRINGS_PER_REV * pitch), now, SMOOTH_REVS)
      glide(this.sawTone.frequency, (300 + 1400 * m.load) * pitch, now, SMOOTH)
      glide(this.sawGain.gain, m.rpm > 50 ? 0.12 + 0.25 * m.load : 0, now, SMOOTH)
    }
    if (m.relay !== this.relayWas) {
      this.relayWas = m.relay
      if (l.cab) this.relay(m.relay)
    }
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
    if (e.knocks) {
      this.grind(e.grind, pitch, s)
      this.play('clunk', 'rest', 0.3, 1.6 * pitch)
    }
    if (e.collarIn) this.play('clunk', 'rest', 0.55, 0.62 * pitch)
    if (e.collarOut) this.play('clunk', 'rest', 0.18, 1.1 * pitch)
    if (e.range) this.play('puff', 'air', 0.5, 0.9 * pitch)
    if (e.split) this.play('puff', 'air', 0.35, 1.25 * pitch)
    if (e.purge) this.play('purge', 'air', 0.5, pitch)
    if (e.springOff) this.play('release', 'air', 0.75, 0.94 * pitch)
    if (e.springOn) this.play('release', 'air', 0.9, 0.8 * pitch)
    if (e.springOff || e.springOn) this.play('clunk', 'rest', 0.35, 0.5 * pitch, 0.05 * s)
    this.letGo += e.release
    const now = this.context.currentTime
    if (this.letGo > TRUCK_SOUND.releaseFloor && now - this.hissed > HISS_APART) {
      this.play('release', 'air', Math.min(0.5, 0.1 + 0.05 * this.letGo), 1.25 * pitch)
      this.letGo = 0
      this.hissed = now
    }
    if (e.locksIn || e.frontIn) {
      this.play('puff', 'air', 0.3, 1.1 * pitch)
      this.play('clunk', 'rest', 0.45, 0.5 * pitch)
    }
    if (e.locksOut || e.frontOut) this.play('clunk', 'rest', 0.25, 0.6 * pitch)
    if (e.shunt > 0.1) this.play('clunk', 'rest', 0.4 * e.shunt, 0.45 * pitch)
    if (e.clutchBrake) this.squeak(pitch, s)
  }

  /** A recording, once, into one of the parts, `after` s from now. */
  private play(name: Recording, into: Stem, level: number, speed: number, after = 0) {
    const buffer = this.recordings[name]
    if (!buffer) return
    const ctx = this.context, src = ctx.createBufferSource(), g = gain(ctx, level)
    src.buffer = buffer
    src.playbackRate.value = speed
    src.connect(g).connect(this.stem(into))
    src.start(ctx.currentTime + after)
    src.onended = () => g.disconnect()
  }

  /** The indicators' relay on the dash: its tick as the lamps light, its tock as they go out (the car's). */
  private relay(on: boolean) {
    const ctx = this.context, t = ctx.currentTime, src = ctx.createBufferSource(), g = gain(ctx, 0)
    src.buffer = this.noise
    src.connect(filter(ctx, 'bandpass', on ? 3100 : 2100, 2.2)).connect(g).connect(this.bus)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(on ? 0.4 : 0.3, t + 0.001)
    g.gain.exponentialRampToValueAtTime(0.0005, t + (on ? 0.022 : 0.03))
    src.start(t, Math.random() * 1.5, 0.05)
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
    band.connect(g).connect(this.stem('rest'))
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
    o.connect(g).connect(this.stem('rest'))
    o.frequency.linearRampToValueAtTime(700 * pitch, t + d)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.08, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.001, t + d)
    o.stop(t + d + 0.05)
    o.onended = () => g.disconnect()
  }

  close() {
    this.closed = true
    void this.context.close()
  }
}

/** The user's slider turns, in `STEMS`' order. */
const SLIDERS = STEMS.map((s) => sliderLevel(CHOSEN_MIX[s]))

/** Sets a parameter at once, if it is not there already. */
function put(p: AudioParam, value: number, t: number) {
  if (!Number.isFinite(value) || sent.get(p) === value) return
  sent.set(p, value)
  p.setValueAtTime(value, t)
}

/** A ceiling for the peaks when the volume is turned right up: untouched up to 0.85, then ever harder to raise, never past 1. */
function ceiling(ctx: AudioContext, from: AudioNode) {
  const shape = ctx.createWaveShaper(), half = 1024, most = 2, curve = new Float32Array(2 * half + 1)
  for (let i = -half; i <= half; i++) {
    const x = (Math.abs(i) / half) * most, y = x < 0.85 ? x : 0.85 + 0.14 * Math.tanh((x - 0.85) / 0.14)
    curve[i + half] = Math.sign(i) * y
  }
  shape.curve = curve
  // The curve runs from −1 to 1: twice that comes in.
  from.connect(gain(ctx, 1 / most)).connect(shape)
  return shape
}

/** The gentlest lowpass, 6 dB an octave. */
function onePole(ctx: AudioContext, hz: number) {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / ctx.sampleRate)
  return ctx.createIIRFilter([k, 0], [1, k - 1])
}

/** A resonance that answers a steady tone at its note with that tone's own level. */
function resonance(ctx: AudioContext, hz: number, q: number) {
  const w = (2 * Math.PI * hz) / ctx.sampleRate, r = Math.exp(-w / (2 * q))
  return ctx.createIIRFilter([2 * Math.sin(w) * (1 - r), 0, 0], [1, -2 * r * Math.cos(w), r * r])
}

/** The echoes of what `from` gives, duller than it (`hz`): `taps` are s, then the level left and right. */
function echoes(ctx: AudioContext, from: AudioNode, hz: number, taps: number[][]) {
  const both = gain(ctx, 1)
  both.channelCount = 1
  both.channelCountMode = 'explicit'
  const room = ctx.createConvolver(), rate = ctx.sampleRate
  const answer = ctx.createBuffer(2, Math.ceil((taps[taps.length - 1][0] + 0.001) * rate), rate)
  for (const [s, left, right] of taps) {
    answer.getChannelData(0)[Math.round(s * rate)] += left
    answer.getChannelData(1)[Math.round(s * rate)] += right
  }
  room.normalize = false
  room.buffer = answer
  from.connect(both).connect(onePole(ctx, hz)).connect(room)
  return room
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
