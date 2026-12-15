import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  barAngle, CORNERS, cornerPose, damperForce, loads, motionRatio, newCornerPose, scenarioTravel, twistAt,
  type CornerId, type StrutCorner, type SuspRigData,
} from '../src/sim/suspension.ts'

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
  for (const kind of ['hump', 'pothole', 'corner', 'rough'] as const) {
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
