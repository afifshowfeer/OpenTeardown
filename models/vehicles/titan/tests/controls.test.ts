/**
 * Task 13 phase 8: the controls of TRUCK_REVAMP.md 4.7. One press starts or stops the engine; the clutch let go under a thumb
 * comes up by itself; the engine brake and the locks go round from one key; every key does one thing, the car's wherever both
 * have the control; the wheel's two turns, lock to lock.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { WHEEL_LOCK } from '@openteardown/drive/ui/steerMath.ts'
import { ACTIONS as CAR } from '../../aster-a1/src/ui/testDriveActions.ts'
import { ACTIONS } from '../src/ui/driveActions.ts'
import { Assist } from '../src/sim/assists.ts'
import { BODY_STEP } from '../src/sim/contracts.ts'
import { CRANK_PATIENCE, Driver } from '../src/sim/driveHand.ts'
import { LOCK_TURNS } from '../src/sim/steering.ts'
import { Truck } from '../src/sim/truck.ts'

const FLAT = flatGround(0)
const start = (running: boolean, assist: number = Assist.ultra) => {
  const t = new Truck()
  t.reset(FLAT, 0, 0, 0, { gear: 0, running, parked: true, assist })
  const d = new Driver(assist)
  d.takeFrom(t)
  return { t, d, run: (s: number, until = () => false) => {
    let at = 0
    for (; at < s && !until(); at += BODY_STEP) {
      d.write(BODY_STEP, t, t.controls)
      t.step(FLAT)
    }
    return at
  } }
}

test('one press starts the engine and one stops it', () => {
  const { t, d, run } = start(false)
  d.startStop(t.engine.running)
  const took = run(CRANK_PATIENCE, () => t.engine.running)
  assert.ok(t.engine.running && took < 3, `running after ${took.toFixed(1)} s`)
  run(1)
  assert.equal(d.sw.key, 1, 'the key springs back to on by itself')
  assert.ok(t.engine.running)
  d.startStop(true)
  run(4)
  assert.equal(t.engine.running, false)
  assert.equal(d.sw.key, 0)
})

test('a second press while it turns over lets the key go, and a start that never fires gives up', () => {
  const a = start(false)
  a.d.startStop(false)
  a.run(0.1)
  a.d.startStop(false)
  assert.equal(a.d.sw.key, 1)
  // The key alone: the time runs out with no engine to run.
  const b = start(false)
  b.d.startStop(false)
  for (let s = 0; s < CRANK_PATIENCE + 0.1; s += BODY_STEP) b.d.write(BODY_STEP, b.t, b.t.controls)
  assert.equal(b.d.sw.key, 1)
})

test('the clutch let go under a thumb comes up at the foot’s rate, not at once', () => {
  const { t, d, run } = start(true)
  d.touch.clutch = 1
  run(0.6)
  assert.ok(t.clutchPedal > 0.95)
  d.letGoClutch()
  run(0.05)
  assert.ok(t.clutchPedal > 0.6, `still ${t.clutchPedal.toFixed(2)} down just after`)
  run(2)
  assert.ok(t.clutchPedal < 0.02)
})

test('the engine brake and the locks go round from one press', () => {
  const d = new Driver(Assist.ultra)
  const stalk = [0, 1, 2, 3].map(() => (d.cycleStalk(), d.sw.engineBrake)), locks = [0, 1, 2, 3].map(() => (d.cycleLocks(), d.sw.locks))
  assert.deepEqual(stalk, [1, 2, 3, 0])
  assert.deepEqual(locks, [1, 2, 3, 0])
})

test('every key does one thing, and the car’s wherever both have the control', () => {
  const by = new Map<string, string>()
  for (const a of ACTIONS) for (const k of a.keys) {
    assert.ok(!by.has(k), `${k}: ${by.get(k)} and ${a.id}`)
    by.set(k, a.id)
  }
  assert.equal(new Set(ACTIONS.map((a) => a.id)).size, ACTIONS.length)
  const same = ['throttle', 'brake', 'clutch', 'left', 'right', 'ignition', 'headlamps', 'mainBeam', 'flash', 'indicateLeft', 'indicateRight',
    'hazards', 'driving', 'system', 'slow', 'pause', 'recover', 'home', 'sound', 'neutral']
  for (const carId of same) {
    const id = carId === 'hazards' ? 'hazardLamps' : carId
    const car = CAR.find((a) => a.id === carId), truck = ACTIONS.find((a) => a.id === id)
    assert.ok(car, `the car has ${carId}`)
    assert.ok(truck, `the truck has ${id}`)
    for (const k of car.keys) assert.equal(by.get(k), id, `${k} is ${id} in the car`)
  }
  // The truck's own (Z and X are its range and splitter, so the replay is on L).
  for (const [k, id] of [['KeyL', 'replay'], ['KeyB', 'stalk'], ['KeyJ', 'locks'], ['KeyO', 'frontDrive'], ['KeyY', 'horn'], ['KeyZ', 'range'], ['KeyX', 'split'], ['Slash', 'hold']]) assert.equal(by.get(k), id)
})

test('the on-screen wheel turns 900° as the car’s, or the truck’s own turns', () => {
  assert.equal(WHEEL_LOCK, 900)
  assert.ok(LOCK_TURNS * 2 >= 5 && LOCK_TURNS * 2 <= 6)
})
