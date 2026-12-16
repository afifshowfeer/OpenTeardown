import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EngineVoice, ENGINE_ACOUSTICS, Waveguide, type VoiceParams } from '../src/sim/engineVoice.ts'
import { listenerMix } from '../src/sim/sound.ts'

// The engine's physical sound model (TEST_DRIVE 11): checked by what it measures like, not by ear.

const RATE = 48000

function render(rpm: number, load: number, seconds = 0.5, firing = true, mix = { exhaust: 1, intake: 1, block: 1 }) {
  const v = new EngineVoice(RATE)
  const out = new Float32Array(Math.round(RATE * seconds))
  const block = new Float32Array(128)
  const p: VoiceParams = { rpm, load, throttle: load, firing, ...mix }
  for (let i = 0; i < out.length; i += 128) {
    v.process(block, 128, p)
    out.set(block.subarray(0, Math.min(128, out.length - i)), i)
  }
  return out
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length)

/** Magnitude at `hz` (Goertzel). */
function magnitude(x: Float32Array, hz: number) {
  const c = 2 * Math.cos((2 * Math.PI * hz) / RATE)
  let s1 = 0
  let s2 = 0
  for (const v of x) {
    const s = v + c * s1 - s2
    s2 = s1
    s1 = s
  }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / x.length
}

test('engine sound: an inline three, its note at 1.5 times the crank speed', () => {
  // At 3000 rpm the cycle is 25 Hz; a three fires at 75 Hz. Its firing harmonics stand well above the half orders
  // between them (which only the unevenness from one firing to the next puts there).
  const x = render(3000, 1, 1)
  const firing = [75, 150, 225].reduce((a, f) => a + magnitude(x, f), 0)
  const between = [25, 50, 100, 125, 175, 200].reduce((a, f) => a + magnitude(x, f), 0)
  assert.ok(firing > 4 * between, `firing ${firing.toFixed(4)} vs between ${between.toFixed(4)}`)
  // The same voice built as a four (firing every 180°) puts its note at 100 Hz instead.
  const four = { ...ENGINE_ACOUSTICS, cylinders: 4, firing: [0, 180, 540, 360], runners: [0.4, 0.4, 0.4, 0.4] }
  const v = new EngineVoice(RATE, four)
  const y = new Float32Array(RATE)
  const b = new Float32Array(128)
  for (let i = 0; i < y.length; i += 128) {
    v.process(b, 128, { rpm: 3000, load: 1, throttle: 1, firing: true, exhaust: 1, intake: 1, block: 1 })
    y.set(b, i)
  }
  assert.ok(magnitude(y, 100) > 4 * magnitude(y, 75))
})

test('engine sound: louder with load and with revs, quiet when stopped, and never blows up', () => {
  const idle = rms(render(850, 0.1))
  const full = rms(render(5000, 1))
  const overrun = rms(render(5000, 0))
  assert.ok(full > 2.5 * idle, `full load at 5000 (${full.toFixed(3)}) over idle (${idle.toFixed(3)})`)
  assert.ok(full > 3 * overrun, `full load (${full.toFixed(3)}) over the overrun (${overrun.toFixed(3)})`)
  assert.ok(rms(render(900, 1)) < rms(render(4500, 1)), 'more revs, more sound')
  assert.ok(rms(render(0, 0, 0.5, false)) < 1e-3, 'stopped: silence')

  // A drive: idle, revs up and down hard, the key off. Finite and bounded all the way.
  const v = new EngineVoice(RATE)
  const block = new Float32Array(128)
  let peak = 0
  for (let k = 0; k < (RATE * 8) / 128; k++) {
    const t = (k * 128) / RATE
    const rpm = t < 6 ? 850 + 5500 * Math.abs(Math.sin(t)) : Math.max(0, 850 - (t - 6) * 600)
    v.process(block, 128, { rpm, load: t % 2 < 1 ? 1 : 0, throttle: t % 2 < 1 ? 1 : 0, firing: t < 6, exhaust: 1, intake: 1, block: 1 })
    for (const s of block) {
      assert.ok(Number.isFinite(s))
      peak = Math.max(peak, Math.abs(s))
    }
  }
  assert.ok(peak < 1.5, `peak ${peak}`)
})

test('engine sound: the exhaust lets the firing note through and soaks up the highs; cheap enough for the audio thread', () => {
  const w = new Waveguide(ENGINE_ACOUSTICS.exhaust, ENGINE_ACOUSTICS.exhaustC, RATE, ENGINE_ACOUSTICS.closedEnd, ENGINE_ACOUSTICS.openEnd)
  const h = new Float32Array(RATE)
  for (let i = 0; i < h.length; i++) h[i] = w.step(i === 0 ? 1 : 0)
  // Band energy of the impulse response: the firing note's range against the hiss range.
  const band = (lo: number, hi: number) => {
    let e = 0
    for (let f = lo; f <= hi; f += 5) e += magnitude(h, f) ** 2
    return e / ((hi - lo) / 5 + 1)
  }
  assert.ok(band(40, 160) > 10 * band(4000, 8000), 'the silencers take the highs')
  const t0 = performance.now()
  render(4000, 1, 1)
  const ms = performance.now() - t0
  assert.ok(ms < 250, `one second of sound took ${ms.toFixed(0)} ms`)
})

test('listener: behind the car the exhaust leads; in front the intake and engine; far away quieter and duller', () => {
  const behind = listenerMix(false, 6, 1)
  assert.ok(behind.exhaust > 0.95 && behind.intake < 0.3 && behind.gain === 1)
  const front = listenerMix(false, 6, -1)
  assert.ok(front.intake > behind.intake && front.block > behind.block && front.exhaust < behind.exhaust)
  const far = listenerMix(false, 70, 0)
  assert.ok(near(far.gain, 0.1) && far.cutoff < 7500)
  const cabin = listenerMix(true, 1, 0)
  assert.ok(cabin.cutoff < 3000 && cabin.exhaust < cabin.intake)
})

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9
