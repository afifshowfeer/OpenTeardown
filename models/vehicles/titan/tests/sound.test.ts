/**
 * Phase 10: the Titan's sound (src/sim/truckSound.ts), headless. The engine's voice (the car's, imported) with the truck's
 * six cylinders fires at rpm / 20 Hz and costs little; the mechanisms' sounds come from the parts' own events, the same in a
 * replay as live; the frame's mix follows the truck (the engine brake's bark, the exhaust brake, the turbo, the beeper, the
 * buzzer, the tyres).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { EngineVoice, ENGINE_ACOUSTICS, type VoiceParams } from '../../aster-a1/src/sim/engineVoice.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { Assist } from '../src/sim/assists.ts'
import { Truck } from '../src/sim/truck.ts'
import { GearEvent } from '../src/sim/gearbox.ts'
import { Driver, stepsFor } from '../src/sim/driveHand.ts'
import { Recording } from '../src/sim/driveRecord.ts'
import { FIRING_ORDER, SoundEvents, TITAN_ACOUSTICS, TRUCK_SOUND, brakeStage, truckListener, truckMix } from '../src/sim/truckSound.ts'

const FLAT = flatGround(0)
const RATE = 48000

function parked(assist: number, startCold = false) {
  const truck = new Truck({ startCold })
  truck.reset(FLAT, 0, 0, Math.PI / 2, { gear: 0, running: true, parked: true, assist })
  const driver = new Driver(assist)
  driver.takeFrom(truck)
  return { truck, driver }
}

/** Frames as the store runs them: the driver writes, whole body steps, events gathered after each. */
function drive(truck: Truck, driver: Driver, seconds: number, carry: { t: number }, events?: SoundEvents, rec?: Recording) {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    const n = stepsFor(1 / 60, carry)
    driver.write(n * BODY_STEP, truck, truck.controls)
    rec?.before(truck)
    const from = truck.time
    for (let k = 0; k < n; k++) {
      truck.step(FLAT)
      events?.take(truck)
    }
    rec?.add(from, n, truck.controls)
  }
}

function voice(spec: typeof ENGINE_ACOUSTICS, p: VoiceParams, seconds: number) {
  const v = new EngineVoice(RATE, spec)
  const out = new Float32Array(Math.round(seconds * RATE))
  const block = new Float32Array(128)
  for (let i = 0; i + 128 <= out.length; i += 128) {
    v.process(block, 128, p)
    out.set(block, i)
  }
  return out
}

const steady = (rpm: number, load: number): VoiceParams => ({ rpm, load, throttle: load, firing: true, exhaust: 1, intake: 0.5, block: 0.5 })

test('six cylinders fire 1-5-3-6-2-4, one every 120° of crank', () => {
  assert.equal(TITAN_ACOUSTICS.cylinders, 6)
  const byAngle = TITAN_ACOUSTICS.firing.map((a, c) => [a, c + 1]).sort((x, y) => x[0] - y[0])
  assert.deepEqual(byAngle.map((x) => x[1]), FIRING_ORDER)
  assert.deepEqual(byAngle.map((x) => x[0]), [0, 120, 240, 360, 480, 600])
  assert.equal(TITAN_ACOUSTICS.runners.length, 6)
})

test('the voice beats at the firing frequency, rpm / 20 Hz, and grows with load', () => {
  const rpm = 1200
  const out = voice(TITAN_ACOUSTICS, steady(rpm, 0.8), 1.5).subarray(RATE / 2)
  const period = (RATE * 20) / rpm // 800 samples: the firing interval
  const corr = (lag: number) => {
    let s = 0, e = 0
    for (let i = 0; i + lag < out.length; i++) (s += out[i] * out[i + lag], e += out[i] * out[i])
    return s / e
  }
  // Each cylinder's pulse through the same pipe: the signal repeats at the firing interval more than half way between.
  assert.ok(corr(period) > corr(period / 2) + 0.1, `firing ${corr(period).toFixed(2)} against half ${corr(period / 2).toFixed(2)}`)
  const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length)
  const idle = rms(voice(TITAN_ACOUSTICS, steady(rpm, 0), 1).subarray(RATE / 2))
  const full = rms(out)
  assert.ok(full > 1.5 * idle, `full load ${full.toFixed(3)} against none ${idle.toFixed(3)}`)
  assert.ok(Number.isFinite(full) && full < 2)
})

test('the six costs the audio thread little: a second of sound in well under a second', () => {
  const p = steady(1800, 1)
  voice(TITAN_ACOUSTICS, p, 0.2)
  const t0 = performance.now()
  voice(TITAN_ACOUSTICS, p, 2)
  const truckMs = (performance.now() - t0) / 2
  const t1 = performance.now()
  voice(ENGINE_ACOUSTICS, steady(4000, 1), 2)
  const carMs = (performance.now() - t1) / 2
  console.log(`# voice: the six ${truckMs.toFixed(1)} ms per second of sound, the car's three ${carMs.toFixed(1)} ms`)
  // Under 150 ms a second on a quiet machine; on a busy one (the whole suite in parallel) no more than twice the car's, measured
  // just after under the same load.
  assert.ok(truckMs < Math.max(150, 2 * carMs), `${truckMs.toFixed(0)} ms a second against the car's ${carMs.toFixed(0)}`)
})

test('a grinding knock, a collar, the range and the splitter each make their sound (events from the parts)', () => {
  // A stand-in for the truck: only what SoundEvents reads (the gearbox's events as the truck gathers them, a bit each).
  const s = {
    gearbox: { match: 0 },
    gearEvents: 0,
    air: { event: 0 },
    brakes: { springLamp: false, chamber: () => 0 },
    driveline: { lockLamps: 0, frontIn: false, frontOut: true },
    clutch: { brakeTorque: 0 },
    drive: { throttle: 0 },
    engine: { turbo: { boost: 0 } },
    time: 0,
  }
  const t = s as unknown as Truck
  const e = new SoundEvents()
  e.reset(t)
  s.gearEvents = 1 << GearEvent.knock
  s.gearbox.match = 120
  e.take(t)
  s.gearEvents = 1 << GearEvent.collarIn
  e.take(t)
  s.gearEvents = 1 << GearEvent.rangeShifted
  e.take(t)
  s.gearEvents = 1 << GearEvent.splitShifted
  e.take(t)
  s.gearEvents = 0
  s.driveline.lockLamps = 0b11
  s.clutch.brakeTorque = 50
  e.take(t)
  assert.equal(e.knocks, 1)
  assert.ok(e.grind > 0.6 && e.grind <= 1, `grind ${e.grind}`)
  assert.deepEqual([e.collarIn, e.range, e.split, e.locksIn, e.clutchBrake], [1, 1, 1, 1, 1])
  // Throttle snapped shut with boost up: the whoosh.
  s.drive.throttle = 1
  s.engine.turbo.boost = 2
  s.time = 1
  e.take(t)
  s.drive.throttle = 0
  s.time = 1.1
  e.take(t)
  assert.ok(e.dump > 0.7)
  e.clear()
  assert.equal(e.knocks + e.collarIn + e.dump, 0)
})

test('a drive at Helped: spring brakes off, collars in, the splitter and range, chambers letting go, locks, front drive', () => {
  const { truck, driver } = parked(Assist.helped)
  const e = new SoundEvents()
  e.reset(truck)
  const carry = { t: 0 }
  const seen = { springOff: 0, collarIn: 0, split: 0, range: 0, release: 0, locksIn: 0, frontIn: 0 }
  const add = () => {
    for (const k of Object.keys(seen) as (keyof typeof seen)[]) seen[k] += e[k]
    e.clear()
  }
  driver.locks(1)
  driver.toggleFront()
  drive(truck, driver, 3, carry, e)
  add()
  driver.locks(-1)
  driver.toggleFront()
  driver.togglePark()
  driver.shift(1, truck)
  drive(truck, driver, 1.5, carry, e)
  driver.keys.throttle = true
  for (let k = 0; k < 8; k++) {
    drive(truck, driver, 2.5, carry, e)
    driver.shift(1, truck)
  }
  driver.keys.throttle = false
  driver.keys.brake = true
  drive(truck, driver, 3, carry, e)
  driver.keys.brake = false
  drive(truck, driver, 1, carry, e)
  add()
  assert.ok(truck.gearbox.gear >= 6 || truck.speedKmh < 1, `gear ${truck.gearbox.gear}`)
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k}: ${v}`)
})

test('the clutch brake squeals when the clutch goes to the floor standing still in neutral (Real)', () => {
  const { truck, driver } = parked(Assist.real)
  const e = new SoundEvents()
  e.reset(truck)
  const carry = { t: 0 }
  drive(truck, driver, 1, carry, e)
  driver.keys.clutch = true
  drive(truck, driver, 1.5, carry, e)
  assert.ok(e.clutchBrake >= 1)
})

test('a replay makes the same sounds as the drive it replays', () => {
  const { truck, driver } = parked(Assist.helped)
  const live = new SoundEvents()
  live.reset(truck)
  const rec = new Recording(truck.buffer.length)
  const carry = { t: 0 }
  driver.togglePark()
  driver.shift(1, truck)
  drive(truck, driver, 1, carry, live, rec)
  const start = truck.time
  const before = Float64Array.from(truck.buffer)
  live.reset(truck)
  driver.keys.throttle = true
  for (let k = 0; k < 4; k++) {
    drive(truck, driver, 2, carry, live, rec)
    driver.shift(1, truck)
  }
  driver.keys.throttle = false
  driver.keys.brake = true
  drive(truck, driver, 2, carry, live, rec)
  const heard = JSON.stringify(live)
  // Back to the start and the same frames again, the events gathered as the store's replay does.
  let f = rec.seek(truck, FLAT, start)
  assert.deepEqual(truck.buffer, before)
  const again = new SoundEvents()
  again.reset(truck)
  const take = (t: Truck) => again.take(t)
  while (f < rec.frameCount) f = rec.play(truck, FLAT, f, take)
  assert.equal(JSON.stringify(again), heard)
  assert.ok(live.collarIn > 0 && live.release > 0, heard)
})

test('the mix: the engine brake barks, the exhaust brake muffles, the turbo whines with boost', () => {
  const { truck, driver } = parked(Assist.helped)
  const carry = { t: 0 }
  driver.togglePark()
  driver.shift(1, truck)
  drive(truck, driver, 1, carry)
  driver.keys.throttle = true
  for (let k = 0; k < 6; k++) {
    drive(truck, driver, 2.5, carry)
    driver.shift(1, truck)
  }
  drive(truck, driver, 2, carry)
  const pulling = truckMix(truck)
  assert.ok(pulling.firing && pulling.load > 0.4, `load ${pulling.load}`)
  assert.ok(pulling.whine > 0.02 && pulling.whineHz > TRUCK_SOUND.whine.low, `whine ${pulling.whine}`)
  driver.keys.throttle = false
  for (let i = 0; i < 3; i++) driver.stalk(1)
  drive(truck, driver, 0.6, carry)
  assert.equal(brakeStage(truck), 3, `stage at ${truck.rpm.toFixed(0)} rpm`)
  const bark = truckMix(truck)
  assert.equal(bark.firing, true, 'the compression-release brake: pulses with no fuel')
  assert.equal(bark.load, TRUCK_SOUND.barkLoad[2])
  assert.ok(bark.exhaustBrake > 0.3)
  driver.stalk(-1)
  driver.stalk(-1)
  drive(truck, driver, 0.3, carry)
  const flap = truckMix(truck)
  if (brakeStage(truck) === 1) {
    assert.ok(flap.exhaustBrake > 0.3 && flap.load < 0.3, 'the exhaust brake alone: the flap, no bark')
  }
})

test('the mix: the reversing beeper beeps in reverse only, the buzzer with low air only', () => {
  const cold = parked(Assist.helped, true)
  assert.equal(truckMix(cold.truck).buzzer, cold.truck.air.lowWarning)
  assert.ok(cold.truck.air.lowWarning, 'a cold start begins with low air')
  const { truck, driver } = parked(Assist.helped)
  assert.equal(truckMix(truck).buzzer, false)
  const carry = { t: 0 }
  driver.toGear(-1, truck)
  drive(truck, driver, 2, carry)
  assert.ok(truck.gearbox.gear < 0, `gear ${truck.gearbox.gear}`)
  let on = 0, off = 0
  for (let i = 0; i < 60; i++) {
    drive(truck, driver, 1 / 30, carry)
    if (truckMix(truck).beeper) on++
    else off++
  }
  assert.ok(on > 15 && off > 15, `on ${on}, off ${off}`)
  driver.toGear(1, truck)
  drive(truck, driver, 2, carry)
  assert.equal(truckMix(truck).beeper, false)
})

test('the listener: the cab hears the block more than the pipe; far off, everything quieter and duller', () => {
  const cab = truckListener(true, 0, 0)
  assert.ok(cab.block > cab.exhaust)
  const near = { ...truckListener(false, 10, 1) }
  const far = truckListener(false, 80, 1)
  assert.equal(near.gain, 1)
  assert.ok(far.gain < 0.3 && far.cutoff < near.cutoff)
  assert.ok(truckListener(false, 10, 1).exhaust > truckListener(false, 10, -1).exhaust, 'louder on the exhaust side')
})
