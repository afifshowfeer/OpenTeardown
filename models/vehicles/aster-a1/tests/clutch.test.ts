import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Drivetrain, releaseClutch } from '../src/sim/drivetrain.ts'

/** Starts, takes first gear and lets the clutch up as the Shift key does, at the given throttle. */
function pullAway(antiStall: boolean, throttle: number) {
  const car = new Drivetrain()
  const pedals = { throttle: 0, clutch: 1, brake: 0 }
  car.ignition(pedals)
  for (let i = 0; i < 300; i++) car.update(0.01, pedals)
  car.selectGear(1, pedals)
  for (let t = 0; t < 10; t += 0.01) {
    pedals.clutch = releaseClutch(car, pedals.clutch, 0.9, 0.01, antiStall)
    pedals.throttle = t > 1 ? throttle : 0
    car.update(0.01, pedals)
  }
  return { car, clutch: pedals.clutch }
}

test('letting the clutch straight up with no throttle stalls, unless anti-stall feathers it', () => {
  assert.equal(pullAway(false, 0).car.state, 'off')
  for (const throttle of [0, 0.4, 1]) {
    const { car, clutch } = pullAway(true, throttle)
    assert.equal(car.state, 'running', `throttle ${throttle}`)
    assert.ok(car.speedKmh > 3, `moving at throttle ${throttle}: ${car.speedKmh}`)
    assert.equal(clutch, 0, `clutch fully up at throttle ${throttle}`)
  }
})
