import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BrakeSystem } from '../src/sim/braking.ts'
import { Drivetrain } from '../src/sim/drivetrain.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'

/** One pedal, one car: the Engine view, the Brakes view and the test drive must not teach three different brakes. */

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const FROM = 100 / 3.6

/** The Engine view's car rolling at `speed` m/s, out of gear. */
function rolling(speed: number, engine: 'off' | 'running' = 'running') {
  const car = new Drivetrain()
  car.wheel = speed / car.spec.wheelRadius
  car.brakes!.setSpeed(Math.abs(speed))
  car.state = engine
  car.engine = engine === 'off' ? 0 : 90
  return car
}

const stops = {
  engineView(pedal: number, from = FROM, engine: 'off' | 'running' = 'running') {
    const car = rolling(from, engine)
    let distance = 0, time = 0
    for (; Math.abs(car.speedKmh) > 0.1 && time < 60; time += 1 / 60) {
      car.update(1 / 60, { throttle: 0, clutch: 1, brake: pedal })
      distance += (Math.abs(car.speedKmh) / 3.6) / 60
    }
    return { distance, time, car }
  },
  brakesView(pedal: number) {
    const car = new BrakeSystem(undefined, FROM)
    for (let time = 0; car.speed > 0.03 && time < 60; time += 1 / 60) car.update(1 / 60, { pedal, abs: true, cruise: 0 })
    return car.stop!.distance
  },
  testDrive(pedal: number) {
    const car = new TestDrive(geometry, flatGround(), { heading: Math.PI / 2 })
    car.advance(1)
    car.setSpeed(FROM)
    car.inputs.clutch = 1
    car.inputs.brake = pedal
    const y = car.frame.position[1]
    for (let time = 0; car.frame.speedKmh > 0.1 && time < 60; time += 0.01) car.advance(0.01)
    return car.frame.position[1] - y
  },
}

test('from half pedal up, the Engine view, the Brakes view and the test drive stop within 5 % of each other', () => {
  for (const pedal of [0.5, 0.7, 1]) {
    const all = [stops.engineView(pedal).distance, stops.brakesView(pedal), stops.testDrive(pedal)]
    const said = `${pedal * 100} % pedal: Engine view ${all[0].toFixed(1)} m, Brakes view ${all[1].toFixed(1)} m, test drive ${all[2].toFixed(1)} m`
    assert.ok(Math.max(...all) / Math.min(...all) < 1.05, said)
  }
})

test('a light pedal hardly brakes in the Engine view, as in the other two', () => {
  const car = rolling(50 / 3.6), coasting = rolling(50 / 3.6)
  car.update(3, { throttle: 0, clutch: 1, brake: 0.25 })
  coasting.update(3, { throttle: 0, clutch: 1, brake: 0 })
  assert.equal(car.brakeTorque, 0, 'the pads only just touch')
  assert.ok(Math.abs(car.speedKmh - coasting.speedKmh) < 0.01)
})

test('with the engine off the pedal brakes as before: the pressure comes from its travel, only the foot has more to do', () => {
  const on = stops.engineView(0.7), off = stops.engineView(0.7, FROM, 'off')
  assert.ok(Math.abs(on.distance / off.distance - 1) < 0.01, `${on.distance.toFixed(1)} m running, ${off.distance.toFixed(1)} m off`)
})

test('the brakes stop the car rolling back too, and hold it against a clutch that bites', () => {
  const back = stops.engineView(0.6, -5)
  assert.ok(back.distance > 1 && back.distance < 6, `${back.distance.toFixed(2)} m from 18 km/h in reverse`)
  const car = rolling(0)
  car.selectGear(1, { throttle: 0, clutch: 1, brake: 1 })
  car.update(3, { throttle: 0.9, clutch: 0.64, brake: 1 })
  assert.ok(car.clutchTorque > 30, `${car.clutchTorque.toFixed(0)} N·m through the clutch`)
  assert.ok(car.speedKmh < 0.1, `creeps at ${car.speedKmh.toFixed(3)} km/h`)
})

test('hard stops warm the front discs as in the Brakes view, and one is not enough to make them glow', () => {
  const { car } = stops.engineView(1)
  const other = new BrakeSystem(undefined, FROM)
  other.update(6, { pedal: 1, abs: true, cruise: 0 })
  assert.ok(Math.abs(car.brakeHeat / other.axles.front.heat - 1) < 0.1, `${car.brakeHeat.toFixed(0)} K against ${other.axles.front.heat.toFixed(0)} K`)
  assert.ok(car.brakeHeat > 40 && car.brakeHeat < 120)
})

test('with the brake up they cost the car nothing: it gathers speed as it did without them', () => {
  const car = rolling(10)
  car.selectGear(2, { throttle: 0, clutch: 1, brake: 0 })
  const before = car.wheel
  car.update(2, { throttle: 0, clutch: 1, brake: 0 })
  // Rolling resistance and air drag alone, on the car and its wheels.
  const { mass, wheelRadius: r } = car.spec
  const drag = 0.012 * mass * 9.81 + 0.5 * 1.2 * 0.66 * 9.88 ** 2
  const expected = (drag * r * 2) / (mass * r * r + 4)
  assert.ok(Math.abs((before - car.wheel) / expected - 1) < 0.03, `lost ${(before - car.wheel).toFixed(3)} rad/s, not ${expected.toFixed(3)}`)
})
