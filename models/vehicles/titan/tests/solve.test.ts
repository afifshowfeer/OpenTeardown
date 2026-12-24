/**
 * Phase 3: the shaft solver (src/sim/solve.ts). Its first test (TRUCK.md phase 3 step 1): one open differential and two
 * wheels give the car's `stepWheels` numbers to 1e-9. Then the joints' algebra: an inelastic joining keeps momentum, a gear's
 * torque, a differential's split, a lock, a spring's period, redundant joints, and determinism.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SPEC, DRIVELINE_STEP, Drivetrain, type Pedals } from '../../aster-a1/src/sim/drivetrain.ts'
import { StateLayout } from '../src/sim/contracts.ts'
import { ShaftSystem } from '../src/sim/solve.ts'

/** The car's private figures in drivetrain.ts (J_INPUT, J_WHEEL): the clutch disc and input shaft, each front wheel. */
const CAR_J_INPUT = 0.04
const CAR_J_WHEEL = 1.0

function system(build: (s: ShaftSystem) => void) {
  const s = new ShaftSystem('test')
  build(s)
  const layout = new StateLayout()
  s.seal(layout)
  s.bind(layout, layout.allocate())
  return s
}

/** A small deterministic random sequence (no Math.random in tests that must repeat). */
function rng(seed: number) {
  let x = seed >>> 0
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0
    return x / 4294967296
  }
}

function carSystem(reduction: number) {
  let diff = -1
  const s = system((s) => {
    s.addBody('input', CAR_J_INPUT)
    s.addBody('wheel L', CAR_J_WHEEL)
    s.addBody('wheel R', CAR_J_WHEEL)
    // The car folds the carrier into the input shaft: input = reduction × (L + R) / 2.
    diff = s.addRow('differential', 0, 1, 1, -reduction / 2, 2, -reduction / 2)
  })
  return { s, diff }
}

function carInGear(gear: 1 | 2 | 3 | 4 | 5) {
  const car = new Drivetrain(DEFAULT_SPEC, { differential: true })
  car.state = 'running'
  car.gear = gear
  car.engine = 2600 / (60 / (2 * Math.PI))
  car.wheelL = 18.2
  car.wheelR = 19.7
  car.input = (car.reduction! * (car.wheelL + car.wheelR)) / 2
  return car
}

const close = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b))

test('first test: one open differential and two wheels give the car\'s stepWheels numbers to 1e-9 (in gear, every step)', () => {
  for (const gear of [1, 2, 3, 4, 5] as const) {
    const car = carInGear(gear)
    const r = car.reduction!
    const { s } = carSystem(r)
    const rand = rng(gear * 77)
    const pedals: Pedals = { throttle: 0, clutch: 0, brake: 0 }
    for (let n = 0; n < 4000; n++) {
      // The same state on both, then one step with the same outside torques.
      s.omega[0] = car.input
      s.omega[1] = car.wheelL
      s.omega[2] = car.wheelR
      pedals.throttle = rand()
      pedals.clutch = 0.6 * rand()
      car.load.torqueL = 900 * (rand() - 0.5)
      car.load.torqueR = 900 * (rand() - 0.5)
      car.load.stiffL = 300 * rand()
      car.load.stiffR = 300 * rand()
      car.update(DRIVELINE_STEP, pedals)
      s.clearLoads()
      s.torque[0] = car.clutchTorque
      s.torque[1] = car.load.torqueL
      s.torque[2] = car.load.torqueR
      s.stiff[1] = car.load.stiffL
      s.stiff[2] = car.load.stiffR
      s.solve(DRIVELINE_STEP)
      assert.ok(close(s.omega[1], car.wheelL, 1e-9), `gear ${gear} step ${n}: left ${s.omega[1]} vs ${car.wheelL}`)
      assert.ok(close(s.omega[2], car.wheelR, 1e-9), `gear ${gear} step ${n}: right ${s.omega[2]} vs ${car.wheelR}`)
      assert.ok(close(s.omega[0], car.input, 1e-9), `gear ${gear} step ${n}: input ${s.omega[0]} vs ${car.input}`)
    }
  }
})

test('the same, running free for 20,000 steps from one start (no re-syncing): still within 1e-9', () => {
  const car = carInGear(2)
  const { s } = carSystem(car.reduction!)
  s.omega[0] = car.input
  s.omega[1] = car.wheelL
  s.omega[2] = car.wheelR
  const pedals: Pedals = { throttle: 0.7, clutch: 0, brake: 0 }
  let worst = 0
  for (let n = 0; n < 20000; n++) {
    // Tyre-like loads that depend on each wheel's own speed (as the test drive's do), so a drift would grow.
    car.load.torqueL = -40 * (car.wheelL - 25)
    car.load.torqueR = -55 * (car.wheelR - 24)
    car.load.stiffL = 40
    car.load.stiffR = 55
    car.update(DRIVELINE_STEP, pedals)
    s.clearLoads()
    s.torque[0] = car.clutchTorque
    s.torque[1] = -40 * (s.omega[1] - 25)
    s.torque[2] = -55 * (s.omega[2] - 24)
    s.stiff[1] = 40
    s.stiff[2] = 55
    s.solve(DRIVELINE_STEP)
    worst = Math.max(worst, Math.abs(s.omega[1] - car.wheelL), Math.abs(s.omega[2] - car.wheelR))
  }
  assert.ok(worst < 1e-9, `largest difference ${worst}`)
})

test('in neutral the input and each wheel turn on their own, as the car\'s do', () => {
  const car = carInGear(2)
  const { s, diff } = carSystem(car.reduction!)
  car.gear = 'N'
  s.setActive(diff, false)
  const rand = rng(5)
  const pedals: Pedals = { throttle: 0.3, clutch: 0, brake: 0 }
  for (let n = 0; n < 2000; n++) {
    s.omega[0] = car.input
    s.omega[1] = car.wheelL
    s.omega[2] = car.wheelR
    car.load.torqueL = 400 * (rand() - 0.5)
    car.load.torqueR = 400 * (rand() - 0.5)
    car.load.stiffL = 100 * rand()
    car.load.stiffR = 100 * rand()
    const input0 = car.input
    car.update(DRIVELINE_STEP, pedals)
    s.clearLoads()
    s.torque[0] = car.clutchTorque - 0.4 * Math.tanh(input0)
    s.torque[1] = car.load.torqueL
    s.torque[2] = car.load.torqueR
    s.stiff[1] = car.load.stiffL
    s.stiff[2] = car.load.stiffR
    s.solve(DRIVELINE_STEP)
    assert.ok(close(s.omega[0], car.input, 1e-9) && close(s.omega[1], car.wheelL, 1e-9) && close(s.omega[2], car.wheelR, 1e-9), `step ${n}`)
  }
})

test('a joint going in is a perfectly inelastic joining: momentum kept, energy lost, and that impulse is no carried torque', () => {
  let gear = -1
  const s = system((s) => {
    s.addBody('a', 1)
    s.addBody('b', 3)
    gear = s.addGear('a = 2 b', 0, 1, 2, false)
  })
  s.omega[0] = 10
  s.omega[1] = 2
  const e0 = 0.5 * 1 * 100 + 0.5 * 3 * 4
  s.setActive(gear, true)
  s.clearLoads()
  s.solve(1e-3)
  // Generalised momentum along the joint: 2·J_a·ω_a + J_b·ω_b = (4 J_a + J_b)·ω_b.
  assert.ok(Math.abs(s.omega[1] - 26 / 7) < 1e-12)
  assert.ok(Math.abs(s.omega[0] - 52 / 7) < 1e-12)
  const e1 = 0.5 * s.omega[0] ** 2 + 1.5 * s.omega[1] ** 2
  assert.ok(e1 < e0)
  assert.ok(Math.abs(s.lambda[gear]) < 1e-9, `no torque carried with nothing pushing: ${s.lambda[gear]}`)
})

test('a gear\'s torque: λ on the fast side, −r·λ on the slow side, each body\'s acceleration as Newton says', () => {
  let gear = -1
  const s = system((s) => {
    s.addBody('a', 1)
    s.addBody('b', 2)
    gear = s.addGear('a = 3 b', 0, 1, 3)
  })
  s.clearLoads()
  s.torque[0] = 10
  const h = 1e-3
  s.solve(h)
  // Gᵀ·J·G = 9·1 + 2 = 11, b's acceleration 30 / 11; a's joint torque J·α − τ = 90/11 − 10.
  assert.ok(Math.abs(s.omega[1] / h - 30 / 11) < 1e-9)
  assert.ok(Math.abs(s.lambda[gear] - (90 / 11 - 10)) < 1e-9)
  assert.ok(Math.abs(-3 * s.lambda[gear] - 2 * (30 / 11)) < 1e-9, 'b is driven by −r·λ')
})

test('an open differential splits its carrier\'s torque in its fixed shares whatever the sides\' speeds; locked, the sides turn together', () => {
  let diff = -1, lock = -1
  const s = system((s) => {
    s.addBody('carrier', 0.2)
    s.addBody('front', 0.5)
    s.addBody('rear', 0.5)
    diff = s.addDiff('centre', 0, 1, 2, 0.4)
    lock = s.addRow('lock', 0, 1, 2, -1, -1, 0, false)
  })
  s.omega[1] = 10
  s.omega[2] = 4
  s.omega[0] = 0.4 * 10 + 0.6 * 4
  const h = 1e-4
  for (let n = 0; n < 100; n++) {
    s.clearLoads()
    s.torque[0] = 1000
    // Different loads on the sides: a stiff brake on the rear, a light drag on the front.
    s.torque[1] = -2 * s.omega[1]
    s.stiff[1] = 2
    s.torque[2] = -500 * s.omega[2]
    s.stiff[2] = 500
    s.solve(h)
  }
  const carrierIn = -s.lambda[diff]
  const front = -0.4 * s.lambda[diff], rear = -0.6 * s.lambda[diff]
  assert.ok(Math.abs(front / (front + rear) - 0.4) < 1e-12, 'the front side gets 40 %')
  assert.ok(Math.abs(s.jointTorque[1] - front) < 1e-6 && Math.abs(s.jointTorque[2] - rear) < 1e-6, 'and that is what drives each side')
  assert.ok(carrierIn > 900, `the carrier passes nearly all its torque (${carrierIn.toFixed(1)})`)
  assert.ok(s.omega[1] - s.omega[2] > 10, 'open: the lightly loaded side runs away')
  s.setActive(lock, true)
  for (let n = 0; n < 10; n++) {
    s.clearLoads()
    s.torque[0] = 1000
    s.solve(h)
  }
  assert.ok(Math.abs(s.omega[1] - s.omega[2]) < 1e-9 && Math.abs(s.omega[0] - s.omega[1]) < 1e-9, 'locked: all three turn together')
})

test('a propshaft\'s give: the spring rings at √(k/J_eff), momentum is kept exactly, and the twist holds its torque', () => {
  let prop = -1
  const s = system((s) => {
    s.addBody('a', 1)
    s.addBody('b', 1)
    prop = s.addCoupling('prop', 0, 1)
  })
  const k = 1000, h = 1 / 4000
  s.omega[0] = 1
  let theta = 0
  let lastU = 1, crossings: number[] = [], t = 0
  for (let n = 0; n < 4000; n++) {
    s.clearLoads()
    s.setCoupling(prop, 1, k * theta, h * k)
    s.solve(h)
    const u = s.omega[0] - s.omega[1]
    theta += h * u
    t += h
    if (lastU > 0 && u <= 0) crossings.push(t)
    lastU = u
    assert.ok(Math.abs(s.omega[0] + s.omega[1] - 1) < 1e-12, 'momentum kept')
  }
  const period = (crossings[crossings.length - 1] - crossings[0]) / (crossings.length - 1)
  const expected = (2 * Math.PI) / Math.sqrt(2 * k)
  assert.ok(Math.abs(period / expected - 1) < 0.01, `period ${period.toFixed(5)} s, expected ${expected.toFixed(5)}`)
  // T = k·θ_old + h·k·u_new = k·θ_new: the torque is the new twist's.
  assert.ok(Math.abs(s.couplingTorque[prop] - k * theta) < 1e-9, `${s.couplingTorque[prop]} vs ${k * theta}`)
})

test('redundant joints (a lock on an already locked differential) are taken once, and nothing breaks', () => {
  let diff = -1, lockA = -1, lockB = -1
  const s = system((s) => {
    s.addBody('carrier', 0.2)
    s.addBody('a', 0.5)
    s.addBody('b', 0.5)
    diff = s.addDiff('diff', 0, 1, 2, 0.5)
    lockA = s.addRow('carrier-a', 0, 1, 1, -1)
    lockB = s.addRow('carrier-b', 0, 1, 2, -1)
  })
  s.clearLoads()
  s.torque[1] = 50
  s.solve(1e-3)
  assert.equal(s.freeSpeeds, 1)
  assert.ok(Math.abs(s.omega[0] - s.omega[1]) < 1e-12 && Math.abs(s.omega[1] - s.omega[2]) < 1e-12)
  assert.ok(Number.isFinite(s.lambda[diff] + s.lambda[lockA] + s.lambda[lockB]))
})

test('deterministic: the same steps give the same speeds to the last digit', () => {
  const run = () => {
    const car = carInGear(3)
    const { s } = carSystem(car.reduction!)
    s.omega[0] = car.input
    s.omega[1] = car.wheelL
    s.omega[2] = car.wheelR
    const rand = rng(99)
    for (let n = 0; n < 5000; n++) {
      s.clearLoads()
      s.torque[0] = 200 * rand()
      s.torque[1] = 300 * (rand() - 0.5)
      s.stiff[2] = 50 * rand()
      s.solve(DRIVELINE_STEP)
    }
    return Array.from(s.omega)
  }
  const a = run(), b = run()
  for (let i = 0; i < a.length; i++) assert.ok(Object.is(a[i], b[i]))
})
