/** Phase 0: the contracts between the lanes agree with the car's join, and the state buffer works as promised. */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  AXLES, BODY_STEP, CONTROL_KEYS, DRIVELINE_STEP, HOLD, StateLayout, SUBSTEPS, WHEELS, addFriction, newControls, newWheelLoads,
  packControls, unpackControls, wheelIndex,
} from '../src/sim/contracts.ts'
import { DRIVELINE_STEP as CAR_DRIVELINE_STEP } from '../../aster-a1/src/sim/drivetrain.ts'
import { BODY_STEP as CAR_BODY_STEP } from '../../aster-a1/src/sim/testDrive.ts'

test('the time steps are the car\'s', () => {
  assert.equal(BODY_STEP, CAR_BODY_STEP)
  assert.equal(DRIVELINE_STEP, CAR_DRIVELINE_STEP)
  assert.equal(SUBSTEPS, Math.round(BODY_STEP / DRIVELINE_STEP))
})

test('wheels are axle-major, left then right', () => {
  assert.equal(WHEELS, 2 * AXLES)
  assert.equal(wheelIndex(0, 0), 0)
  assert.equal(wheelIndex(0, 1), 1)
  assert.equal(wheelIndex(3, 1), 7)
})

test('friction is the car\'s rule: a damper that stops a wheel and holds it, never reverses it', () => {
  const loads = newWheelLoads()
  // The car (testDrive.ts wheelTorque): friction = capacity / max(|ω|, HOLD); torque −= friction·ω; stiff += friction.
  for (const omega of [12, -3, 0.5, 0]) {
    loads.torque.fill(0)
    loads.stiff.fill(0)
    addFriction(loads, 2, 900, omega)
    const rate = 900 / Math.max(Math.abs(omega), HOLD)
    assert.ok(loads.torque[2] === -rate * omega)
    assert.equal(loads.stiff[2], rate)
    // An implicit step from omega with only this friction and inertia J lands between 0 and omega.
    const J = 36
    const h = DRIVELINE_STEP
    const next = omega + (h * loads.torque[2]) / (J + h * loads.stiff[2])
    assert.ok(Math.sign(next) === Math.sign(omega) || next === 0 || Math.abs(next) < 1e-12, `ω ${omega} → ${next}`)
    assert.ok(Math.abs(next) <= Math.abs(omega))
  }
  // Friction adds to what is there: the tyre's share first, the brake after.
  loads.torque[0] = 100
  loads.stiff[0] = 5
  addFriction(loads, 0, 50, 10)
  assert.equal(loads.torque[0], 100 - 50)
  assert.equal(loads.stiff[0], 5 + 5)
})

test('a controls record packs into numbers and back unchanged', () => {
  const c = newControls()
  c.throttle = 0.37
  c.leverX = -1
  c.leverY = 1
  c.locks = 3
  c.lamps = 2 | 32
  c.assist = 0
  const buf = new Float64Array(CONTROL_KEYS.length + 4)
  packControls(c, buf, 2)
  const back = newControls()
  unpackControls(buf, 2, back)
  assert.deepEqual(back, c)
  // Every field is in the order, once.
  assert.equal(new Set(CONTROL_KEYS).size, CONTROL_KEYS.length)
  assert.deepEqual([...CONTROL_KEYS].sort(), Object.keys(newControls()).sort())
})

test('the truck\'s state is one buffer: slices, views, copies', () => {
  const layout = new StateLayout()
  const engine = layout.reserve('engine', 3)
  const wheels = layout.reserve('wheels', WHEELS)
  assert.throws(() => layout.reserve('engine', 1), /twice/)
  const buffer = layout.allocate()
  assert.equal(buffer.length, 3 + WHEELS)
  assert.throws(() => layout.reserve('late', 1), /already allocated/)
  const e = layout.view(buffer, engine)
  const w = layout.view(buffer, wheels)
  e[0] = 62.8
  w[7] = -4
  assert.equal(buffer[0], 62.8)
  assert.equal(buffer[3 + 7], -4)
  // A snapshot is a copy of the one buffer; restoring it restores every module's view.
  const snap = buffer.slice()
  e[0] = 0
  w[7] = 0
  buffer.set(snap)
  assert.equal(e[0], 62.8)
  assert.equal(w[7], -4)
  assert.equal(layout.find(5)?.name, 'wheels')
})
