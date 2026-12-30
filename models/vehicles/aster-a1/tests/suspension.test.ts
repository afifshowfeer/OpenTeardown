import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  barAngle, CORNERS, cornerPose, damperForce, loads, motionRatio, newCornerPose, scenarioTravel, twistAt,
  type CornerId, type StrutCorner, type SuspRigData,
} from '../src/sim/suspension.ts'
import { AutoDrive, makePath } from '../src/sim/autodrive.ts'
import { BEND, BEND_FORCE, bendForce, CAR, LeaningBody, sidePush, steadyLean } from '../src/sim/cornering.ts'
import { RATES } from '../src/sim/suspension.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { VEHICLE, vehicleGeometry } from '../src/sim/vehicle.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] =
  JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const named = (name: string) => nodes.find((n) => n.name === name)
const rig: SuspRigData = JSON.parse(named('Suspension_Assembly')!.extras!.suspRig as string)

test('the model carries the suspension rig, with every node it moves', () => {
  for (const id of CORNERS) {
    const c = rig.corners[id]
    const names = [...c.carried, c.spring.node]
    if (c.type === 'strut') names.push(c.arm, c.rod.node, c.shaft.node, c.tieRod.node)
    else names.push(c.shock.body, c.shock.rod)
    for (const name of names) assert.ok(named(name), `${id}: ${name}`)
  }
  assert.ok(named(rig.antiRollBar.node) && named(rig.twistBeam.node))
  // Every wheel is now an assembly of parts.
  for (const p of ['FR', 'RL', 'RR']) for (const part of ['Tyre', 'Rim', 'WheelBolts', 'Hub']) assert.ok(named(`${p}_${part}`), `${p}_${part}`)
})

test('each wheel goes up and down by the travel asked for, and back to rest at zero', () => {
  for (const id of CORNERS) {
    const c = rig.corners[id]
    for (const travel of [-rig.travel.rebound, -0.03, 0, 0.03, rig.travel.bump]) {
      const pose = cornerPose(c, travel)
      assert.ok(Math.abs(pose.wheel.y - c.wheel[1] - travel) < 1e-6, `${id} at ${travel}`)
    }
    const rest = cornerPose(c, 0)
    assert.ok(Math.abs(rest.armAngle) < 1e-6 && Math.abs(rest.camber) < 1e-6 && Math.abs(rest.spring - rest.springRest) < 1e-9)
  }
})

test('in bump the springs and dampers shorten, and the front wheel leans in at the top', () => {
  for (const id of CORNERS) {
    const c = rig.corners[id]
    const up = cornerPose(c, 0.05)
    const down = cornerPose(c, -0.05)
    assert.ok(up.spring < up.springRest && down.spring > down.springRest, `${id} spring`)
    assert.ok(up.damper < up.damperRest && down.damper > down.damperRest, `${id} damper`)
    const ratio = motionRatio(c, 0)
    assert.ok(ratio > 0.5 && ratio < 1.4, `${id} motion ratio ${ratio.toFixed(2)}`)
  }
  // A MacPherson strut gains negative camber in bump: the top of the wheel tips in.
  for (const id of ['FL', 'FR'] as CornerId[]) {
    const camber = cornerPose(rig.corners[id], 0.05).camber
    assert.ok(camber < -0.1 && camber > -3, `${id} camber ${camber.toFixed(2)}°`)
  }
  // The left and right corners are mirror images.
  const l = cornerPose(rig.corners.FL, 0.04)
  const r = cornerPose(rig.corners.FR, 0.04)
  assert.ok(Math.abs(l.camber - r.camber) < 1e-6 && Math.abs(l.spring - r.spring) < 1e-9)
})

test('the anti-roll bar twists only when the two front wheels move differently', () => {
  const bar = rig.antiRollBar
  const angle = (id: 'FL' | 'FR', travel: number) => barAngle(bar, rig.corners[id] as StrutCorner, cornerPose(rig.corners[id], travel))
  const together = angle('FL', 0.04) - angle('FR', 0.04)
  assert.ok(Math.abs(together) < 1e-6, 'both up: the bar turns as one')
  const one = angle('FL', 0.04) - angle('FR', 0)
  assert.ok(Math.abs(one) > 0.05, `one up: twisted ${one.toFixed(3)} rad`)
  assert.equal(twistAt(bar, 0, 0.2, 0), 0.1)
  assert.equal(twistAt(bar, bar.straight + 0.1, 0.2, 0), 0.2)

  const poses = Object.fromEntries(CORNERS.map((id) => [id, cornerPose(rig.corners[id], id === 'FL' ? 0.04 : 0)])) as Record<CornerId, ReturnType<typeof cornerPose>>
  const l = loads(rig, poses, { arbL: angle('FL', 0.04), arbR: angle('FR', 0) })
  assert.ok(l.spring.FL > 500, `spring adds ${l.spring.FL.toFixed(0)} N`)
  assert.ok(l.bar.FL > 0 && Math.abs(l.bar.FL + l.bar.FR) < 1e-6, 'the bar pushes the raised wheel down and lifts the other')
})

test('dampers resist rebound harder than bump; the scenarios stay inside the travel', () => {
  assert.ok(-damperForce(-0.3) > damperForce(0.3))
  for (const kind of ['hump', 'pothole', 'rough'] as const) {
    for (let t = 0; t < 8; t += 0.05) {
      for (const travel of Object.values(scenarioTravel(kind, t, 2.55))) {
        assert.ok(travel <= rig.travel.bump && travel >= -rig.travel.rebound, `${kind} at ${t}`)
      }
    }
  }
  const late = scenarioTravel('hump', 0.3 + 0.9 / (10 / 3.6) / 2 + 2.55 / (10 / 3.6), 2.55)
  assert.ok(late.RL > 0.045 && late.FL === 0, 'the rear wheels meet the hump a wheelbase later')
})

test('cornerPose into a reused pose gives the same pose as a fresh one, and returns it', () => {
  const out = newCornerPose()
  for (const id of CORNERS) {
    for (const travel of [-0.08, -0.02, 0, 0.03, 0.07]) {
      const fresh = cornerPose(rig.corners[id], travel)
      const into = cornerPose(rig.corners[id], travel, out)
      assert.equal(into, out)
      for (const k of ['travel', 'armAngle', 'spring', 'springRest', 'damper', 'damperRest', 'camber', 'scrub'] as const) {
        assert.ok(Math.abs(fresh[k] - into[k]) < 1e-12, `${id} ${travel} ${k}`)
      }
      assert.ok(fresh.wheel.distanceTo(into.wheel) < 1e-12 && fresh.carried.to.distanceTo(into.carried.to) < 1e-12)
      assert.ok(Math.abs(Math.abs(fresh.carried.rotation.dot(into.carried.rotation)) - 1) < 1e-12)
      assert.ok(Math.abs(Math.abs(fresh.armRotation.dot(into.armRotation)) - 1) < 1e-12)
    }
  }
})

/** The tyre loads the view shows for a leaning body, from its own load sums. */
function shown(body: LeaningBody) {
  const poses = Object.fromEntries(CORNERS.map((id) => [id, cornerPose(rig.corners[id], body.travel[id])])) as Record<CornerId, ReturnType<typeof cornerPose>>
  const end = (id: 'FL' | 'FR') => barAngle(rig.antiRollBar, rig.corners[id] as StrutCorner, poses[id])
  const l = loads(rig, poses, { arbL: end(body.bar ? 'FL' : 'FR'), arbR: end('FR') })
  return { ...l, load: Object.fromEntries(CORNERS.map((id) => [id, (id[0] === 'F' ? RATES.load.front : RATES.load.rear) + l.spring[id] + l.bar[id]])) as Record<CornerId, number> }
}
const settledIn = (force: number, bar = true) => {
  const body = new LeaningBody(rig, bar)
  body.update(4, force)
  return body
}

test('in the corner the body leans until springs, bar and beam hold it: the loads shown balance the bend\'s push', () => {
  assert.ok(Math.abs(BEND_FORCE - BEND.speed ** 2 / BEND.radius) < 1e-9 && BEND_FORCE / 9.81 > 0.75 && BEND_FORCE / 9.81 < 0.85)
  for (const bar of [true, false]) {
    const body = settledIn(BEND_FORCE, bar)
    const { load } = shown(body)
    const total = load.FL + load.FR + load.RL + load.RR
    assert.ok(Math.abs(total / (CAR.mass * 9.81) - 1) < 0.005, `the four carry the car: ${total.toFixed(0)} N`)
    const holding = (load.FL - load.FR) * rig.corners.FL.wheel[0] + (load.RL - load.RR) * rig.corners.RL.wheel[0]
    assert.ok(Math.abs(holding / (CAR.mass * BEND_FORCE * CAR.height) - 1) < 0.01, `${holding.toFixed(0)} N·m hold the lean`)
    // One stiff body: it leans as much at the front as at the rear, and no wheel reaches a stop.
    const { FL, FR, RL, RR } = body.travel
    assert.ok(Math.abs(FL - FR - (RL - RR)) < 1e-4 && FL > 0 && FR < 0)
    for (const id of CORNERS) assert.ok(body.travel[id] < rig.travel.bump - 0.005 && body.travel[id] > -rig.travel.rebound + 0.005, `${id}: ${(body.travel[id] * 1000).toFixed(0)} mm`)
  }
})

test('without the anti-roll bar, or on softer springs, it leans more; as much load moves across, less of it at the front', () => {
  const [hooked, unhooked] = [true, false].map((bar) => settledIn(BEND_FORCE, bar))
  assert.ok(unhooked.lean > 1.15 * hooked.lean && unhooked.lean < 1.5 * hooked.lean,
    `${(hooked.lean * 57.3).toFixed(2)}° with it, ${(unhooked.lean * 57.3).toFixed(2)}° without`)
  assert.equal(steadyLean(rig, true), hooked.lean)
  assert.equal(steadyLean(rig, false), unhooked.lean)
  const [a, b] = [shown(hooked), shown(unhooked)]
  assert.ok(b.bar.FL === 0 && b.frontTwist === 0 && a.bar.FL > 300)
  const across = (l: Record<CornerId, number>) => (l.FL + l.RL - l.FR - l.RR) / 2
  assert.ok(Math.abs(across(a.load) - across(b.load)) < 0.01 * across(a.load))
  assert.ok(a.load.FL - a.load.FR > b.load.FL - b.load.FR + 200)
  // The same model with springs a third softer (a copy, as the tables are kept by model).
  const { spring } = RATES
  const kept = { ...spring }
  try {
    spring.front *= 2 / 3
    spring.rear *= 2 / 3
    const soft = new LeaningBody(JSON.parse(JSON.stringify(rig)))
    soft.update(4, BEND_FORCE)
    assert.ok(soft.lean > 1.15 * hooked.lean)
  } finally {
    Object.assign(spring, kept)
  }
})

test('the four tyres share the push round the bend by what they carry, and turn the car neither in nor out', () => {
  const { load } = shown(settledIn(BEND_FORCE, true))
  const push = sidePush(load, BEND_FORCE)
  const sum = (f: (id: CornerId) => number) => CORNERS.reduce((all, id) => all + f(id), 0)
  assert.ok(Math.abs(sum((id) => push[id]) / (CAR.mass * BEND_FORCE) - 1) < 1e-9, 'together they hold the car to the bend')
  assert.ok(push.FL > push.FR && push.RL > push.RR && push.FL + push.FR > push.RL + push.RR, 'the outer ones more, and the front, where the engine is')
  // About the car's middle (where the loads at rest put it) the front's push and the rear's cancel.
  const { front, rear } = RATES.load
  const [f, r] = [rig.corners.FL.wheel[2], rig.corners.RL.wheel[2]]
  const middle = (front * f + rear * r) / (front + rear)
  const turning = sum((id) => push[id] * (rig.corners[id].wheel[2] - middle))
  assert.ok(Math.abs(turning) < 0.01 * CAR.mass * BEND_FORCE * (f - r), `${turning.toFixed(0)} N·m would turn it`)
  assert.deepEqual(sidePush(load, 0), { FL: 0, FR: 0, RL: 0, RR: 0 })
})

test('through the scene the body leans in and out with the bend, unhooked half way it leans further, and at the end it stands level', () => {
  const body = new LeaningBody(rig)
  const at: number[] = []
  for (let i = 1; i <= 360; i++) {
    if (i === 150) body.bar = false
    body.update(1 / 60, bendForce(i / 60))
    at.push(body.lean)
  }
  assert.ok(Math.abs(at[140] - steadyLean(rig, true)) < 0.0005, 'settled with the bar')
  assert.ok(Math.abs(at[230] - steadyLean(rig, false)) < 0.0005, 'settled without it')
  assert.ok(Math.max(...at) < 1.05 * steadyLean(rig, false), 'the dampers keep it from swinging past')
  assert.ok(Math.abs(at[359]) < 1e-4 && CORNERS.every((id) => Math.abs(body.travel[id]) < 1e-4))
})

test('it is the test drive\'s car, and leans as far as that one does in the same bend', () => {
  assert.deepEqual([CAR.mass, CAR.height, CAR.roll, CAR.pitch, CAR.unsprung],
    [VEHICLE.mass, VEHICLE.cgHeight, VEHICLE.inertia.roll, VEHICLE.inertia.pitch, 2 * (VEHICLE.unsprung.front + VEHICLE.unsprung.rear)])
  const geometry = vehicleGeometry((name) => named(name)?.extras)
  const td = new TestDrive(geometry, flatGround(), { x: 0, y: 0, heading: Math.PI / 2 })
  new AutoDrive(td, makePath([0, 0], [0, 2000]), { speedKmh: 45, gear: 2 }).rollingStart(10, 45, 2)
  const v = td.vehicle
  let force = 0, lean = 0
  const steps = 1000
  for (let k = -2500; k < steps; k++) {
    td.inputs.steer = -0.3
    td.inputs.throttle = Math.max(0, Math.min(1, 0.3 + 0.5 * (45 / 3.6 - v.forwardSpeed)))
    const before = [v.vel[0], v.vel[1]]
    td.advance(0.002)
    if (k < 0) continue
    force -= ((v.vel[0] - before[0]) * v.R[0] + (v.vel[1] - before[1]) * v.R[3]) / 0.002 / steps
    lean += (v.travel[0] - v.travel[1] + v.travel[2] - v.travel[3]) / 2 / (2 * rig.corners.FL.wheel[0]) / steps
  }
  assert.ok(force > 6 && force < 10, `${(force / 9.81).toFixed(2)} g`)
  const here = settledIn(force).lean
  assert.ok(Math.abs(here / lean - 1) < 0.12, `${(here * 57.3).toFixed(2)}° here, ${(lean * 57.3).toFixed(2)}° in the drive at ${(force / 9.81).toFixed(2)} g`)
})
