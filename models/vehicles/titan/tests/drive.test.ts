/**
 * Phase 9: the test drive's parts that need no browser. The driver's hands and feet (src/sim/driveHand.ts): the keys'
 * rates, the touch and pad taking over, + and − at each assist, the selector at Automatic, the switches. The replay
 * (src/sim/driveRecord.ts) puts the truck back exactly where it was. The pad (src/sim/padBindings.ts): the defaults read
 * right, a rebinding takes its input from whatever had it. And the model has every node the poser and cameras name, and
 * src/sim draws nothing.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { Assist } from '../src/sim/assists.ts'
import { Truck } from '../src/sim/truck.ts'
import { GearEvent, MAIN_L, MAIN_R } from '../src/sim/gearbox.ts'
import { DOWNHILL, slopeGround } from './bench/lib/truckGround.ts'
import { selection, slotTarget } from '../src/sim/shifter.ts'
import { headAt } from '../src/sim/lamps.ts'
import { Driver, gearName, gearText, HAND_THROTTLE, RATES, slotName, stepsFor } from '../src/sim/driveHand.ts'
import { Recording } from '../src/sim/driveRecord.ts'
import { readGlb } from './helpers/modelFile.ts'
import { PAD_DEFAULTS, bindings, firstMoved, readPad, usePadBindings, type PadRaw } from '../src/sim/padBindings.ts'

const FLAT = flatGround(0)

function parked(assist: number) {
  const truck = new Truck()
  truck.reset(FLAT, 0, 0, Math.PI / 2, { gear: 0, running: true, parked: true, assist })
  const driver = new Driver(assist)
  driver.takeFrom(truck)
  return { truck, driver }
}

/** Runs `seconds` of frames as the store's tick does (the driver writes, then whole body steps), recording if given. */
function drive(truck: Truck, driver: Driver, seconds: number, carry: { t: number }, rec?: Recording, each?: (from: number) => void) {
  const frames = Math.round(seconds * 60)
  for (let i = 0; i < frames; i++) {
    const n = stepsFor(1 / 60, carry)
    driver.write(n * BODY_STEP, truck, truck.controls)
    rec?.before(truck)
    const from = truck.time
    each?.(from)
    for (let k = 0; k < n; k++) truck.step(FLAT)
    rec?.add(from, n, truck.controls)
  }
}

test('gears are named by slot and splitter side, L or H, and a slot by the range switch', () => {
  assert.deepEqual(Array.from({ length: 23 }, (_, k) => gearName(k - 4)), ['R2H', 'R2L', 'RH', 'RL', 'N', 'LL', 'LH',
    '1L', '1H', '2L', '2H', '3L', '3H', '4L', '4H', '5L', '5H', '6L', '6H', '7L', '7H', '8L', '8H'])
  assert.equal(gearText(12), '5H (12 of 18)')
  assert.equal(gearText(-1), 'RL')
  assert.deepEqual([2, 3, 4, 5, MAIN_L, MAIN_R, 0].map((m) => slotName(m, 0)), ['1', '2', '3', '4', 'L', 'R', 'N'])
  assert.deepEqual([2, 3, 4, 5, MAIN_L, MAIN_R, 0].map((m) => slotName(m, 1)), ['5', '6', '7', '8', 'L', 'R', 'N'])
})

test('the range switch in 4 with the clutch down: the box waits for neutral, which Helped takes the lever to; then 1 is 5th', () => {
  /** Rolling in 4L at 20 km/h. */
  const inFourth = (assist: number) => {
    const truck = new Truck(), driver = new Driver(assist), carry = { t: 0 }
    truck.reset(FLAT, 0, 0, Math.PI / 2, { gear: 9, kmh: 20, running: true, parked: false, assist })
    driver.takeFrom(truck)
    drive(truck, driver, 0.3, carry)
    assert.equal(gearName(truck.gearbox.gear), '4L')
    return { truck, driver, carry }
  }
  for (const assist of [Assist.helped, Assist.ultra]) {
    const { truck, driver, carry } = inFourth(assist)
    driver.keys.clutch = true
    drive(truck, driver, 0.3, carry)
    driver.toggleRange(truck)
    assert.equal(driver.sw.range, 1, 'the switch (and the gate with it) goes over at once')
    drive(truck, driver, 1.2, carry)
    if (assist === Assist.ultra) {
      assert.equal(gearName(truck.gearbox.gear), '4L', 'at Ultra Realistic the lever is the driver\'s: still in 4, the range waiting')
    } else {
      assert.ok(truck.gearbox.neutral, 'at Helped the hand pulls the lever out')
      assert.equal(truck.gearbox.range.actual, 1)
    }
    // Out through neutral (the range goes over there), then into the first slot: 5th.
    driver.slot(0, truck)
    drive(truck, driver, 1, carry)
    assert.equal(truck.gearbox.range.actual, 1)
    driver.slot(2, truck)
    assert.equal(slotName(driver.hand.slot, driver.sw.range), '5')
    if (assist === Assist.helped) {
      driver.keys.clutch = false
      drive(truck, driver, 4, carry)
      assert.equal(gearName(truck.gearbox.gear), '5L')
    }
  }
  // With the clutch up the switch only preselects, at any help.
  const { truck, driver, carry } = inFourth(Assist.helped)
  driver.toggleRange(truck)
  drive(truck, driver, 1, carry)
  assert.equal(gearName(truck.gearbox.gear), '4L')
})

test('the keys: the accelerator comes in at its rate and goes faster than it came; the wheel slows with speed', () => {
  const { truck, driver } = parked(Assist.helped)
  driver.keys.throttle = true
  driver.write(0.2, truck, truck.controls)
  assert.ok(Math.abs(truck.controls.throttle - RATES.throttleUp * 0.2) < 1e-12)
  driver.keys.throttle = false
  driver.write(0.05, truck, truck.controls)
  assert.ok(Math.abs(truck.controls.throttle - (RATES.throttleUp * 0.2 - RATES.throttleDown * 0.05)) < 1e-12)
  driver.keys.left = true
  driver.write(0.5, truck, truck.controls)
  assert.ok(Math.abs(truck.controls.steer - RATES.steer * 0.5) < 1e-12, 'standing still: the full rate')
  driver.keys.left = false
  driver.write(10, truck, truck.controls)
  assert.equal(truck.controls.steer, 0, 'let go, the wheel comes back to the middle')
})

test('touch and pad: the pedals take the deepest of keys, pad and touch; a touch on the wheel wins', () => {
  const { truck, driver } = parked(Assist.helped)
  driver.keys.brake = true
  driver.write(0.1, truck, truck.controls)
  driver.pad.brake = 0.9
  driver.touch.throttle = 0.4
  driver.write(0.01, truck, truck.controls)
  assert.equal(truck.controls.brake, 0.9)
  assert.equal(truck.controls.throttle, 0.4)
  driver.keys.right = true
  driver.pad.steer = 0.3
  driver.touch.steer = -0.7
  driver.write(0.01, truck, truck.controls)
  assert.equal(truck.controls.steer, -0.7)
  driver.touch.steer = null
  driver.write(0.01, truck, truck.controls)
  assert.equal(truck.controls.steer, 0.3)
})

test('+ and − at Helped: a starting gear from neutral, then the next of the 18 with lever, switch and button set for it', () => {
  const { truck, driver } = parked(Assist.helped)
  driver.shift(1, truck)
  const start = driver.hand.wish
  assert.ok(start >= 1 && start <= 18, `a forward gear (${start})`)
  const sel = selection(start)
  assert.deepEqual([driver.sw.range, driver.sw.split], [sel.range, sel.split])
  assert.deepEqual({ x: driver.hand.x, y: driver.hand.y }, slotTarget(sel.main))
  driver.shift(1, truck)
  assert.equal(driver.hand.wish, start + 1)
  const n = selection(start + 1)
  assert.deepEqual([driver.sw.range, driver.sw.split], [n.range, n.split])
  driver.shift(-1, truck)
  driver.shift(-1, truck)
  assert.equal(driver.hand.wish, start - 1)
})

test('+ and − at Ultra Realistic do nothing but say so; a slot key sends the hand to the slot', () => {
  const { truck, driver } = parked(Assist.ultra)
  driver.shift(1, truck)
  assert.match(driver.note, /At Ultra Realistic the lever is yours/)
  assert.equal(driver.hand.force, 0)
  driver.slot(3, truck)
  assert.deepEqual({ x: driver.hand.x, y: driver.hand.y, force: driver.hand.force }, { ...slotTarget(3), force: 1 })
})

test('Automatic: the lever is a selector (drive, reverse, low held, neutral); + asks the box for a moment', () => {
  const { truck, driver } = parked(Assist.automatic)
  const at = (main: number) => (driver.slot(main, truck), { x: driver.hand.x, y: driver.hand.y })
  assert.deepEqual(at(2), { x: 0, y: 1 })
  assert.deepEqual(at(5), { x: 0, y: 1 })
  assert.deepEqual(at(MAIN_R), { x: -1, y: 1 })
  assert.deepEqual(at(MAIN_L), { x: -1, y: -1 })
  assert.deepEqual(at(0), { x: 0, y: 0 })
  driver.shift(1, truck)
  driver.write(0.01, truck, truck.controls)
  assert.equal(truck.controls.autoShift, 1)
  driver.write(0.1, truck, truck.controls)
  assert.equal(truck.controls.autoShift, 0, 'held only long enough for the 100 Hz assist to see it')
  assert.deepEqual({ x: driver.hand.x, y: driver.hand.y }, { x: 0, y: 1 }, '+ in neutral is D')
  at(MAIN_L)
  driver.shift(1, truck)
  assert.deepEqual({ x: driver.hand.x, y: driver.hand.y }, { x: -1, y: -1 }, '+ in L stays in L')
  at(0)
  driver.shift(-1, truck)
  assert.deepEqual({ x: driver.hand.x, y: driver.hand.y }, { x: 0, y: 0 }, '− in neutral stays there')
})

test('the switches: stalk and lock switch stop at their ends, the hand throttle steps, the lamps go round', () => {
  const { driver } = parked(Assist.helped)
  for (let i = 0; i < 6; i++) driver.stalk(1)
  assert.equal(driver.sw.engineBrake, 3)
  for (let i = 0; i < 6; i++) driver.stalk(-1)
  assert.equal(driver.sw.engineBrake, 0)
  for (let i = 0; i < 6; i++) driver.locks(1)
  assert.equal(driver.sw.locks, 3)
  driver.handThrottle(1)
  assert.equal(driver.sw.handThrottle, HAND_THROTTLE.lowest)
  for (let i = 0; i < 20; i++) driver.handThrottle(1)
  assert.equal(driver.sw.handThrottle, HAND_THROTTLE.highest)
  for (let i = 0; i < 20; i++) driver.handThrottle(-1)
  assert.equal(driver.sw.handThrottle, 0)
  const beams: number[] = []
  for (let i = 0; i < 3; i++) (driver.cycleLamps(), beams.push(headAt(driver.sw.lamps)))
  assert.deepEqual(beams, [1, 2, 3], 'from Auto: Off, Side, Dipped')
  const park = driver.sw.parkBrake
  driver.togglePark()
  assert.equal(driver.sw.parkBrake, park ? 0 : 1)
})

test('a drive at Helped pulls away: spring brakes off, + for a gear, the accelerator', () => {
  const { truck, driver } = parked(Assist.helped)
  const carry = { t: 0 }
  driver.togglePark()
  driver.shift(1, truck)
  drive(truck, driver, 1, carry)
  driver.keys.throttle = true
  drive(truck, driver, 5, carry)
  assert.ok(truck.gearbox.gear > 0, 'in gear')
  assert.ok(truck.speedKmh > 5, `moving (${truck.speedKmh.toFixed(1)} km/h)`)
})

test('a gear asked for while rolling slowly down a slope in neutral goes in, never refused again and again', () => {
  // After phase 12: on the rock garden's slope, brakes off and + pressed at 3.7 km/h, the assist stopped the shafts and pushed
  // the lever into a gear whose mainshaft turned 600 rpm: refused, and again, for as long as the truck rolled.
  for (const assist of [Assist.helped, Assist.automatic]) {
    const ground = slopeGround(0.08)
    const truck = new Truck()
    truck.reset(ground, 0, 0, DOWNHILL, { gear: 0, running: true, parked: true, assist })
    const driver = new Driver(assist)
    driver.takeFrom(truck)
    const carry = { t: 0 }
    let refused = 0
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        const n = stepsFor(1 / 60, carry)
        driver.write(n * BODY_STEP, truck, truck.controls)
        for (let k = 0; k < n; k++) {
          truck.step(ground)
          if (truck.gearbox.event === GearEvent.refused) refused++
        }
      }
    }
    driver.togglePark()
    while (Math.abs(truck.speed) < 0.8) run(0.05)
    if (assist === Assist.automatic) driver.slot(2, truck)
    else driver.shift(1, truck)
    run(8)
    const name = assist === Assist.helped ? 'Helped' : 'Automatic'
    assert.ok(truck.gearbox.gear > 0 && truck.gearbox.main.engaged, `${name}: in gear (${truck.gearbox.gear})`)
    assert.ok(refused <= 1, `${name}: refused ${refused} times`)
  }
})

test('the replay puts the truck back exactly where it was, and drives on to the same place', () => {
  const { truck, driver } = parked(Assist.helped)
  const rec = new Recording(truck.buffer.length)
  const carry = { t: 0 }
  driver.togglePark()
  driver.shift(1, truck)
  let mark = -1
  let marked: Float64Array | null = null
  drive(truck, driver, 1, carry, rec)
  driver.keys.throttle = true
  driver.keys.left = true
  // Mark a frame's start part way through the next stretch (not on a snapshot), keeping the truck as it stood.
  let frame = 0
  drive(truck, driver, 4, carry, rec, (from) => {
    if (frame++ === 131) (mark = from, marked = Float64Array.from(truck.buffer))
  })
  driver.keys.left = false
  driver.shift(1, truck)
  drive(truck, driver, 2, carry, rec)
  const live = Float64Array.from(truck.buffer)
  assert.ok(marked && mark > 0)
  const f = rec.seek(truck, FLAT, mark)
  assert.equal(rec.frameTime(f), mark)
  assert.deepEqual(truck.buffer, marked, 'seeking lands on the state as it was')
  let g = f
  while (g < rec.frameCount) g = rec.play(truck, FLAT, g)
  assert.deepEqual(truck.buffer, live, 'playing on reaches the live state, bit for bit')
  const span = rec.span(truck.time)
  assert.ok(span && span.end - span.start > 5)
})

const raw = (buttons: Record<number, number> = {}, axes: number[] = [0, 0, 0, 0]): PadRaw => ({
  buttons: Array.from({ length: 17 }, (_, i) => ({ value: buttons[i] ?? 0, pressed: (buttons[i] ?? 0) > 0.5 })),
  axes,
})

test('the pad: the defaults read as written, the sticks lose their dead zone, presses count once', () => {
  const map = bindings({})
  const r = readPad(raw({ 7: 0.8, 6: 0.25, 12: 1 }, [0.5, 0, 0.05, -1]), map, new Set())
  assert.equal(r.pedals.throttle, 0.8)
  assert.equal(r.pedals.brake, 0.25)
  assert.ok(Math.abs(r.axes.steer - -(0.5 - 0.12) / 0.88) < 1e-12, 'left stick right steers right (inverted)')
  assert.equal(r.axes.leverX, 0, 'in the dead zone')
  assert.equal(r.axes.leverY, 1, 'the right stick pushed forward')
  assert.ok(r.down.has('gearUp'))
  const again = readPad(raw({ 12: 1 }), map, r.held)
  assert.ok(again.held.has('gearUp') && !again.down.has('gearUp'), 'held, not pressed again')
})

test('the pad: a rebinding takes its input from the action that had it; reset brings the defaults back', () => {
  const s = usePadBindings.getState()
  s.reset()
  s.set('horn', PAD_DEFAULTS.throttle)
  const map = bindings()
  assert.deepEqual(map.horn, PAD_DEFAULTS.throttle)
  assert.equal(map.throttle, null)
  usePadBindings.getState().reset()
  assert.deepEqual(bindings(), PAD_DEFAULTS)
  assert.deepEqual(firstMoved(raw({ 3: 1 }), raw()), { kind: 'button', index: 3 })
  assert.deepEqual(firstMoved(raw({}, [0, 0, -0.8, 0]), raw()), { kind: 'axis', index: 2, sign: -1 })
  assert.equal(firstMoved(raw({ 3: 1 }), raw({ 3: 1 })), null, 'a button already down is not a choice')
})

test('the model has every node the poser and the cameras name', () => {
  const names = new Set(['model.glb', 'insides.glb'].flatMap((f) => readGlb(f).gltf.nodes.map((n) => n.name)))
  const wanted = [
    'Cab', 'Ballast', 'Seat_Driver', 'SteeringWheel', 'Gearbox', 'Engine', 'PitmanArm', 'RelayLever', 'GearLever',
    'RangeSwitch', 'SplitterButton', 'EngineBrakeStalk', 'FrontDriveSwitch', 'LockSwitch', 'HandValve',
    'Pedal_Accelerator', 'Pedal_Brake', 'Pedal_Clutch', 'CollarMain_34', 'CollarMain_12', 'CollarMain_LR', 'CollarSplit', 'CollarRange', 'CollarCentreLock',
    'CollarFrontDrive', 'Needle_Rpm', 'Needle_Speed', 'Needle_AirFront', 'Needle_AirRear', 'Needle_Fuel', 'Needle_Temp',
    'Cluster', 'CabInterior', 'GearLeverBody', 'KnobPlate', 'HeadSwitch', 'LampStalk', 'SeatTop_Driver', 'SeatAir_Driver', 'SeatTop_Passenger',
    'SeatAir_Passenger', 'Lit_cab',
    'Beam_L', 'Beam_R',
  ]
  for (let a = 1; a <= 4; a++) wanted.push(`Axle_${a}`, `AxleHousing_${a}`, `Wheel_${a}L`, `Wheel_${a}R`)
  for (const k of ['1L', '1R', '2L', '2R']) wanted.push(`Knuckle_${k}`)
  const missing = wanted.filter((n) => !names.has(n))
  assert.deepEqual(missing, [])
})

test('src/sim draws nothing: no three.js, no React', () => {
  const dir = new URL('../src/sim/', import.meta.url)
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.ts')) continue
    const text = readFileSync(new URL(f, dir), 'utf8')
    assert.doesNotMatch(text, /from ['"](three|@react-three\/[a-z]+|react)['"]/, f)
  }
})
