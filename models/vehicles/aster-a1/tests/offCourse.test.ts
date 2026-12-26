import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { ASPHALT, type Ground } from '@openteardown/drive/world/ground.ts'
import { DEFAULT_SPEC } from '../src/sim/drivetrain.ts'
import { fullLoadTorque } from '../src/sim/drivetrain.ts'
import { MOMENT_REPLAY_SPEED } from '../src/sim/testDriveLogic.ts'
import {
  attachGeometry, HANDBRAKE_TAP, OFF_ROAD_SECONDS, sessionLog, setGroundLoader, STUCK_SECONDS, tick, useTestDrive, whenReady,
} from '../src/sim/testDriveStore.ts'

// Off the course, the reset, the handbrake switch and where moments go (2026-12-16), on a made-up island:
// flat grass with one straight asphalt road east-west along y = −60 (the yard's latitude), a concrete apron north of
// it (made ground, out of the road lookup's reach), a steep bank (80 %) north-east, a metre of shallow water at the
// shore (no grip at all) and sea north of y = 400.

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

const ROAD = { name: 'test_road', n: 3, x: new Float64Array([-1000, 0, 1000]), y: new Float64Array([-60, -60, -60]),
  s: new Float64Array([0, 1000, 2000]), h: new Float64Array([3.5, 3.5, 3.5]) }
const SEA = 400
const GRASS = { id: 8, name: 'grass', peak: 0.5, slide: 0.4, rolling: 0.05 }
const CONCRETE = { id: 3, name: 'concrete', peak: 0.95, slide: 0.7, rolling: 0.011 }
const WATER = { id: 13, name: 'water', peak: 0, slide: 0, rolling: 1 }
const onApron = (x: number, y: number) => x > -100 && x < -50 && y > -40 && y < -20
const island = {
  height: (x: number, y: number) => (y > SEA ? -2 : x > 300 && y > 0 ? 10 + (x - 300) * 0.8 : 10),
  surface: (x: number, y: number) => (Math.abs(y + 60) < 4 ? ASPHALT : onApron(x, y) ? CONCRETE : y > SEA - 1 ? WATER : GRASS),
  inSea: (_x: number, y: number) => y > SEA,
  solidsNear: () => [],
  roads: [ROAD],
  road: (name: string) => (name === ROAD.name ? ROAD : undefined),
  // As terrain.ts: an answer only within 15 m of the road's edge.
  nearestRoad: (x: number, y: number) => (Math.abs(y + 60) < 3.5 + 15 ? { road: ROAD.name, s: x + 1000, offset: y + 60 } : null),
} as Ground

const store = () => useTestDrive.getState()
const run = (s: number) => { for (let i = 0; i < Math.round(s * 60); i++) tick(1 / 60) }

async function openIsland() {
  setGroundLoader(async () => island)
  attachGeometry(geometry)
  store().open()
  const sim = (await whenReady())!
  store().jumpTo('yard')
  run(0.5)
  return sim
}

test('gearbox: each gear tops out where a small hatchback\'s does (final drive 4.06)', () => {
  // Road speed at the rev limit in each gear, from the model's ratios and its 0.31 m tyres.
  const at = (gear: number, rpm: number) =>
    (rpm / 60) * 2 * Math.PI * DEFAULT_SPEC.wheelRadius / (DEFAULT_SPEC.gearRatios[gear - 1] * DEFAULT_SPEC.finalDrive) * 3.6
  const tops = [1, 2, 3].map((g) => at(g, 6400))
  assert.ok(tops[0] > 50 && tops[0] < 56, `first runs out at ${tops[0].toFixed(0)} km/h`)
  assert.ok(tops[1] > 90 && tops[1] < 97, `second at ${tops[1].toFixed(0)} km/h`)
  assert.ok(tops[2] > 135 && tops[2] < 150, `third at ${tops[2].toFixed(0)} km/h`)
  // Town speeds want second or third at ordinary revs: 50 km/h in first would be near 5900 rpm.
  assert.ok(50 / at(1, 1) > 5800)
  // First still climbs 22 % easily, and the 22 % is still beyond third (TEST_DRIVE 3.2's lesson).
  const pull = (gear: number) => (fullLoadTorque(4400) * DEFAULT_SPEC.gearRatios[gear - 1] * DEFAULT_SPEC.finalDrive) / DEFAULT_SPEC.wheelRadius
  const climb22 = 1150 * 9.81 * Math.sin(Math.atan(0.22))
  assert.ok(pull(1) > 1.8 * climb22 && pull(3) < climb22)
})

test('handbrake switch: a tap puts it on or off, a long press works only while held', async () => {
  const sim = await openIsland()
  store().setPointer('handbrake', 1)
  run(0.1)
  store().setPointer('handbrake', 0)
  run(0.1)
  assert.equal(store().handbrakeOn, false, 'a tap lets the parking hold go')
  store().setPointer('handbrake', 1)
  run(HANDBRAKE_TAP / 2)
  store().setPointer('handbrake', 0)
  run(0.1)
  assert.equal(store().handbrakeOn, true, 'a second tap puts it on')
  sim.setSpeed(5)
  run(2)
  assert.ok(Math.abs(sim.frame.speedKmh) < 1, `stays on and stops the car: ${sim.frame.speedKmh} km/h`)
  assert.equal(store().readout?.pedals.handbrake, 1)
  // The keyboard's key is the same switch.
  store().hold('handbrake', true)
  run(0.1)
  store().hold('handbrake', false)
  run(0.1)
  assert.equal(store().handbrakeOn, false, 'a tap of the key lets it off')
  // Held: on only while held.
  sim.setSpeed(8)
  store().hold('handbrake', true)
  run(1)
  assert.equal(store().readout?.pedals.handbrake, 1, 'on while held')
  store().hold('handbrake', false)
  run(0.5)
  assert.equal(store().handbrakeOn, false, 'off again after a long press')
  assert.ok((store().readout?.pedals.handbrake ?? 1) < 0.1)
})

test('off the course: far from the road the HUD offers Reset, which brings the car back from anywhere', async () => {
  const sim = await openIsland()
  assert.equal(store().offCourse, null)
  // 120 m north of the road, in a field: past the road lookup's reach.
  sim.reset(30, 60, Math.PI / 2)
  run(OFF_ROAD_SECONDS + 0.5)
  assert.equal(store().offCourse, 'off')
  store().recover()
  run(0.2)
  const car = sim.frame.position
  assert.ok(Math.abs(car[1] + 60) < 0.5 && Math.abs(car[0] - 30) < 1, `back on the road at ${car[0].toFixed(1)}, ${car[1].toFixed(1)}`)
  assert.equal(store().offCourse, null)
  assert.ok(Math.abs(sim.frame.speed) < 0.1, 'stopped')
})

test('stuck: driven without moving for a while (here against the handbrake) offers Reset and says why', async () => {
  const sim = await openIsland()
  store().setAntiStall(true)
  store().setPointer('clutch', 1)
  store().ignition()
  run(2)
  store().selectGear(1)
  run(0.2)
  // The handbrake switched on, then the driver tries to pull away.
  store().setPointer('handbrake', 1)
  run(0.1)
  store().setPointer('handbrake', 0)
  run(0.1)
  store().setPointer('handbrake', 1)
  run(0.1)
  store().setPointer('handbrake', 0)
  run(0.1)
  assert.equal(store().handbrakeOn, true)
  store().setPointer('throttle', 0.6)
  store().letGoClutch()
  let hinted = false
  for (let t = 0; t < STUCK_SECONDS + 2; t += 0.1) {
    run(0.1)
    hinted ||= store().messages.some((m) => /Handbrake on/.test(m.text))
  }
  assert.equal(sim.frame.engine, 'running', 'the anti-stall kept it running')
  assert.ok(Math.abs(sim.frame.speedKmh) < 1.5, `held by the handbrake: ${sim.frame.speedKmh} km/h`)
  assert.equal(store().offCourse, 'stuck')
  assert.ok(hinted, 'the HUD said the handbrake is on')
  store().setPointer('throttle', 0)
  store().recover()
  run(0.1)
  assert.equal(store().offCourse, null)
})

test('into the sea: the car comes back on the road, not on the beach', async () => {
  const sim = await openIsland()
  sim.reset(0, SEA - 6, Math.PI / 2)
  run(0.5)
  sim.setSpeed(12)
  run(3)
  const p = sim.frame.position
  assert.ok(Math.abs(p[1] + 60) < 1, `on the road at y ${p[1].toFixed(1)}`)
})

test('moments are kept for the Readouts panel, not shown over the road', async () => {
  const sim = await openIsland()
  // A bump stop: drop the car from a height.
  sim.reset(0, -60, 0)
  run(0.3)
  ;(sim.vehicle as unknown as { pos: Float64Array }).pos[2] += 0.6
  run(2)
  const log = sessionLog()
  assert.ok(log.moments.length > 0, 'a moment was kept')
  assert.ok(!store().messages.some((m) => m.replay), 'no moment pop-up while driving')
  assert.ok(store().momentCount > 0, 'the panel hears of it')
})

test('Reset on a road stays where it is, across the road too (kept inside its edges), facing along it', async () => {
  const sim = await openIsland()
  sim.reset(100, -62, 0.4)
  run(0.3)
  store().recover()
  run(0.1)
  let p = sim.frame.position
  assert.ok(Math.abs(p[0] - 100) < 0.5 && Math.abs(p[1] + 62) < 0.3, `in place at ${p[0].toFixed(2)}, ${p[1].toFixed(2)}`)
  assert.ok(Math.abs(Math.sin(sim.frame.heading)) < 0.05, 'facing along the road')
  // On the road's edge: brought in so the car is 1 m inside it.
  sim.reset(140, -63.8, 0)
  store().recover()
  run(0.1)
  p = sim.frame.position
  assert.ok(Math.abs(p[0] - 140) < 0.5 && Math.abs(p[1] + 62.5) < 0.3, `kept inside the edge: ${p[1].toFixed(2)}`)
})

test('Reset on made ground (the yard, the ramp) stays there; on grass, steep ground or water it goes to the road', async () => {
  const sim = await openIsland()
  sim.reset(-75, -30, 1)
  run(OFF_ROAD_SECONDS + 0.5)
  assert.equal(store().offCourse, null, 'the concrete apron is the course')
  store().recover()
  run(0.1)
  let p = sim.frame.position
  assert.ok(Math.abs(p[0] + 75) < 0.5 && Math.abs(p[1] + 30) < 0.5, `stayed on the apron: ${p[0].toFixed(1)}, ${p[1].toFixed(1)}`)
  // The 80 % bank, 160 m from the road: never set down there, nor dropped from a height.
  sim.reset(400, 100, 0)
  store().recover()
  run(0.1)
  p = sim.frame.position
  assert.ok(Math.abs(p[1] + 60) < 0.5, `to the road: y ${p[1].toFixed(1)}`)
})

test('the shore\'s shallow water (no grip) no longer turns the car to NaN, and bad numbers put it back', async () => {
  const sim = await openIsland()
  sim.reset(0, SEA - 0.5, Math.PI / 2)
  run(1)
  for (const v of sim.frame.position) assert.ok(Number.isFinite(v), 'finite in the shallows')
  // Whatever else might do it: the store's guard puts the car back where its numbers were last sound, then on course.
  // (Since phase 8B the car hangs on its floor at the cliff's edge and may be being set upright: that would overwrite the
  // bad number, so it is put in once the car stands.)
  for (let i = 0; i < 60 && sim.vehicle.isRighting; i++) run(0.05)
  ;(sim.vehicle as unknown as { pos: Float64Array }).pos[2] = Number.NaN
  run(0.5)
  for (const v of sim.frame.position) assert.ok(Number.isFinite(v), 'finite again')
  assert.ok(Math.abs(sim.frame.position[1] + 60) < 1, `on the road: y ${sim.frame.position[1].toFixed(1)}`)
  assert.ok(Number.isFinite(sim.frame.rpm), 'the engine too')
})

test('the Replay button plays the newest moment slowly from its camera, then the last 12 s', async () => {
  const sim = await openIsland()
  sim.reset(0, -60, 0)
  run(0.3)
  ;(sim.vehicle as unknown as { pos: Float64Array }).pos[2] += 0.6
  run(2)
  const fresh = store().lastMoment
  assert.ok(fresh, 'a moment to replay')
  store().replayRecent()
  assert.ok(store().replay, 'replaying')
  assert.equal(store().timeScale, MOMENT_REPLAY_SPEED)
  assert.equal(store().camera.mode, fresh!.replay.camera)
  assert.equal(store().lastMoment, null, 'seen')
  store().replayRecent()
  assert.equal(store().replay, null, 'again: drive on')
  store().replayRecent()
  assert.equal(store().timeScale, 1, 'no new moment: the last 12 s at full speed')
  store().replayRecent()
})
