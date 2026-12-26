/** Task 13 phase 5: the steering's oil and the lit torque path. */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Assist } from '../src/sim/assists.ts'
import { Bench } from '../src/sim/bench.ts'
import { FLOW_PER_TURN_RATE, newOil, PISTON_AREA, pumpFlow, steeringOil, TRAVEL_PER_TURN, turnRate } from '../src/sim/hydraulics.ts'
import { PATH_PARTS, TorquePath } from '../src/sim/torquePath.ts'
import { STEERING } from '../src/spec.ts'
import { readGlb } from './helpers/modelFile.ts'

/** Pulls away at full throttle and gives the path when the engine's torque through the clutch is greatest. */
const strongest = (b: Bench, seconds: number) => {
  const now = new TorquePath(), best = new TorquePath()
  for (let t = 0; t < seconds; t += 0.02) {
    b.step(0.02)
    now.update(b.truck)
    if (now.of('clutch') > best.of('clutch')) best.share.set(now.share)
  }
  return best
}
const run = (b: Bench, seconds: number) => { for (let t = 0; t < seconds - 1e-9; t += 0.02) b.step(0.02) }

test('the pump turns the wheel at full speed a little above idle, nearly so at idle, and an arm alone slowly', () => {
  assert.equal(turnRate(1000, true), STEERING.maxTurnsPerSecond)
  const idle = turnRate(600, true)
  assert.ok(idle > 0.9 && idle < STEERING.maxTurnsPerSecond, `${idle} at idle`)
  assert.equal(turnRate(0, false), STEERING.hydraulics.byArm)
  assert.ok(pumpFlow(2000) === STEERING.hydraulics.flowLimit)
  assert.ok(Math.abs(FLOW_PER_TURN_RATE - PISTON_AREA * TRAVEL_PER_TURN * 6e4) < 1e-12)
})

test('lock to lock on the spot: about 4 s with the engine idling, over 15 with it off', () => {
  const time = (running: boolean) => {
    const b = new Bench({ assist: Assist.helped, gear: 0, parked: true })
    run(b, 0.5)
    b.driver.touch.steer = 1
    run(b, 12)
    if (!running) {
      b.driver.ignition(true, true)
      run(b, 0.1)
      b.driver.ignition(false, true)
      b.driver.sw.key = 0
      run(b, 3)
      assert.ok(!b.truck.engine.running)
    }
    b.driver.touch.steer = -1
    let t = 0
    while (b.truck.chassis.handwheel > -STEERING.turnsLockToLock / 2 + 0.01 && t < 40) { b.step(0.02); t += 0.02 }
    return t
  }
  const on = time(true), off = time(false)
  assert.ok(on > 3.5 && on < 6, `${on} s`)
  assert.ok(off > 15 && off < 25, `${off} s`)
})

test('the pressure: high turning on the spot, low rolling straight, none with the engine off', () => {
  const b = new Bench({ assist: Assist.helped, gear: 0, parked: true })
  run(b, 0.5)
  const straight = steeringOil(b.truck, 0, newOil())
  assert.ok(straight.pressure < 20, `${straight.pressure} bar straight ahead`)
  b.driver.touch.steer = 1
  run(b, 1)
  const oil = steeringOil(b.truck, 1, newOil())
  assert.ok(oil.pressure > 70 && oil.pressure <= STEERING.hydraulics.relief + 1e-9, `${oil.pressure} bar on the spot`)
  assert.equal(oil.side, 1)
  assert.ok(oil.hands < 60, `${oil.hands} N at the rim with help`)
  assert.ok(oil.taken <= oil.flow + 1e-9)
})

test('every part the torque path lights is in the model', () => {
  const names = new Set(['model.glb', 'insides.glb'].flatMap((f) => readGlb(f).gltf.nodes.map((n) => n.name)))
  assert.deepEqual(PATH_PARTS.filter((p) => !names.has(p.name)).map((p) => p.name), [])
})

test('the torque path follows the gear, the range, the split and the front drive, and turns round off the accelerator', () => {
  const b = new Bench({ assist: Assist.helped, gear: 0, parked: false, frontDrive: 1 })
  let path = new TorquePath()
  path.update(b.truck)
  for (const s of ['main1', 'mainshaft', 'output', 'rear']) assert.ok(Math.abs(path.of(s)) < 0.02, `${s} in neutral: ${path.of(s)}`)
  b.driver.toGear(3, b.truck) // 1L: the main box's 1, low range, low split
  run(b, 2.5)
  b.driver.keys.throttle = true
  path = strongest(b, 1.5)
  assert.equal(b.truck.gearbox.gear, 3)
  for (const s of ['engine', 'clutch', 'counter', 'main1', 'collar12', 'mainshaft', 'drive', 'aux', 'reduction', 'output', 'front', 'rear', 'axle1', 'wheel4R']) assert.ok(path.of(s) > 0.05, `${s}: ${path.of(s)}`)
  for (const s of ['main2', 'main3', 'collar34', 'collarLR', 'splitter']) assert.equal(path.of(s), 0, s)
  // The splitter over to high: its own gear carries it now.
  b.driver.keys.throttle = false
  b.driver.toggleSplit()
  run(b, 1.5)
  b.driver.keys.throttle = true
  path = strongest(b, 1)
  assert.equal(b.truck.gearbox.gear, 4)
  assert.ok(path.of('splitter') > 0.05 && path.of('drive') === 0, `splitter ${path.of('splitter')}, drive ${path.of('drive')}`)
  // 8x4: nothing to the front.
  b.driver.keys.throttle = false
  b.driver.toggleFront()
  run(b, 2)
  b.driver.keys.throttle = true
  path = strongest(b, 2)
  assert.ok(b.truck.driveline.frontOut)
  assert.ok(Math.abs(path.of('front')) < 0.05 && path.of('rear') > 0.05, `front ${path.of('front')}, rear ${path.of('rear')}`)
  // Off the accelerator the wheels turn the engine.
  b.driver.keys.throttle = false
  run(b, 0.6)
  path.update(b.truck)
  assert.ok(path.of('output') < 0, `${path.of('output')}`)
})
