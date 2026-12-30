import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Drivetrain, type Pedals } from '../src/sim/drivetrain.ts'

const pedals = (p: Partial<Pedals> = {}): Pedals => ({ throttle: 0, clutch: 0, brake: 0, ...p })

/** Runs the model for `seconds`, with pedals that may change over time. */
function run(car: Drivetrain, seconds: number, at: (t: number) => Pedals) {
  for (let t = 0; t < seconds; t += 1 / 60) car.update(1 / 60, at(t))
}

function idling() {
  const car = new Drivetrain()
  car.ignition(pedals({ clutch: 1 }))
  run(car, 3, () => pedals({ clutch: 1 }))
  return car
}

test('the engine starts and settles at idle', () => {
  const car = idling()
  assert.equal(car.state, 'running')
  assert.ok(car.rpm > 750 && car.rpm < 950, `idle at ${car.rpm.toFixed(0)} rpm`)
})

test('it will not start in gear with the clutch up', () => {
  const car = new Drivetrain()
  car.selectGear(1, pedals({ clutch: 1 }))
  car.ignition(pedals())
  assert.equal(car.state, 'off')
})

test('gears only go in with the clutch pressed', () => {
  const car = idling()
  assert.equal(car.selectGear(1, pedals()), false)
  assert.equal(car.gear, 'N')
  assert.equal(car.selectGear(1, pedals({ clutch: 1 })), true)
  assert.equal(car.gear, 1)
})

test('dropping the clutch in first gear with no throttle stalls the engine', () => {
  const car = idling()
  car.selectGear(1, pedals({ clutch: 1 }))
  run(car, 2, () => pedals())
  assert.equal(car.state, 'off')
  assert.match(car.message, /Stalled/)
})

test('a smooth clutch release with some throttle pulls away', () => {
  const car = idling()
  car.selectGear(1, pedals({ clutch: 1 }))
  run(car, 5, (t) => pedals({ throttle: 0.4, clutch: Math.max(0, 1 - t / 2.5) }))
  assert.equal(car.state, 'running')
  assert.ok(car.speedKmh > 8, `moving at ${car.speedKmh.toFixed(1)} km/h`)
  // Once the clutch is fully up, engine and gearbox turn together.
  assert.equal(car.clutchState(pedals()), 'engaged')
  assert.ok(Math.abs(car.engine - car.input) * 60 / (2 * Math.PI) < 40)
})

test('in neutral the input shaft follows the engine but the wheels do not', () => {
  const car = idling()
  run(car, 1, () => pedals())
  assert.ok(Math.abs(car.input - car.engine) < 2)
  assert.equal(car.wheel, 0)
})

test('the brakes stop the car and warm up', () => {
  const car = idling()
  car.selectGear(1, pedals({ clutch: 1 }))
  run(car, 5, (t) => pedals({ throttle: 0.5, clutch: Math.max(0, 1 - t / 2) }))
  car.selectGear(2, pedals({ clutch: 1 }))
  run(car, 4, (t) => pedals({ throttle: 0.6, clutch: t < 0.5 ? 1 - t * 2 : 0 }))
  const speed = car.speedKmh
  assert.ok(speed > 20, `reached ${speed.toFixed(1)} km/h`)
  run(car, 6, () => pedals({ clutch: 1, brake: 1 }))
  assert.ok(Math.abs(car.speedKmh) < 0.5, `still at ${car.speedKmh.toFixed(2)} km/h`)
  assert.ok(car.brakeHeat > 1, `the front discs are ${car.brakeHeat.toFixed(1)} K warmer`)
  assert.equal(car.state, 'running')
})

test('the rev limiter holds a free-revving engine', () => {
  const car = idling()
  run(car, 4, () => pedals({ throttle: 1 }))
  assert.ok(car.rpm < 6700 && car.rpm > 5800, `${car.rpm.toFixed(0)} rpm`)
})
