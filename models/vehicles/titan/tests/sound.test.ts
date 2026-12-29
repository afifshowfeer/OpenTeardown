/**
 * The Titan's sound (src/sim/truckVoice.ts, src/sim/truckSound.ts), headless. The V6's voice beats at its uneven 90° and 150°,
 * keeps its weight between 100 and 400 Hz, never clicks and costs little; the mechanisms' sounds come from the parts' own
 * events, the same in a replay as live; the frame's mix follows the truck (the engine brake, the turbo, the beeper, the buzzer,
 * the relay, the tyres); each part is placed for where the camera is.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { EngineVoice, newVoiceParams as newCarParams, STEMS as CAR_STEMS } from '../../aster-a1/src/sim/engineVoice.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { Assist } from '../src/sim/assists.ts'
import { Truck } from '../src/sim/truck.ts'
import { GearEvent } from '../src/sim/gearbox.ts'
import { Driver, stepsFor } from '../src/sim/driveHand.ts'
import { Recording } from '../src/sim/driveRecord.ts'
import { CYLINDERS } from '../src/sim/crank.ts'
import { LAMP } from '../src/sim/lamps.ts'
import { CHOSEN_MIX, HEARD, SoundEvents, brakeStage, sliderLevel, truckListener, truckMix } from '../src/sim/truckSound.ts'
import { newVoiceParams, STEMS, TruckVoice, type Stem, type TruckVoiceParams } from '../src/sim/truckVoice.ts'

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

type Parts = Record<Stem, Float32Array>
/** The voice's parts for `seconds`; `at` changes what it is told as it goes. */
function voice(p: Partial<TruckVoiceParams>, seconds: number, at?: (p: TruckVoiceParams, t: number) => void, v = new TruckVoice(RATE)): Parts {
  const told = { ...newVoiceParams(), ...p }, n = Math.floor((seconds * RATE) / 128) * 128
  const out = STEMS.map(() => new Float32Array(n)), block = STEMS.map(() => new Float32Array(128))
  for (let i = 0; i < n; i += 128) {
    at?.(told, i / RATE)
    v.process(block, 128, told)
    out.forEach((o, s) => o.set(block[s], i))
  }
  return Object.fromEntries(STEMS.map((s, i) => [s, out[i]])) as Parts
}
const IDLE = { rpm: 600, load: 0.08, burning: true }
const FULL = { rpm: 1400, load: 1, burning: true, boost: 0.95, input: 1400, gears: 1 }
const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length)
/** As heard from behind the truck, with the user's own turns of the sliders. */
function outside(p: Parts) {
  const out = new Float32Array(p.exhaust.length)
  for (const s of STEMS) for (let i = 0; i < out.length; i++) out[i] += HEARD.outside[s][0] * sliderLevel(CHOSEN_MIX[s]) * p[s][i]
  return out
}
/** How much of `x` is at `hz` (Goertzel). */
function tone(x: Float32Array, hz: number) {
  const k = 2 * Math.cos((2 * Math.PI * hz) / RATE)
  let a = 0, b = 0
  for (const v of x) [a, b] = [v + k * a - b, a]
  return Math.sqrt(Math.max(0, a * a + b * b - k * a * b)) / x.length
}
/** The energy from `lo` to `hi`, every 2 Hz. */
function energy(x: Float32Array, lo: number, hi: number) {
  let e = 0
  for (let f = lo; f < hi; f += 2) e += tone(x, f) ** 2
  return e
}

test('the V6 beats at its uneven 90° and 150°: once a pair of firings as well as once a firing', () => {
  const rpm = 1200, out = voice({ ...FULL, rpm }, 2.5).exhaust.subarray(RATE / 2)
  // Six firings a cycle of two turns, 60 Hz at 1,200 rpm, in three pairs, 30 Hz. The pairs' third overtone, 90 Hz, falls between
  // the firings' own (60, 120 Hz): firing evenly, there would be nothing there.
  const firing = tone(out, rpm / 20), pairs = tone(out, (3 * rpm) / 40), beside = tone(out, (3 * rpm) / 40 + 7)
  assert.ok(firing > 5 * beside, `firing ${firing.toFixed(4)} against ${beside.toFixed(4)} beside the pairs`)
  assert.ok(pairs > 5 * beside && pairs > 0.3 * firing, `pairs ${pairs.toFixed(4)}, firing ${firing.toFixed(4)}`)
})

test('at idle and full load outside, over a quarter of the energy is between 100 and 400 Hz, and full load is louder', () => {
  const idle = outside(voice(IDLE, 1.5)).subarray(RATE / 2), full = outside(voice(FULL, 1.5)).subarray(RATE / 2)
  for (const [name, x] of [['idle', idle], ['full load', full]] as const) {
    const share = energy(x, 100, 400) / (energy(x, 20, 3000) + energy(x, 3000, 3002))
    assert.ok(share > 0.25, `${name}: ${(100 * share).toFixed(0)} %`)
  }
  assert.ok(rms(full) > 2 * rms(idle), `full ${rms(full).toFixed(3)}, idle ${rms(idle).toFixed(3)}`)
})

test('no clicks and no figure out of range over a run through the revs, the engine brake and a stop', () => {
  // The rumble carries nothing sharp: a jump between two of its samples would be a click in the working, not a knock.
  const p = voice(IDLE, 6, (k, t) => {
    k.rpm = t < 2 ? 600 + 700 * t : t < 4 ? 2000 - 300 * (t - 2) : Math.max(0, 1400 - 1800 * (t - 4))
    k.load = t < 2 ? 1 : 0
    k.burning = t < 2 || (t > 3.5 && t < 4)
    k.boost = t < 2 ? t / 2 : Math.max(0, 1 - (t - 2) * 2)
    k.stage = t > 2.3 && t < 3.4 ? 3 : 0
    k.dump = t > 2 && t < 2.05 ? 0.9 : 0
  })
  let jump = 0
  for (let i = 1; i < p.rumble.length; i++) jump = Math.max(jump, Math.abs(p.rumble[i] - p.rumble[i - 1]))
  assert.ok(jump < 0.06, `the rumble jumps ${jump.toFixed(3)}`)
  for (const s of STEMS) assert.ok(p[s].every((v) => Math.abs(v) < 12), s)
  const part = (s: Stem, from: number, to: number) => rms(p[s].subarray(from * RATE, to * RATE))
  assert.ok(part('exhaust', 2.6, 3.3) > 3 * part('exhaust', 2.15, 2.3), 'the engine brake barks')
  assert.ok(part('air', 2.6, 3.3) > 0 && part('air', 1, 2) === 0, 'its flap hisses')
  assert.ok(part('turbo', 2.05, 2.4) > part('turbo', 0.2, 0.5), 'the turbo flutters')
})

test('stopped it falls silent, and starts again', () => {
  const v = new TruckVoice(RATE)
  voice(IDLE, 0.5, undefined, v)
  const off = voice({}, 3, undefined, v)
  for (const s of STEMS) assert.ok(off[s].subarray(2.5 * RATE).every((x) => x === 0), s)
  const crank = voice({ rpm: 170, starter: true }, 0.5, undefined, v)
  assert.ok(rms(crank.rest) > 0.005, 'the starter')
  assert.ok(rms(voice(IDLE, 0.5, undefined, v).exhaust) > 0.02)
})

test('in slow motion each cylinder knocks as the drawn crank fires it', () => {
  // 1/50 of 600 rpm: 72° a second. The drawn crank starts elsewhere, and is told 60 times a second.
  const slow = 12, from = 300
  let crank = from
  const p = voice({ ...IDLE, rpm: slow }, 10, (k, t) => {
    crank = (from + slow * 6 * t) % 720
    k.crank = (from + (slow * 6 * Math.floor(t * 60)) / 60) % 720
  })
  assert.ok(crank > 0)
  const heard: number[] = []
  for (let i = 0; i < p.knock.length; i++) if (Math.abs(p.knock[i]) > 0.02 && (!heard.length || i / RATE - heard[heard.length - 1] > 0.3)) heard.push(i / RATE)
  assert.equal(heard.length, 6, `knocks at ${heard.map((t) => t.toFixed(2)).join(' ')}`)
  const angles = heard.map((t) => (from + slow * 6 * t) % 720).sort((a, b) => a - b)
  // Fired at 0, 90, 240, 330, 480, 570 in pairs, 3° before the bang, each up to 4.5° early or late.
  const marks = CYLINDERS.map((c) => (c.fires * 180) / Math.PI + 3).sort((a, b) => a - b)
  angles.forEach((a, i) => assert.ok(Math.abs(a - marks[i]) < 8, `${a.toFixed(1)}° against ${marks[i].toFixed(1)}°`))
})

test('the V6 costs the audio thread no more than the car: a second of sound in well under a second', () => {
  const v = new TruckVoice(RATE), car = new EngineVoice(RATE), one = CAR_STEMS.map(() => new Float32Array(128))
  const pull = { ...newCarParams(), rpm: 4000, load: 1, throttle: 1, running: true, burning: true }
  const cars = (seconds: number) => {
    for (let i = 0; i < seconds * RATE; i += 128) car.process(one, 128, pull)
  }
  const timed = (f: () => void, seconds: number) => {
    const from = performance.now()
    f()
    return (performance.now() - from) / seconds
  }
  voice(FULL, 0.5, undefined, v)
  cars(0.5)
  const truckMs = timed(() => voice(FULL, 2, undefined, v), 2), carMs = timed(() => cars(2), 2)
  console.log(`# voice: the V6 ${truckMs.toFixed(1)} ms per second of sound, the car's three ${carMs.toFixed(1)} ms`)
  // On a busy machine (the whole suite in parallel) no more than twice the car's, measured just after under the same load.
  assert.ok(truckMs < Math.max(150, 2 * carMs), `${truckMs.toFixed(0)} ms a second against the car's ${carMs.toFixed(0)}`)
})

test('a grinding knock, a collar, the range and the splitter each make their sound (events from the parts)', () => {
  // A stand-in for the truck: only what SoundEvents reads (the gearbox's events as the truck gathers them, a bit each).
  const s = {
    gearbox: { match: 0 },
    gearEvents: 0,
    air: { event: 0 },
    brakes: { springLamp: false, chamber: () => 0 },
    driveline: { lockLamps: 0, frontIn: false, frontOut: true, torque: 0, propTorque() { return this.torque } },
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
  // The driveline loaded, then loaded the other way at once: its slack is taken up with a clunk; wavering makes none.
  s.driveline.torque = -4000
  s.time = 2
  e.take(t)
  e.clear()
  assert.equal(e.knocks + e.collarIn + e.dump + e.shunt, 0)
  s.driveline.torque = -500
  s.time = 2.5
  e.take(t)
  assert.equal(e.shunt, 0)
  s.driveline.torque = 6000
  s.time = 3
  e.take(t)
  assert.ok(e.shunt > 0.6, `shunt ${e.shunt}`)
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

test('the clutch brake squeals when the clutch goes to the floor standing still in neutral (Ultra Realistic)', () => {
  const { truck, driver } = parked(Assist.ultra)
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

test('the mix: load, boost, the gears and the engine brake as the truck has them', () => {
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
  assert.ok(pulling.burning && pulling.load > 0.15, `load ${pulling.load}`)
  assert.ok(pulling.boost > 0.2 && pulling.boost <= 1, `boost ${pulling.boost}`)
  assert.equal(pulling.gears, 1)
  assert.ok(Math.abs(pulling.input - pulling.rpm) < 60, `the clutch in: input ${pulling.input.toFixed(0)}, crank ${pulling.rpm.toFixed(0)} rpm`)
  driver.keys.throttle = false
  for (let i = 0; i < 3; i++) driver.stalk(1)
  drive(truck, driver, 0.6, carry)
  assert.equal(brakeStage(truck), 3, `stage at ${truck.rpm.toFixed(0)} rpm`)
  const bark = truckMix(truck)
  assert.equal(bark.stage, 3)
  assert.ok(!bark.burning && bark.load === 0, 'the compression-release brake: no fuel')
  driver.stalk(-1)
  driver.stalk(-1)
  drive(truck, driver, 0.3, carry)
  assert.ok(truckMix(truck).stage <= 1, 'the exhaust brake alone')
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

test('the mix: the relay clicks with the indicators, and needs the key but for the hazards', () => {
  const { truck, driver } = parked(Assist.helped)
  const carry = { t: 0 }
  const changes = () => {
    let n = 0, was = truckMix(truck).relay
    for (let i = 0; i < 120; i++) {
      drive(truck, driver, 1 / 60, carry)
      const now = truckMix(truck).relay
      if (now !== was) n++
      was = now
    }
    return n
  }
  assert.equal(changes(), 0)
  driver.sw.lamps |= LAMP.left
  // 90 flashes a minute: on and off three times each in 2 s.
  assert.ok(Math.abs(changes() - 6) <= 1)
})

test('the listener: the pipe is loudest on its own side, changes ear with the camera, and fades and dulls far off', () => {
  const at = (s: Stem) => STEMS.indexOf(s)
  const behind = truckListener(false, 12, 0, -1, 0), front = truckListener(false, 12, 0, 1, 0)
  for (const s of STEMS) assert.ok(Math.abs(behind.level[at(s)] - HEARD.outside[s][0]) < 1e-9 && Math.abs(behind.side[at(s)] - HEARD.outside[s][1]) < 1e-9, `${s} from behind is as the user heard it`)
  assert.ok(front.side[at('exhaust')] > 0.3, 'from in front the pipe is on the right')
  const left = truckListener(false, 12, 1, 0, 0), right = truckListener(false, 12, -1, 0, 0)
  assert.ok(left.level[at('exhaust')] > 1.4 * right.level[at('exhaust')])
  assert.ok(truckListener(false, 12, 0, -1, 0.5).side[at('knock')] > 0.5, 'a truck at the right of the view is heard there')
  const far = truckListener(false, 80, 0, -1, 0)
  assert.equal(behind.gain, 1)
  assert.ok(far.gain < 0.3 && far.cutoff < behind.cutoff)
  const cab = truckListener(true, 80, 1, 0, 1)
  assert.equal(cab.gain, 1)
  assert.ok(cab.level[at('exhaust')] < 0.5 && cab.road < behind.road, 'the cab keeps the pipe and the road out')
})
