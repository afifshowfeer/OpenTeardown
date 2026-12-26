/**
 * Records the game's sound for the listening test: its own `CarSound` and worklet, run in an offline context and fed, a frame at
 * a time, from the recorded moment. ../page.mjs opens this page and calls `record`; ../live.ts calls `both`.
 */

import { CarSound } from '../../../src/scene/carSound.ts'
import { SOUND, type SoundFrame } from '../../../src/sim/sound.ts'
import type { Track } from '../track.ts'

const RATE = 48000, QUANTUM = 128
/** A moment to settle first (the voice loads, the filters fill), left out of the recording. */
const LEAD = 0.5
const four = (v: number) => [v, v, v, v]

/** The frame the game's sound reads, all four wheels alike: its `soundMix` then gives the levels written in the track. */
function frame(k: Track, f: number): SoundFrame {
  const rolling = Math.min(1, Math.max(0.001, (Math.abs(k.speed[f]) - 1) / 3)), hold = k.squeal[f] > 0 ? k.squeal[f] / rolling : 0
  return {
    rpm: k.rpm[f], inputRpm: k.input[f], gear: (/\d/.test(k.gear[f]) ? Number(k.gear[f]) : k.gear[f]) as SoundFrame['gear'],
    engine: k.state[f] === 2 ? 'running' : k.state[f] === 1 ? 'cranking' : 'off', engineTorque: k.torque[f],
    pedals: { throttle: k.throttle[f] }, speed: k.speed[f], slip: four(0),
    slipAngle: four(hold > 0 ? SOUND.squeal.angle + SOUND.squeal.range * hold : 0), load: four(3500), grounded: four(1), surface: four(k.surface),
  }
}

async function today(k: Track, cab: boolean) {
  const frames = k.rpm.length, ctx = new OfflineAudioContext(2, Math.ceil((LEAD + frames / k.rate) * RATE), RATE)
  const real = globalThis.AudioContext
  globalThis.AudioContext = function () { return ctx } as unknown as typeof AudioContext
  let sound: CarSound
  try { sound = new CarSound() } finally { globalThis.AudioContext = real }
  for (let i = 0; i < 200 && !sound.physical; i++) await new Promise((r) => setTimeout(r, 25))
  if (!sound.physical) throw new Error('the engine voice did not load')
  // Straight behind, as the chase camera.
  sound.setListener(cab, 6.5, 0.95)
  const step = (f: number) => {
    const i = Math.max(0, f), speed = Math.abs(k.speed[i])
    sound.update(frame(k, i), 1, false)
    sound.ground({ hits: f >= 0 ? k.hits[i] : 0, splash: 0, wade: 0, scrape: 0, dust: 0, mud: 0 }, speed, 1, false)
  }
  let last = -1
  for (let f = -Math.floor(LEAD * k.rate); f < frames; f++) {
    const q = Math.round(((LEAD + f / k.rate) * RATE) / QUANTUM)
    if (q === last) continue
    last = q
    void ctx.suspend((q * QUANTUM) / RATE).then(() => {
      step(f)
      void ctx.resume()
    })
  }
  const b = await ctx.startRendering()
  return [0, 1].map((c) => b.getChannelData(c).slice(LEAD * RATE))
}

/** One channel as AAC with its own headers (ADTS), base64. */
async function encode(x: Float32Array, rate = RATE) {
  const parts: Uint8Array[] = []
  let failed: unknown
  const enc = new AudioEncoder({
    output: (c) => {
      const b = new Uint8Array(c.byteLength)
      c.copyTo(b)
      parts.push(b)
    },
    error: (e) => (failed = e),
  })
  enc.configure({ codec: 'mp4a.40.2', sampleRate: rate, numberOfChannels: 1, bitrate: 128000, aac: { format: 'adts' } } as AudioEncoderConfig)
  for (let i = 0; i < x.length; i += 4800) {
    const d = x.slice(i, i + 4800)
    enc.encode(new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: d.length, numberOfChannels: 1, timestamp: Math.round((i / rate) * 1e6), data: d }))
  }
  await enc.flush()
  if (failed) throw failed
  let s = ''
  for (const p of parts) s += String.fromCharCode(...p)
  return btoa(s)
}

/** The moments loop: the two ends meet in silence. */
function ends(x: Float32Array) {
  const n = 0.04 * RATE
  for (let i = 0; i < n; i++) {
    const k = Math.sin((Math.PI / 2) * (i / n)) ** 2
    x[i] *= k
    x[x.length - 1 - i] *= k
  }
}

const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

const base64 = (x: Float32Array) => {
  const b = new Uint8Array(x.buffer, x.byteOffset, x.byteLength), parts: string[] = []
  for (let i = 0; i < b.length; i += 32768) parts.push(String.fromCharCode(...b.subarray(i, i + 32768)))
  return btoa(parts.join(''))
}

Object.assign(globalThis, {
  both: async (k: Track, cab: boolean) => (await today(k, cab)).map(base64),
  record: async (k: Track, cab: boolean) => {
    const [l, r] = await today(k, cab), x = l.map((v, i) => (v + r[i]) / 2)
    ends(x)
    return { aac: await encode(x), peak: peak(x), seconds: x.length / RATE }
  },
  /** A part of a sound file (base64), as one channel. */
  clip: async (file: string, from: number, seconds: number) => {
    const b = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(Uint8Array.from(atob(file), (c) => c.charCodeAt(0)).buffer)
    const x = new Float32Array(Math.floor(seconds * RATE)), at = Math.floor(from * RATE)
    for (let c = 0; c < b.numberOfChannels; c++) {
      const d = b.getChannelData(c)
      for (let i = 0; i < x.length; i++) x[i] += (d[at + i] ?? 0) / b.numberOfChannels
    }
    ends(x)
    return { aac: await encode(x), peak: peak(x), seconds }
  },
})
