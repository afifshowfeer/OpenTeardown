import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import {
  chaseStep, combineInputs, compassFromSim, eventMessage, followHeight, MESSAGE_LIFE, MESSAGE_REPEAT, newChase,
  newHeightFollow, newHeld, newKeys, newPointer, nextTimeScale, rampKeys, sceneDirection, simFromCompass, steerLimit,
  updateMessages, wrapAngle, type Message,
} from '../src/sim/testDriveLogic.ts'
import {
  attachGeometry, bodyLift, isSystemCamera, jumps, setGroundLoader, SPOTS, testDrive, tick, useTestDrive, whenReady,
} from '../src/sim/testDriveStore.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const near = (a: number, b: number, tol = 1e-9) => Math.abs(a - b) <= tol
const DEG = Math.PI / 180

test('heading: the simulation (from +X towards +Y) and the compass (0 north, clockwise) agree', () => {
  // East, north, west, south in the simulation are 90°, 0°, 270°, 180° on the compass.
  assert.ok(near(compassFromSim(0), Math.PI / 2))
  assert.ok(near(compassFromSim(Math.PI / 2), 0))
  assert.ok(near(compassFromSim(Math.PI), 1.5 * Math.PI))
  assert.ok(near(compassFromSim(-Math.PI / 2), Math.PI))
  assert.ok(near(simFromCompass(0), Math.PI / 2))
  assert.ok(near(simFromCompass(Math.PI / 2), 0))
  // Round trips, and both answers in [0, 2π).
  for (let a = -10; a <= 10; a += 0.37) {
    const c = compassFromSim(a)
    assert.ok(c >= 0 && c < 2 * Math.PI)
    assert.ok(near(Math.cos(simFromCompass(c)), Math.cos(a), 1e-12) && near(Math.sin(simFromCompass(c)), Math.sin(a), 1e-12))
  }
  // A compass heading's forward vector (sin c, cos c) is the simulation's (cos h, sin h).
  for (const c of [0.3, 2, 4.4]) {
    const h = simFromCompass(c)
    assert.ok(near(Math.sin(c), Math.cos(h), 1e-12) && near(Math.cos(c), Math.sin(h), 1e-12))
  }
  assert.ok(near(wrapAngle(3 * Math.PI), -Math.PI) && near(wrapAngle(0.5), 0.5))
})

test('keys: pedals ramp down and up, steering springs back, the clutch is let up through the release rule', () => {
  const keys = newKeys()
  const held = newHeld()
  const up = (v: number, rate: number, dt: number) => Math.max(0, v - rate * dt)
  held.throttle = true
  held.clutch = true
  held.left = true
  for (let i = 0; i < 30; i++) rampKeys(keys, held, 1 / 60, up)
  assert.ok(near(keys.throttle, 0.8, 1e-9), `throttle ${keys.throttle}`)
  assert.equal(keys.clutch, 1)
  assert.ok(keys.steer > 0.9 && keys.steer <= 1)
  held.throttle = held.clutch = held.left = false
  held.right = true
  rampKeys(keys, held, 0.1, up)
  assert.ok(keys.throttle < 0.8 && keys.clutch < 1 && keys.steer < 1)
  held.right = false
  for (let i = 0; i < 60; i++) rampKeys(keys, held, 1 / 60, up)
  assert.equal(keys.steer, 0)
  assert.equal(keys.throttle, 0)
})

test('inputs: the further of keys and pointer; steering is limited with speed', () => {
  const keys = newKeys()
  const pointer = newPointer()
  keys.throttle = 0.4
  pointer.throttle = 0.7
  keys.steer = 1
  const out = { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }
  combineInputs(out, keys, pointer, 0)
  assert.equal(out.throttle, 0.7)
  assert.equal(out.steer, 1)
  pointer.steer = -0.5
  combineInputs(out, keys, pointer, 0)
  assert.equal(out.steer, -0.5)
  assert.equal(steerLimit(0), 1)
  assert.ok(steerLimit(50 / 3.6) > 0.12 && steerLimit(50 / 3.6) < 0.2)
  assert.ok(steerLimit(100 / 3.6) < 0.06)
  assert.equal(steerLimit(-10), steerLimit(10))
})

test('chase camera: follows the heading the short way round, draws back with speed', () => {
  const c = newChase()
  chaseStep(c, 0.1, 0, 1 / 60)
  assert.ok(near(c.heading, 0.1))
  // From 10° to 350°: it turns through north, not the long way.
  c.heading = 10 * DEG
  chaseStep(c, 350 * DEG, 0, 0.05)
  assert.ok(c.heading < 10 * DEG || c.heading > 340 * DEG, `heading ${c.heading / DEG}`)
  for (let i = 0; i < 600; i++) chaseStep(c, 350 * DEG, 50 / 3.6, 1 / 60)
  assert.ok(near(c.heading, 350 * DEG, 1e-6))
  assert.ok(c.distance > 6.5 && c.distance < 7.5, `distance ${c.distance}`)
  const dir = { x: 0, z: 0 }
  sceneDirection(1, 1, dir)
  assert.ok(near(dir.x, 0) && near(dir.z, 1))
  // A camera lagging to the left of the car's heading looks a little to the car's right (−X in the scene).
  sceneDirection(1, 1.2, dir)
  assert.ok(dir.x > 0)
})

test('floating origin height: no lag on a steady climb, bumps smoothed, never far from the car', () => {
  const f = newHeightFollow()
  let z = 10
  followHeight(f, z, 0, 1 / 60)
  for (let i = 0; i < 600; i++) {
    z += 1.5 / 60
    followHeight(f, z, 1.5, 1 / 60)
  }
  assert.ok(Math.abs(f.z - z) < 0.01, `lag ${z - f.z}`)
  const g = newHeightFollow()
  let worst = 0
  for (let i = 0; i < 600; i++) {
    const t = i / 60
    const bump = 0.04 * Math.sin(2 * Math.PI * 1.4 * t)
    followHeight(g, 5 + bump, 0.04 * 2 * Math.PI * 1.4 * Math.cos(2 * Math.PI * 1.4 * t), 1 / 60)
    if (i > 120) worst = Math.max(worst, Math.abs(g.z - 5))
  }
  assert.ok(worst < 0.04, `the followed height swings ${worst} m with a 4 cm bounce`)
  followHeight(g, 9, 0, 1 / 60)
  assert.ok(g.z >= 9 - 0.4 - 1e-9)
})

test('messages: one per event kind, not repeated too soon, gone after their time', () => {
  const shown = new Map<string, number>()
  let id = 0
  const next = () => ++id
  let list: Message[] = []
  const text = eventMessage({ kind: 'bumpStop', index: 0, speedKmh: 38.2, value: 0 })
  assert.match(text!, /Front left bump stop hit at 38 km\/h/)
  list = updateMessages(list, 0, { kind: 'bumpStop', text: text! }, shown, next)
  assert.equal(list.length, 1)
  list = updateMessages(list, 1, { kind: 'bumpStop', text: text! }, shown, next)
  assert.equal(list.length, 1)
  const same = updateMessages(list, 2, null, shown, next)
  assert.equal(same, list)
  list = updateMessages(list, MESSAGE_LIFE + 0.01, null, shown, next)
  assert.equal(list.length, 0)
  list = updateMessages(list, MESSAGE_REPEAT, { kind: 'bumpStop', text: text! }, shown, next)
  assert.equal(list.length, 1)
  for (const kind of ['stall', 'wheelInAir', 'wheelspin', 'abs', 'fade', 'thermostat', 'fans', 'revLimiter', 'lugging', 'underbody', 'sea', 'righted', 'solid', 'reboundStop'] as const) {
    assert.ok(eventMessage({ kind, index: 1, speedKmh: 10, value: 400 }), kind)
  }
  assert.equal(nextTimeScale(1), 0.25)
  assert.equal(nextTimeScale(0.25), 0.1)
  assert.equal(nextTimeScale(0.1), 1)
})

test('store: opens on flat ground, drives north from the yard, jumps and recovers, cameras', async () => {
  setGroundLoader(async () => flatGround(10))
  attachGeometry(geometry)
  const store = useTestDrive.getState()
  store.open()
  store.setAntiStall(true) // the anti-stall's foot (off by default since 2026-12-16)
  const sim = await whenReady()
  assert.ok(sim && testDrive() === sim, 'the page runs the physics in Node')
  assert.equal(useTestDrive.getState().sim.state, 'ready')
  const car = useTestDrive.getState().car
  assert.ok(near(car.x, SPOTS.yard.x, 0.01) && near(car.y, SPOTS.yard.y, 0.01), `car at ${car.x}, ${car.y}`)
  assert.ok(Math.abs(wrapAngle(car.heading)) < 1e-6, `heading ${car.heading}`)

  // Start the engine with the clutch down, first gear, then drive away on the keys (anti-stall on).
  store.hold('clutch', true)
  for (let i = 0; i < 30; i++) tick(1 / 60)
  store.ignition()
  for (let i = 0; i < 150; i++) tick(1 / 60)
  assert.equal(sim.frame.engine, 'running')
  store.selectGear(1)
  assert.equal(sim.frame.gear === 1 || sim.drivetrain.gear === 1, true)
  store.hold('clutch', false)
  store.hold('throttle', true)
  for (let i = 0; i < 360; i++) tick(1 / 60)
  const after = useTestDrive.getState().car
  assert.ok(after.y - SPOTS.yard.y > 3, `moved ${after.y - SPOTS.yard.y} m north`)
  assert.ok(Math.abs(after.x - SPOTS.yard.x) < 1, `drifted ${after.x - SPOTS.yard.x} m sideways`)
  assert.ok(Math.abs(bodyLift()) < 0.4)
  assert.ok(useTestDrive.getState().readout!.speedKmh > 5)

  // Paused: nothing moves.
  store.togglePause()
  const y0 = useTestDrive.getState().car.y
  for (let i = 0; i < 30; i++) tick(1 / 60)
  assert.equal(useTestDrive.getState().car.y, y0)
  store.togglePause()
  store.hold('throttle', false)

  // A jump resets the simulation at the spot, facing its heading.
  const before = jumps()
  store.jumpTo('town')
  assert.equal(jumps(), before + 1)
  tick(1 / 60)
  const town = useTestDrive.getState().car
  assert.ok(Math.hypot(town.x - SPOTS.town.x, town.y - SPOTS.town.y) < 0.05, `at ${town.x}, ${town.y}`)
  assert.ok(Math.abs(wrapAngle(town.heading - SPOTS.town.heading)) < 0.01)
  assert.ok(Math.abs(sim.frame.speed) < 0.1)

  // Back on the road: with no road near (flat ground), set back at rest where it is, same heading.
  sim.setSpeed(10)
  store.recover()
  tick(1 / 60)
  assert.ok(Math.abs(sim.frame.speed) < 0.1)
  assert.ok(Math.hypot(useTestDrive.getState().car.x - town.x, useTestDrive.getState().car.y - town.y) < 0.5)

  // Cameras: V cycles the driving cameras, C the system ones (with the body see-through), V comes back.
  store.cycleDriving()
  assert.equal(useTestDrive.getState().camera.mode, 'bonnet')
  store.cycleSystem()
  assert.ok(isSystemCamera(useTestDrive.getState().camera.mode))
  assert.equal(useTestDrive.getState().xray, true)
  store.cycleDriving()
  assert.equal(useTestDrive.getState().camera.mode, 'bonnet')
  assert.equal(useTestDrive.getState().xray, false)
  // Then the driver's seat (phase 9).
  store.cycleDriving()
  assert.equal(useTestDrive.getState().camera.mode, 'driver')

  store.close()
  assert.equal(tick(1 / 60), null)
})

test('store: one physics frame stays well under the 3 ms budget on flat ground', async () => {
  const store = useTestDrive.getState()
  store.open()
  const sim = (await whenReady())!
  sim.setSpeed(50 / 3.6)
  for (let i = 0; i < 60; i++) tick(1 / 60)
  const t0 = performance.now()
  for (let i = 0; i < 300; i++) tick(1 / 60)
  const ms = (performance.now() - t0) / 300
  store.close()
  assert.ok(ms < 3, `${ms.toFixed(2)} ms a frame`)
})
