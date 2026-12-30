import { listenerMix, newListener, newMix, soundMix, type ListenerMix, type SoundFrame, type SoundMix } from '../sim/sound.ts'
import { STEMS, type Stem, type VoiceParams } from '../sim/engineVoice.ts'
import type { EffectsOut } from '../sim/effects.ts'
import workletUrl from './engineWorklet.ts?worker&url'
import gearInUrl from '../../sounds/gear-in.wav?url'
import gearIn2Url from '../../sounds/gear-in-2.wav?url'
import gearOutUrl from '../../sounds/gear-out.wav?url'
import squealAUrl from '../../sounds/squeal-a.wav?url'
import squealBUrl from '../../sounds/squeal-b.wav?url'
import starterUrl from '../../sounds/starter.wav?url'
import { noteProblem, shown } from '@openteardown/drive/ui/loadWatch.ts'

/**
 * The test drive's sound through Web Audio (TEST_DRIVE 11): "warm hatch", candidate D of the listening test (docs/sound),
 * which the user picked.
 *
 * - **Voice:** the engine worked out from its crank, and the road under it (sim/engineVoice.ts), in an AudioWorklet, in six
 *   parts. Each part has its level and its side for where the camera is (`listenerMix`), then goes through the place it is
 *   heard in: outside, the ground's echoes; in the cabin, the bulkhead and the glass, the small box's boom and its own short
 *   echoes. Where AudioWorklet is missing, a simple stand-in plays (`StandIn`).
 * - **Recordings** (sounds/, CREDITS.md there): the starter, the gear lever, and two loops of tyre squeal for past the grip on
 *   hard ground. They join the voice's `rest` and `tyres` parts, and so are placed with them. The lever is heard as the frame's
 *   gear changes, so a replay sounds as it looks.
 * - **Made here:** the indicators' relay, in the cabin with the listener; a falling thump for a bump stop, the underbody or a
 *   solid; the underside's scrape; splashes and wading. The last three from sim/effects.ts, with the stones in the arches, which
 *   the voice plays.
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
/** A squeal takes hold, and lets go, over some hundredths of a second. */
const SQUEAL_ON = 0.019
const SQUEAL_OFF = 0.052
/** Each place's level into the limiter: the drive as a whole is as loud as before this voice, by measure (docs/sound/live.ts). */
const PLACE_LEVEL = { outside: 0.21, cabin: 0.17 }
/** The sounds made here, against the voice's own scale. */
const MADE_HERE = 2.9

const RECORDINGS = { starter: starterUrl, squealA: squealAUrl, squealB: squealBUrl, gearIn: gearInUrl, gearIn2: gearIn2Url, gearOut: gearOutUrl }
type Recording = keyof typeof RECORDINGS
/** If the engine takes longer to catch than the recording lasts, this part of it goes round, s. */
const STARTER_LOOP = [0.175, 0.468]

/** Echoes, s, then their level left and right: the ground and the road's edges outside; the cabin's own glass and roof. */
const ECHO = {
  outside: [[0.0041, 0.34, 0.27], [0.0113, 0.14, 0.2], [0.0197, 0.15, 0.1], [0.0353, 0.07, 0.1]],
  cabin: [[0.0006, 0.2, 0.12], [0.0011, 0.1, 0.2], [0.0047, 0.22, 0.17], [0.0071, 0.13, 0.18]],
}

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

/** Sets a parameter at once, if it is not there already. */
function put(p: AudioParam, value: number, t: number) {
  if (!Number.isFinite(value) || sent.get(p) === value) return
  sent.set(p, value)
  p.setValueAtTime(value, t)
}

export class CarSound {
  readonly context: AudioContext
  /** Everything heard, into the limiter; then the volume, after it, so that a fade does not change what the limiter does. */
  private readonly bus: GainNode
  private readonly master: GainNode
  /** The parts' way in (the voice's outputs and the recordings), their level and side, in `STEMS`' order. */
  private readonly stems: GainNode[]
  private readonly sides: StereoPannerNode[]
  private readonly outside: GainNode
  private readonly inCabin: GainNode
  /** The air between the car and the ear. */
  private readonly air: BiquadFilterNode
  private readonly distance: GainNode
  private voice: AudioWorkletNode | null = null
  /** The worklet's parameters, looked up once (a Map lookup per parameter per frame otherwise). */
  private params: Record<keyof VoiceParams, AudioParam> | null = null
  private standIn: StandIn | null = null
  private readonly recordings: Partial<Record<Recording, AudioBuffer>> = {}
  private squeal: { a: AudioBufferSourceNode; b: AudioBufferSourceNode; gainA: GainNode; gainB: GainNode } | null = null
  private wasSqueal = 0
  private starter: { source: AudioBufferSourceNode; level: GainNode } | null = null
  private gear: SoundFrame['gear'] | null = null
  private changes = 0
  /** Stones that have hit the arches so far. */
  private stones = 0
  /** Sounds made here that the ground makes, on the tyres' part. */
  private readonly made: GainNode
  private readonly scrapeGain: GainNode
  private readonly scrapeBand: BiquadFilterNode
  private readonly wadeGain: GainNode
  private readonly mix: SoundMix = newMix()
  private readonly listener: ListenerMix = newListener()
  private readonly noise: AudioBuffer
  private volume = 1
  private closed = false

  constructor() {
    // 'interactive' asks for the smallest output buffer the device allows (the default, said outright).
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    this.context = ctx
    this.bus = gain(ctx, 1)
    this.master = gain(ctx, 0)
    // A gentle limiter: a bump stop on full throttle must not clip.
    const limit = ctx.createDynamicsCompressor()
    limit.threshold.value = -10
    limit.knee.value = 8
    limit.ratio.value = 6
    limit.attack.value = 0.003
    limit.release.value = 0.15
    this.bus.connect(limit).connect(this.master).connect(ctx.destination)

    // The parts: into the place they are heard in. Through the bulkhead the highs go; all but the engine's ticking set the
    // cabin booming; the gear lever and the starter's relay are inside with the driver.
    const heavy = gain(ctx, 1), ticking = gain(ctx, 1), inside = gain(ctx, 1), into: Partial<Record<Stem, GainNode>> = { mech: ticking, rest: inside }
    this.stems = STEMS.map(() => gain(ctx, 0))
    this.sides = STEMS.map((s, i) => {
      const side = ctx.createStereoPanner()
      this.stems[i].connect(side).connect(into[s] ?? heavy)
      return side
    })
    this.air = filter(ctx, 'lowpass', 18000, 0.5)
    this.distance = gain(ctx, 1)
    this.outside = gain(ctx, 0)
    this.air.connect(this.distance).connect(this.outside).connect(this.bus)
    const open = onePole(ctx, 10000)
    for (const g of [heavy, ticking, inside]) g.connect(open)
    open.connect(this.air)
    echoes(ctx, open, 4000, ECHO.outside).connect(this.air)

    this.inCabin = gain(ctx, 0)
    this.inCabin.connect(this.bus)
    const box = gain(ctx, 1), walls = onePole(ctx, 3600), near = onePole(ctx, 9000), through = gain(ctx, 0.08)
    for (const g of [heavy, ticking]) g.connect(walls)
    walls.connect(onePole(ctx, 1700)).connect(gain(ctx, 0.92)).connect(box)
    inside.connect(near).connect(onePole(ctx, 6000)).connect(gain(ctx, 0.92)).connect(box)
    for (const g of [heavy, ticking, inside]) g.connect(through)
    through.connect(box)
    for (const [hz, q] of [[68, 2.6], [112, 3], [158, 3.4]]) heavy.connect(resonance(ctx, hz, q)).connect(gain(ctx, 0.2)).connect(box)
    box.connect(this.inCabin)
    echoes(ctx, box, 1500, ECHO.cabin).connect(this.inCabin)

    void this.loadRecordings()
    void this.loadVoice()

    const noise = ctx.createBufferSource()
    this.noise = noise.buffer = noiseBuffer(ctx)
    noise.loop = true
    noise.start()
    this.made = gain(ctx, MADE_HERE)
    this.made.connect(this.stem('tyres'))
    // The underside on the ground: a rough, mid noise whose band rises with speed.
    this.scrapeBand = filter(ctx, 'bandpass', 700, 1.4)
    this.scrapeGain = gain(ctx, 0)
    noise.connect(this.scrapeBand).connect(this.scrapeGain).connect(this.made)
    // Wading: water rushing past the tyres.
    this.wadeGain = gain(ctx, 0)
    noise.connect(filter(ctx, 'lowpass', 1100, 0.5)).connect(this.wadeGain).connect(this.made)
  }

  /** Where a sound joins one of the parts. */
  private stem(s: Stem) { return this.stems[STEMS.indexOf(s)] }

  private async loadRecordings() {
    const ctx = this.context
    await Promise.all((Object.keys(RECORDINGS) as Recording[]).map(async (k) => {
      try {
        const file = await fetch(RECORDINGS[k])
        if (!file.ok) throw new Error(`${file.status}`)
        const buffer = await ctx.decodeAudioData(await file.arrayBuffer())
        if (!this.closed) this.recordings[k] = buffer
      } catch (e) {
        if (!this.closed) console.warn(`Car sound: the recording "${k}" could not load, so it stays silent.`, e)
      }
    }))
    const { squealA, squealB } = this.recordings
    if (this.closed || !squealA || !squealB) return
    const loop = (buffer: AudioBuffer): [AudioBufferSourceNode, GainNode] => {
      const source = ctx.createBufferSource(), level = gain(ctx, 0)
      source.buffer = buffer
      source.loop = true
      source.connect(level).connect(this.stem('tyres'))
      source.start()
      return [source, level]
    }
    const [a, gainA] = loop(squealA), [b, gainB] = loop(squealB)
    this.squeal = { a, b, gainA, gainB }
  }

  /** Loads the voice; where it cannot run, the stand-in plays. */
  private async loadVoice() {
    const ctx = this.context
    try {
      if (!ctx.audioWorklet) throw new Error('no AudioWorklet here')
      await ctx.audioWorklet.addModule(workletUrl)
      if (this.closed) return
      this.voice = new AudioWorkletNode(ctx, 'aster-engine', { numberOfInputs: 0, numberOfOutputs: STEMS.length, outputChannelCount: STEMS.map(() => 1) })
      this.stems.forEach((g, i) => this.voice!.connect(g, i))
    } catch (e) {
      if (this.closed) return
      console.warn('Engine sound: the physical model could not load, so a simpler one plays.', e)
      this.standIn = new StandIn(ctx, this.noise, this.stem('exhaust'), this.stem('tyres'))
    }
  }

  /** True once the voice is playing and every recording is there. */
  get physical() {
    return this.voice !== null && this.squeal !== null && Object.keys(this.recordings).length === Object.keys(RECORDINGS).length
  }

  /**
   * Where the listener is: in the cabin (bonnet camera), or `distance` m from the car, `behind` the cosine between the car's
   * rear and the direction to the camera; `across` and `facing` how far the car's tail and right side point to its right
   * (see `listenerMix`).
   */
  setListener(cabin: boolean, distance: number, behind: number, across = 0, facing = 1) {
    listenerMix(cabin, distance, behind, across, facing, this.listener)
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
    this.turnOver(m.cranking && !silent, t, pitch)
    const moved = this.gear !== null && this.gear !== f.gear
    this.gear = f.gear
    if (silent) return
    const l = this.listener
    this.check(f, timeScale)
    // The lever: out of the old gear, into the new one.
    if (moved) this.play(f.gear === 'N' ? 'gearOut' : this.changes++ % 2 ? 'gearIn2' : 'gearIn', f.gear === 'N' ? 0.1 : 0.17, pitch)
    for (let i = 0; i < STEMS.length; i++) {
      // A panner takes 3 dB off what is in the middle.
      glide(this.stems[i].gain, l.level[i] * Math.SQRT2, t, SMOOTH_PLACE)
      glide(this.sides[i].pan, l.side[i], t, SMOOTH_PLACE)
    }
    glide(this.outside.gain, l.cabin ? 0 : PLACE_LEVEL.outside, t, SMOOTH_PLACE)
    glide(this.inCabin.gain, l.cabin ? PLACE_LEVEL.cabin : 0, t, SMOOTH_PLACE)
    glide(this.distance.gain, l.gain, t, SMOOTH_PLACE)
    glide(this.air.frequency, l.cutoff, t, SMOOTH_PLACE)
    if (this.voice) {
      const p = this.voice.parameters
      const v = this.params ??= {
        rpm: p.get('rpm')!, load: p.get('load')!, throttle: p.get('throttle')!, running: p.get('running')!, burning: p.get('burning')!,
        mesh: p.get('mesh')!, gears: p.get('gears')!, road: p.get('road')!, wind: p.get('wind')!, crunch: p.get('crunch')!,
        rattle: p.get('rattle')!, stony: p.get('stony')!, crunchHz: p.get('crunchHz')!, stones: p.get('stones')!,
      }
      glide(v.rpm, m.rpm * pitch, t, SMOOTH_REVS)
      glide(v.load, m.load, t, SMOOTH_REVS)
      glide(v.throttle, m.throttle, t, SMOOTH_REVS)
      put(v.running, m.running ? 1 : 0, t)
      put(v.burning, m.burning ? 1 : 0, t)
      glide(v.mesh, m.mesh * pitch, t, SMOOTH)
      glide(v.gears, m.gears, t, SMOOTH)
      glide(v.road, m.road, t, SMOOTH_ROAD)
      glide(v.wind, m.wind, t, SMOOTH_ROAD)
      glide(v.crunch, m.crunch, t, SMOOTH)
      glide(v.rattle, m.rattle, t, SMOOTH)
      glide(v.stony, m.stony, t, SMOOTH_ROAD)
      glide(v.crunchHz, m.crunchHz * pitch, t, SMOOTH_ROAD)
    } else this.standIn?.update(m, pitch, t)
    if (this.squeal) {
      const { a, b, gainA, gainB } = this.squeal, level = 0.62 * m.squeal ** 1.3
      const smooth = m.squeal > this.wasSqueal ? SQUEAL_ON : SQUEAL_OFF, speed = (0.88 + 0.12 * m.squeal + 0.004 * Math.abs(f.speed)) * pitch
      this.wasSqueal = m.squeal
      glide(gainA.gain, level, t, smooth)
      glide(gainB.gain, level * 0.6 * m.squeal, t, smooth)
      if (level > 0) {
        glide(a.playbackRate, speed, t, SMOOTH)
        glide(b.playbackRate, speed * 0.927, t, SMOOTH)
      }
    }
  }

  /** Says once if a figure the sound is made from is not a number (`glide` and `put` leave it out). */
  private check(f: SoundFrame, timeScale: number) {
    const m = this.mix, l = this.listener
    let sum = f.speed + timeScale + l.gain + l.cutoff + m.rpm + m.load + m.throttle + m.mesh + m.gears + m.squeal + m.crunch + m.crunchHz + m.rattle + m.stony + m.road + m.wind
    for (let i = 0; i < STEMS.length; i++) sum += l.level[i] + l.side[i]
    if (Number.isFinite(sum)) return
    const bad = [...Object.entries(m), ['gain', l.gain], ['cutoff', l.cutoff], ...STEMS.flatMap((s, i) => [[`${s} level`, l.level[i]], [`${s} side`, l.side[i]]])]
      .filter(([, v]) => typeof v === 'number' && !Number.isFinite(v)).map(([k]) => k)
    noteProblem('sound', `Sound: not a number: ${bad.join(', ') || 'speed'} (${shown({ speed: f.speed, rpm: f.rpm, timeScale })})`)
  }

  /** The starter: from the moment it turns the engine until the engine catches. */
  private turnOver(on: boolean, t: number, pitch: number) {
    if (on && !this.starter && this.recordings.starter) {
      const ctx = this.context, source = ctx.createBufferSource(), level = gain(ctx, 0.5)
      source.buffer = this.recordings.starter
      source.loop = true
      source.loopStart = STARTER_LOOP[0]
      source.loopEnd = STARTER_LOOP[1]
      source.playbackRate.value = pitch
      source.connect(level).connect(this.stem('rest'))
      source.start()
      source.onended = () => level.disconnect()
      this.starter = { source, level }
    } else if (!on && this.starter) {
      this.starter.level.gain.setTargetAtTime(0, t, 0.035)
      this.starter.source.stop(t + 0.25)
      this.starter = null
    }
  }

  /** A recording of the gear lever, once. */
  private play(name: Recording, level: number, speed: number) {
    const buffer = this.recordings[name]
    if (!buffer) return
    const ctx = this.context, src = ctx.createBufferSource(), g = gain(ctx, level)
    src.buffer = buffer
    src.playbackRate.value = speed
    src.connect(g).connect(this.stem('rest'))
    src.start()
    src.onended = () => g.disconnect()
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
    if (out.hits > 0 && this.params) put(this.params.stones, (this.stones += out.hits), t)
  }

  /** A wheel going into water: a rush of noise falling away, with a low thump. `strength` 0 to 1. */
  private splash(strength: number) {
    const ctx = this.context
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.noise
    const low = filter(ctx, 'lowpass', 2600, 0.6)
    const g = gain(ctx, 0)
    src.connect(low).connect(g).connect(this.made)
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
    o.connect(g).connect(this.made)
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
    click.connect(band).connect(g).connect(this.bus)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime((on ? 0.33 : 0.25) * level, t + 0.001)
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

/**
 * Where AudioWorklet is missing (an old browser, or a page not served securely): a sawtooth at the firing frequency
 * (rpm / 40 Hz) with a square an octave down, through a lowpass that opens with load; noise for the road and loose ground.
 */
class StandIn {
  private readonly saw: OscillatorNode
  private readonly sub: OscillatorNode
  private readonly tone: BiquadFilterNode
  private readonly engine: GainNode
  private readonly crunch: GainNode
  private readonly crunchBand: BiquadFilterNode
  private readonly road: GainNode
  constructor(ctx: AudioContext, noise: AudioBuffer, engine: AudioNode, tyres: AudioNode) {
    this.tone = filter(ctx, 'lowpass', 400, 2.5)
    this.engine = gain(ctx, 0)
    this.tone.connect(this.engine).connect(engine)
    this.saw = osc(ctx, 'sawtooth', 30)
    this.saw.connect(this.tone)
    this.sub = osc(ctx, 'square', 15)
    this.sub.connect(gain(ctx, 0.35)).connect(this.tone)
    const hiss = ctx.createBufferSource()
    hiss.buffer = noise
    hiss.loop = true
    hiss.start()
    this.crunchBand = filter(ctx, 'bandpass', 1400, 0.6)
    this.crunch = gain(ctx, 0)
    hiss.connect(this.crunchBand).connect(this.crunch).connect(tyres)
    this.road = gain(ctx, 0)
    hiss.connect(filter(ctx, 'lowpass', 260, 0.7)).connect(this.road).connect(tyres)
  }
  update(m: SoundMix, pitch: number, t: number) {
    const hz = Math.max(8, m.engineHz * pitch)
    glide(this.saw.frequency, hz, t, SMOOTH_REVS)
    glide(this.sub.frequency, hz / 2, t, SMOOTH_REVS)
    glide(this.tone.frequency, m.tone * pitch, t, SMOOTH)
    glide(this.engine.gain, m.engine, t, SMOOTH)
    glide(this.crunch.gain, m.crunch * 0.5, t, SMOOTH)
    glide(this.crunchBand.frequency, m.crunchHz * pitch, t, SMOOTH_ROAD)
    glide(this.road.gain, m.road + 0.5 * m.wind, t, SMOOTH_ROAD)
  }
}

/** Two seconds of white noise, looped. */
function noiseBuffer(ctx: AudioContext) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return buffer
}
