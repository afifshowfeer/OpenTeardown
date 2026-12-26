/**
 * Records the game's sound as it is: its own `TruckSound` and worklet, run in an offline context and fed, a frame at a time, by a
 * stand-in truck made from the recorded moment. ../page.mjs opens this page and calls `record`; ../live.mjs calls `both`.
 */

import { TruckSound } from '../../../src/scene/truckSound.ts'
import { SOUND_KEYS, SoundEvents } from '../../../src/sim/truckSound.ts'
import { ENGINE_RUNNING } from '../../../src/sim/engine.ts'
import type { Truck } from '../../../src/sim/truck.ts'
import type { Track } from '../track.ts'

const RATE = 48000, QUANTUM = 128
/** A moment to settle first (the voice loads, the filters fill), left out of the recording. */
const LEAD = 0.5

function standIn(k: Track, f: number) {
  return {
    engine: { mode: ENGINE_RUNNING, rpm: k.rpm[f], combustion: k.combustion[f], brakeTorque: k.brakeTorque[f], turbo: { boost: k.boost[f] } },
    drive: { throttle: k.throttle[f], lamps: 0 }, brakes: { stalk: k.stalk[f], absActive: false }, air: { lowWarning: false }, controls: { key: 1 },
    gearbox: { gear: k.gear[f] === 'N' ? 0 : 1, input: (k.input[f] * Math.PI) / 30 }, time: f / k.rate, speed: k.speed[f],
    chassis: { load: new Array(8).fill(k.load[f]), surface: new Array(8).fill({ id: 1 }), tyre: new Array(8).fill({ alpha: 0, kappa: 0 }) },
  } as unknown as Truck
}

async function today(k: Track, cab: boolean) {
  const frames = k.rpm.length, ctx = new OfflineAudioContext(2, Math.ceil((LEAD + frames / k.rate) * RATE), RATE)
  const real = globalThis.AudioContext
  globalThis.AudioContext = function () { return ctx } as unknown as typeof AudioContext
  let sound: TruckSound
  try { sound = new TruckSound() } finally { globalThis.AudioContext = real }
  for (let i = 0; i < 200 && !sound.physical; i++) await new Promise((r) => setTimeout(r, 25))
  if (!sound.physical) throw new Error('the engine voice or a recording did not load')
  // Straight behind, as the chase camera.
  sound.setListener(cab, 10, 0, -1, 0)
  const events = new SoundEvents(), at = new Map(k.events)
  const step = (f: number) => {
    const e = f >= 0 ? at.get(f) : undefined
    if (e) for (const key of SOUND_KEYS) events[key] = e[key] ?? 0
    sound.update(standIn(k, Math.max(0, f)), events, 1, false)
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
  const out = await ctx.startRendering()
  return [out.getChannelData(0).slice(LEAD * RATE), out.getChannelData(1).slice(LEAD * RATE)]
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

Object.assign(globalThis, {
  record: async (k: Track, cab: boolean) => {
    const [x, y] = await today(k, cab)
    for (let i = 0; i < x.length; i++) x[i] = (x[i] + y[i]) / 2
    ends(x)
    return { aac: await encode(x), peak: peak(x), seconds: x.length / RATE }
  },
  /** Left and right, 32-bit floats, base64. */
  both: async (k: Track, cab: boolean) => (await today(k, cab)).map((x) => {
    const b = new Uint8Array(x.buffer)
    let s = ''
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768))
    return btoa(s)
  }),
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
