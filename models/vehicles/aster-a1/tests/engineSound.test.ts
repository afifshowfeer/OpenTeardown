import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { EngineVoice, newVoiceParams, STEMS, type Stem, type VoiceParams } from '../src/sim/engineVoice.ts'
import { burningTorque, FULL_TORQUE, listenerMix, LISTENER, soundMix } from '../src/sim/sound.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { releaseClutch } from '../src/sim/drivetrain.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'

// The car's voice (TEST_DRIVE 11): checked by what it measures like, not by ear. docs/sound/check.ts holds it against the
// candidate the user picked.

const RATE = 48000
const PULL: Partial<VoiceParams> = { rpm: 3000, load: 1, throttle: 1, running: true, burning: true }
const IDLE: Partial<VoiceParams> = { rpm: 850, load: 0.12, running: true, burning: true }

/** Each part of the voice at a steady state, after a second to settle. */
function voice(p: Partial<VoiceParams>, seconds = 1, v = new EngineVoice(RATE), settle = 1) {
  const n = Math.ceil((seconds * v.rate) / 128) * 128, out = STEMS.map(() => new Float32Array(n)), block = STEMS.map(() => new Float32Array(128))
  const params = { ...newVoiceParams(), ...p }
  for (let i = -Math.ceil((settle * v.rate) / 128) * 128; i < n; i += 128) {
    v.process(block, 128, params)
    if (i >= 0) out.forEach((o, s) => o.set(block[s], i))
  }
  return Object.fromEntries(STEMS.map((s, i) => [s, out[i]])) as Record<Stem, Float32Array>
}
const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length)
const together = (s: Record<Stem, Float32Array>) => s.exhaust.map((_, i) => STEMS.reduce((a, k) => a + s[k][i], 0))

/** Magnitude at `hz` (Goertzel). */
function magnitude(x: Float32Array, hz: number, rate = RATE) {
  const c = 2 * Math.cos((2 * Math.PI * hz) / rate)
  let s1 = 0
  let s2 = 0
  for (const v of x) {
    const s = v + c * s1 - s2
    s2 = s1
    s1 = s
  }
  return Math.sqrt(s1 * s1 + s2 * s2 - c * s1 * s2) / x.length
}
/** Magnitude round `hz`: no two firings come at quite the same angle, which spreads each note a little. */
const about = (x: Float32Array, hz: number) => Math.hypot(...[-2, -1, 0, 1, 2].map((d) => magnitude(x, hz + d)))

test('engine sound: an inline three, its note at 1.5 times the crank speed', () => {
  // At 3000 rpm the cycle is 25 Hz; a three fires at 75 Hz, a four would at 100 Hz.
  for (const part of ['exhaust', 'weight', 'intake'] as const) {
    const x = voice(PULL, 2)[part]
    const firing = [75, 150, 225, 300].reduce((a, f) => a + about(x, f), 0), between = [100, 125, 175, 200].reduce((a, f) => a + about(x, f), 0)
    assert.ok(firing > 2 * between, `${part}: firing ${firing.toFixed(4)}, between ${between.toFixed(4)}`)
  }
})

test('engine sound: a small speaker can play it: at full load most of the exhaust is above 160 Hz', () => {
  const x = voice({ ...PULL, rpm: 4000 }, 1).exhaust
  let all = 0, high = 0
  for (let f = 20; f < 4000; f += 5) {
    const e = magnitude(x, f) ** 2
    all += e
    if (f >= 160) high += e
  }
  // The voice before this one had 10 %, all its parts together.
  assert.ok(high > 0.8 * all, `${((100 * high) / all).toFixed(0)} %`)
})

test('engine sound: louder with load and with revs; the intake opens with the accelerator; silent when stopped', () => {
  const idle = voice(IDLE), pull = voice({ ...PULL, rpm: 5000 }), overrun = voice({ rpm: 5000, running: true }), low = voice({ ...PULL, rpm: 1500 })
  const all = (s: Record<Stem, Float32Array>) => rms(together(s))
  assert.ok(all(pull) > 3 * all(idle), `full load ${all(pull).toFixed(3)}, idle ${all(idle).toFixed(3)}`)
  assert.ok(all(pull) > 2 * all(overrun), `full load ${all(pull).toFixed(3)}, overrun ${all(overrun).toFixed(3)}`)
  assert.ok(all(pull) > all(low), 'more revs, more sound')
  assert.ok(rms(pull.intake) > 4 * rms(overrun.intake), 'the throttle shut, the intake is quiet')
  const v = new EngineVoice(RATE)
  voice(PULL, 0.5, v)
  const off = voice({}, 0.5, v, 4)
  for (const s of STEMS) assert.ok(off[s].every((x) => x === 0), `${s} is silent with the engine off`)
})

test('engine sound: off the accelerator after a hard pull the hot exhaust crackles; after idling it does not', () => {
  const crackle = (before: Partial<VoiceParams>) => {
    const v = new EngineVoice(RATE)
    voice(before, 1.5, v)
    const x = voice({ rpm: 4500, running: true }, 0.8, v, 0.2).exhaust
    let peak = 0
    for (const s of x) peak = Math.max(peak, Math.abs(s))
    return peak
  }
  assert.ok(crackle({ ...PULL, rpm: 5000 }) > 1.4 * crackle(IDLE))
})

test('tyres: silent standing still; road, gravel and each stone in the arches are heard, and only on the tyres\' part', () => {
  assert.ok(rms(voice(IDLE).tyres) === 0)
  assert.ok(rms(voice({ ...IDLE, road: 0.7 }).tyres) > 0.01)
  const gravel = voice({ ...IDLE, crunch: 0.8, rattle: 0.8, stony: 1 }), sand = voice({ ...IDLE, crunch: 0.8, stony: 0, crunchHz: 3200 })
  assert.ok(rms(gravel.tyres) > rms(sand.tyres), 'sand has no stones')
  const v = new EngineVoice(RATE)
  voice(IDLE, 0.1, v)
  const hit = voice({ ...IDLE, stones: 3 }, 0.3, v, 0), after = voice({ ...IDLE, stones: 3 }, 0.3, v, 0.3)
  assert.ok(rms(hit.tyres) > 0 && rms(after.tyres) === 0, 'three stones, once')
})

test('engine sound: finite and bounded through a wild drive, at the rates devices use', () => {
  for (const rate of [44100, 48000, 96000]) {
    const v = new EngineVoice(rate), block = STEMS.map(() => new Float32Array(128)), p = newVoiceParams()
    let peak = 0, worst = 0
    for (let k = 0; k < (rate * 8) / 128; k++) {
      const t = (k * 128) / rate, on = t % 2 < 1
      p.rpm = t < 6 ? 850 + 5500 * Math.abs(Math.sin(t)) : Math.max(0, 850 - (t - 6) * 600)
      p.running = t < 6
      p.burning = p.running && on
      p.load = p.throttle = on ? 1 : 0
      p.gears = 1.6
      p.mesh = p.rpm / 5
      p.road = p.wind = on ? 1 : 0
      p.crunch = p.rattle = on ? 0 : 1
      p.stones += k % 7 === 0 ? 4 : 0
      v.process(block, 128, p)
      for (const b of block) for (const s of b) {
        peak = Math.max(peak, Math.abs(s))
        if (!Number.isFinite(s)) worst++
      }
    }
    assert.ok(worst === 0 && peak < 4, `at ${rate} Hz: peak ${peak}, ${worst} not numbers`)
    // The note does not depend on the device.
    const x = voice(PULL, 1, new EngineVoice(rate)).weight
    assert.ok(magnitude(x, 75, rate) + magnitude(x, 150, rate) > 2 * (magnitude(x, 100, rate) + magnitude(x, 125, rate)))
  }
})

test('engine sound: cheap enough for the audio thread', () => {
  const v = new EngineVoice(RATE), busy = { ...PULL, rpm: 4000, road: 0.5, wind: 0.3, crunch: 0.5, rattle: 0.5, gears: 1, mesh: 800 }
  voice(busy, 0.5, v)
  const t0 = performance.now()
  voice(busy, 1, v, 0)
  const ms = performance.now() - t0
  assert.ok(ms < 250, `one second of sound took ${ms.toFixed(0)} ms`)
})

const glb = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

test('the frame tells the voice what burns: the same torque as the simulation\'s, through starting, pulling, the limiter and the overrun', () => {
  const car = new TestDrive(geometry, flatGround(0), { heading: 0 }), d = car.drivetrain
  let limited = 0, overrun = 0, cranked = false, seconds = 0
  const run = (s: number) => {
    for (let i = 0; i < s * 60; i++, seconds += 1 / 60) {
      car.inputs.clutch = d.gear === 'N' ? 1 : releaseClutch(d, car.inputs.clutch, 2, 1 / 60, true)
      car.advance(1 / 60)
      const f = car.frame, m = soundMix(f)
      assert.ok(Math.abs(burningTorque(f) - d.combustionTorque) < 0.6, `at ${seconds.toFixed(2)} s: ${burningTorque(f).toFixed(2)} against ${d.combustionTorque.toFixed(2)} N·m`)
      if (f.engine === 'cranking') cranked ||= m.cranking && !m.burning
      if (f.rpm > 6300 && !m.burning) limited++
      if (f.engine === 'running' && f.rpm > 2500 && f.pedals.throttle === 0 && m.load < 0.05) overrun++
    }
  }
  car.inputs.clutch = 1
  car.ignition()
  run(2)
  assert.ok(cranked, 'the starter is heard, and nothing burns yet')
  car.selectGear(1)
  car.inputs.throttle = 1
  run(9)
  assert.ok(limited > 0, 'the limiter cuts the fuel')
  assert.ok(soundMix(car.frame).mesh > 500 && soundMix(car.frame).gears === 1.6, 'first gear whines')
  car.inputs.throttle = 0
  run(1.5)
  assert.ok(overrun > 20, 'nothing burns on the overrun')
  assert.ok(FULL_TORQUE > 100)
})

test('listener: behind the car the exhaust leads; in front the intake and engine; far away quieter and duller', () => {
  const at = (s: Stem) => STEMS.indexOf(s), near = (a: number, b: number) => Math.abs(a - b) < 1e-9
  const behind = listenerMix(false, 6, 1)
  assert.deepEqual([...behind.level], LISTENER.behind.level, 'straight behind: as in the listening test')
  assert.equal(behind.gain, 1)
  const front = listenerMix(false, 6, -1)
  assert.ok(front.level[at('intake')] > behind.level[at('intake')] && front.level[at('mech')] > behind.level[at('mech')])
  assert.ok(front.level[at('exhaust')] < 0.4 * behind.level[at('exhaust')])
  // Beside the car, its tail to the listener's right.
  const beside = listenerMix(false, 6, 0, 1, 0)
  assert.ok(beside.side[at('exhaust')] > 0.2 && beside.side[at('intake')] < -0.2)
  const far = listenerMix(false, 70, 0, 1, 0)
  assert.ok(near(far.gain, 0.1) && far.cutoff < 7500 && far.side[at('exhaust')] < 0.05)
  const cabin = listenerMix(true, 1, 0)
  assert.deepEqual([...cabin.level], LISTENER.cabin.level)
  assert.ok(cabin.cabin && cabin.level[at('exhaust')] < cabin.level[at('intake')])
})
