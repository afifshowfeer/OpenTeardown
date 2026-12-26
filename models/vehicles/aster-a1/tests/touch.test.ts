import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { combineInputs, newKeys, newPointer, steerLimit, TILT, tiltAngle, tiltSteer, WHEEL_LOCK } from '../src/sim/testDriveLogic.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { attachGeometry, setGroundLoader, setTilt, tick, useTestDrive, whenReady } from '../src/sim/testDriveStore.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'

// The touch layout (TEST_DRIVE 7): the 900° wheel, tilt steering, the touch clutch, the camera lists.

const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol
const DEG = Math.PI / 180

test('tilt: the angle of "up" in the screen, whichever way the phone is turned; dead zone, full lock at 40°', () => {
  const g = 9.81
  // Upright portrait: up is the device's +y. Landscape (screen angle 90): up is the device's +x.
  assert.ok(near(tiltAngle(0, g, 0), 0, 1e-12))
  assert.ok(near(tiltAngle(g, 0, 90), 0, 1e-12))
  assert.ok(near(tiltAngle(-g, 0, 270), 0, 1e-12))
  // Landscape, turned 20° anticlockwise (to the left): "up" turns 20° clockwise in the device's own frame
  // (+x towards −y), and the angle is +20°. Leaning it back changes nothing.
  const a = 20 * DEG
  const left = tiltAngle(g * Math.cos(a), -g * Math.sin(a), 90)
  assert.ok(near(left, a, 1e-9), `${left / DEG}°`)
  assert.ok(near(tiltAngle(0.4 * g * Math.cos(a), -0.4 * g * Math.sin(a), 90), a, 1e-9), 'leaned back, same angle')
  // An iPhone's reading is the other way round: a half turn, which centring takes out.
  const iphone = tiltAngle(-g * Math.cos(a), g * Math.sin(a), 90)
  assert.ok(near(tiltSteer(iphone, tiltAngle(-g, 0, 90)), tiltSteer(left, 0), 1e-9))
  assert.equal(tiltSteer(1 * DEG, 0), 0, 'inside the dead zone')
  assert.equal(tiltSteer(50 * DEG, 0), 1)
  assert.ok(near(tiltSteer(-21 * DEG, 0), -(21 * DEG - TILT.deadzone) / (TILT.full - TILT.deadzone)))
})

test('steering: the 900° wheel goes one to one at any speed; tilt and the slider are limited with speed', () => {
  const out = { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }
  const pointer = newPointer()
  // A quarter turn of the wheel at 100 km/h: 90° of 450°, as a real wheel would be.
  pointer.steer = 90 / (WHEEL_LOCK / 2)
  pointer.direct = true
  combineInputs(out, newKeys(), pointer, 100 / 3.6)
  assert.ok(near(out.steer, 0.2))
  pointer.direct = false
  combineInputs(out, newKeys(), pointer, 100 / 3.6)
  assert.ok(near(out.steer, 0.2 * steerLimit(100 / 3.6)))
  // Tilt sits under the pointer and over the pad and keys.
  pointer.steer = null
  combineInputs(out, newKeys(), pointer, 0, undefined, -0.5)
  assert.equal(out.steer, -0.5)
})

test('store: the touch clutch eases up from where it was let go; the wheel and tilt steer; the corner camera list', async () => {
  const buffer = readFileSync(new URL('../model.glb', import.meta.url))
  const nodes: { name: string; extras?: Record<string, unknown> }[] =
    JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
  setGroundLoader(async () => flatGround(10))
  attachGeometry(vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras))
  const store = () => useTestDrive.getState()
  store().open()
  store().setAntiStall(true) // the anti-stall's foot (off by default since 2026-12-16)
  const sim = (await whenReady())!
  const run = (s: number) => { for (let i = 0; i < s * 60; i++) tick(1 / 60) }
  store().ignition()
  run(2.5)
  store().setPointer('clutch', 1)
  run(0.3)
  store().selectGear(1)
  store().letGoClutch()
  run(0.1)
  assert.ok(sim.inputs.clutch > 0.7, `the clutch comes up gradually, not at once: ${sim.inputs.clutch}`)
  run(3)
  assert.equal(sim.frame.engine, 'running', 'the anti-stall took it from there')
  assert.ok(sim.frame.speedKmh > 2)

  store().setWheel(-0.5)
  run(0.5)
  assert.ok(near(sim.inputs.steer, -0.5), 'the wheel, one to one')
  store().setWheel(null)
  setTilt(0.3)
  run(0.1)
  assert.ok(sim.inputs.steer > 0 && sim.inputs.steer <= 0.3)
  setTilt(null)

  store().setPip('engine')
  assert.deepEqual(store().pip, { on: true, inset: { mode: 'engine', yaw: 0, pitch: 0, distance: 1 } })
  store().setPip('trackside')
  assert.equal(store().pip.inset.mode, 'trackside')
  store().setPip(null)
  assert.equal(store().pip.on, false)
})
