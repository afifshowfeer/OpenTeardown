import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { type Gear } from '../src/sim/drivetrain.ts'
import { combineInputs, newHeld, newKeys, newPointer, rampKeys } from '../src/sim/testDriveLogic.ts'
import { attachGeometry, setGroundLoader, setPad, tick, useTestDrive, whenReady } from '../src/sim/testDriveStore.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'

// How the car feels to drive: what a player meets in the first minutes, checked through the same paths the keys use.

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const DT = 1 / 60

/** Engine running, rolling straight east at `kmh` in `gear` with the clutch up. */
function rolling(kmh: number, gear: Gear) {
  const car = new TestDrive(geometry, flatGround(), { heading: 0 })
  car.inputs.clutch = 1
  car.ignition()
  car.advance(2.5)
  assert.ok(car.selectGear(gear))
  car.inputs.clutch = 0
  car.setSpeed(kmh / 3.6)
  car.advance(0.5)
  return car
}

test('air drag: top speed in fourth and fifth is a small car\'s, not unlimited; coasting slows the car', () => {
  for (const [gear, lo, hi] of [[4, 145, 175], [5, 140, 180]] as const) {
    const car = rolling(120, gear)
    car.inputs.throttle = 1
    for (let t = 0; t < 120; t += DT) car.update(DT)
    const kmh = car.frame.speedKmh
    assert.ok(kmh > lo && kmh < hi, `top speed in ${gear}: ${kmh.toFixed(1)} km/h`)
  }
  // Coasting in neutral from 120 km/h: drag (≈ 400 N) and rolling resistance (≈ 135 N) take ≈ 0.45 m/s².
  const car = rolling(120, 3)
  car.inputs.clutch = 1
  assert.ok(car.selectGear('N'))
  car.inputs.clutch = 0
  const v0 = car.frame.speed
  for (let t = 0; t < 5; t += DT) car.update(DT)
  const decel = (v0 - car.frame.speed) / 5
  assert.ok(decel > 0.35 && decel < 0.6, `coast-down ${decel.toFixed(2)} m/s²`)
})

test('ABS works going backwards: braking hard in reverse does not lock the front wheels', () => {
  const car = new TestDrive(geometry, flatGround(), { heading: 0 })
  car.inputs.clutch = 1
  car.ignition()
  car.advance(2.5)
  assert.ok(car.selectGear('R'))
  car.inputs.clutch = 0
  car.setSpeed(-5)
  car.inputs.brake = 1
  let locked = 0
  for (let t = 0; t < 1; t += DT) {
    car.update(DT)
    if (Math.abs(car.frame.speed) > 1 && Math.abs(car.frame.wheelSpeed[0]) < 0.5) locked += DT
  }
  assert.ok(locked < 0.1, `front wheels locked for ${locked.toFixed(2)} s`)
})

test('on the keys the car stays composed: lane changes and slaloms at 50-110 km/h, and lifting off mid-bend', () => {
  type Plan = (t: number) => -1 | 0 | 1
  const plans: Record<string, Plan> = {
    'lane change': (t) => (t < 0.6 ? 1 : t < 1.2 ? -1 : 0),
    slalom: (t) => (t < 6 ? (Math.floor(t / 0.7) % 2 ? -1 : 1) : 0),
    'hold left': (t) => (t < 3 ? 1 : 0),
  }
  for (const kmh of [50, 80, 110]) {
    for (const [name, plan] of Object.entries(plans)) {
      for (const throttle of name === 'hold left' ? [0.35, 0] : [0.35]) {
        const car = rolling(kmh, kmh > 90 ? 4 : kmh > 60 ? 3 : 2)
        const keys = newKeys(), held = newHeld(), pointer = newPointer()
        const inputs = { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }
        let beta = 0
        for (let t = 0; t < 6; t += DT) {
          const s = plan(t)
          held.left = s === 1
          held.right = s === -1
          rampKeys(keys, held, DT, (v) => v)
          combineInputs(inputs, keys, pointer, car.frame.speed)
          car.inputs.steer = inputs.steer
          car.inputs.throttle = throttle
          car.update(DT)
          const v = car.frame.velocity
          const b = Math.atan2(v[1], v[0]) - car.frame.heading
          beta = Math.max(beta, Math.abs(Math.atan2(Math.sin(b), Math.cos(b))))
        }
        const label = `${name} at ${kmh} km/h${throttle ? '' : ', lifting off'}`
        assert.ok(beta < (6 * Math.PI) / 180, `${label}: the body slid ${(beta * 180 / Math.PI).toFixed(1)}°`)
        assert.ok(car.frame.grounded.every((g) => g === 1), `${label}: a wheel left the ground`)
      }
    }
  }
})

test('anti-stall: braking to a stop in gear, braking out of reverse and pulling against the handbrake do not stall', async () => {
  setGroundLoader(async () => flatGround(10))
  attachGeometry(geometry)
  const store = () => useTestDrive.getState()
  store().open()
  store().setAntiStall(true) // the anti-stall's foot (off by default since 2026-12-16)
  const sim = (await whenReady())!
  const run = (seconds: number) => { for (let i = 0; i < seconds * 60; i++) tick(DT) }
  const select = (gear: Gear) => {
    store().hold('clutch', true)
    run(0.3)
    store().selectGear(gear)
    store().hold('clutch', false)
  }
  store().ignition()
  run(2.5)
  assert.equal(sim.frame.engine, 'running')
  select(3)
  sim.setSpeed(60 / 3.6)
  store().hold('throttle', true)
  run(1)
  store().hold('throttle', false)
  store().hold('brake', true)
  run(6)
  assert.equal(sim.frame.engine, 'running', 'stopping from 60 km/h in third')
  assert.ok(sim.frame.speed < 0.2)
  store().hold('brake', false)

  select('R')
  store().hold('throttle', true)
  run(3)
  assert.ok(sim.frame.speedKmh < -8, `reversing at ${sim.frame.speedKmh.toFixed(1)} km/h`)
  store().hold('throttle', false)
  store().hold('brake', true)
  run(3)
  assert.equal(sim.frame.engine, 'running', 'stopping in reverse')
  store().hold('brake', false)

  select(1)
  store().hold('handbrake', true)
  store().hold('throttle', true)
  run(3)
  assert.equal(sim.frame.engine, 'running', 'pulling against the handbrake')
  store().hold('handbrake', false)
  run(3)
  assert.ok(sim.frame.speedKmh > 10, `pulled away to ${sim.frame.speedKmh.toFixed(1)} km/h`)

  // Third gear at a crawl, full throttle on the gamepad's trigger: the clutch slips until the gearbox catches up.
  store().hold('brake', true)
  run(4)
  store().hold('brake', false)
  select(3)
  sim.setSpeed(1.5)
  setPad({ throttle: 1, brake: 0, clutch: 0, handbrake: 0, steer: null })
  run(4)
  setPad({ throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: null })
  assert.equal(sim.frame.engine, 'running', 'pulling away in third')
  assert.ok(sim.frame.speedKmh > 12, `third gear pulled to ${sim.frame.speedKmh.toFixed(1)} km/h`)

  // Without the anti-stall, stopping in gear stalls, and the message says why.
  store().setAntiStall(false)
  store().hold('throttle', false)
  store().hold('brake', true)
  run(5)
  assert.equal(sim.frame.engine, 'off')
  assert.match(sim.frame.message, /revs fell too low in gear/)
  store().close()
})
