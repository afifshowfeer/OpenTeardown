/**
 * Weight transfer (task 10 phase 4 step 5): braking, pulling away and cornering move load between the axles and the sides
 * as the car's mass and centre say. In a steady state nothing turns the car, so the tyres' forces must turn nothing about
 * the whole car's centre of mass (body and wheels, mass.ts): the load moved to the front is M·a·h over the wheelbase, to the
 * outside 2·M·a·h over the track, h that centre's height (and the body's lean moving it, as it does). Checked as that
 * balance (what is left over, against M·a·h) and as the load moved, for the car as it starts and fully loaded.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { AutoDrive, makePath } from '../src/sim/autodrive.ts'
import { type Load } from '../src/sim/mass.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))
const nodes: { name: string; extras?: Record<string, unknown> }[] = gltf.nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const fl = geometry.susp.corners.FL.wheel, rl = geometry.susp.corners.RL.wheel
const L = fl[2] - rl[2], TRACK = 2 * fl[0]
/** Each road wheel's moment of inertia with its brake, kg·m² (testDrive.ts). */
const J_WHEEL = 1.0

/** The car rolling north along a long straight at `kmh` in `gear`, engine running, with `load` aboard. */
function rolling(load: Load, kmh: number, gear: 1 | 2 | 3 | 4 | 5) {
  const td = new TestDrive(geometry, flatGround(), { x: 0, y: 0, heading: Math.PI / 2 })
  td.setLoad(load)
  const auto = new AutoDrive(td, makePath([0, 0], [0, 2000]), { speedKmh: kmh, gear })
  auto.rollingStart(10, kmh, gear)
  return td
}

/** The whole car's centre of mass, world: the body's centre and the four corners at their wheel centres. */
function centre(td: TestDrive) {
  const v = td.vehicle, R = v.R, cg = v.cg
  const c = [v.pos[0] * v.sprung, v.pos[1] * v.sprung, v.pos[2] * v.sprung]
  const w = new Float64Array(3)
  for (let i = 0; i < 4; i++) {
    v.wheelRest(i, w)
    const dx = w[0] - cg[0], dy = w[1] + v.travel[i] - cg[1], dz = w[2] - cg[2]
    for (let k = 0; k < 3; k++) c[k] += v.unsprung[i] * (v.pos[k] + R[3 * k] * dx + R[3 * k + 1] * dy + R[3 * k + 2] * dz)
  }
  return c.map((x) => x / v.mass)
}

/**
 * Over `steps` of 2 ms: the tyres' turning about the whole car's centre (about its left axis, + nose down, and its forward
 * axis, + left side down), the moment M·a·h of its acceleration (along and to the left), and the loads moved: front less
 * rear, right less left, each over the step means.
 */
function measure(td: TestDrive, steps: number, each?: () => void) {
  const v = td.vehicle
  let pitch = 0, roll = 0, mahAlong = 0, mahLeft = 0, along = 0, left = 0, front = 0, right = 0, spin = 0
  for (let k = 0; k < steps; k++) {
    each?.()
    const before = [v.vel[0], v.vel[1], v.vel[2]]
    const wheels = v.wheelSpeed[0] + v.wheelSpeed[1] + v.wheelSpeed[2] + v.wheelSpeed[3]
    td.advance(0.002)
    spin += (J_WHEEL * (v.wheelSpeed[0] + v.wheelSpeed[1] + v.wheelSpeed[2] + v.wheelSpeed[3] - wheels)) / 0.002
    const R = v.R
    const fwd = [R[2], R[5], R[8]], lft = [R[0], R[3], R[6]]
    const a = [0, 1, 2].map((j) => (v.vel[j] - before[j]) / 0.002)
    const aAlong = a[0] * fwd[0] + a[1] * fwd[1] + a[2] * fwd[2], aLeft = a[0] * lft[0] + a[1] * lft[1] + a[2] * lft[2]
    // Where the centre was when the tyres' contacts were found, at the start of the last 1 ms body step (the car has since
    // moved on by its speed: 2.5 cm at 90 km/h, which is 280 N·m on 11 kN of load).
    const c = centre(td).map((x, j) => x - v.vel[j] * 0.001)
    let tq = [0, 0, 0], low = 0
    for (let i = 0; i < 4; i++) {
      const o = 3 * i, n = v.load[i]
      const F = [0, 1, 2].map((j) => n * v.normal[o + j] + v.fx[i] * v.along[o + j] + v.fy[i] * v.across[o + j])
      const r = [0, 1, 2].map((j) => v.contactPoint[o + j] - c[j])
      tq = [tq[0] + r[1] * F[2] - r[2] * F[1], tq[1] + r[2] * F[0] - r[0] * F[2], tq[2] + r[0] * F[1] - r[1] * F[0]]
      low += v.contactPoint[o + 2] / 4
    }
    const h = c[2] - low
    // About the left axis, + when the nose goes down; about the forward axis, + when the left side goes down.
    pitch += tq[0] * lft[0] + tq[1] * lft[1] + tq[2] * lft[2]
    roll -= tq[0] * fwd[0] + tq[1] * fwd[1] + tq[2] * fwd[2]
    mahAlong += v.mass * aAlong * h
    mahLeft += v.mass * aLeft * h
    along += aAlong; left += aLeft
    const l = v.load
    front += l[0] + l[1] - l[2] - l[3]
    right += l[1] + l[3] - l[0] - l[2]
  }
  return { spin: spin / steps, pitch: pitch / steps, roll: roll / steps, mahAlong: mahAlong / steps, mahLeft: mahLeft / steps, along: along / steps, left: left / steps, front: front / steps, right: right / steps }
}

/** Standing still: front less rear and right less left. */
function standing(load: Load) {
  const td = new TestDrive(geometry, flatGround(), { heading: Math.PI / 2 })
  td.setLoad(load)
  td.advance(3)
  return measure(td, 250)
}

for (const load of ['driver', 'full'] as const) {
  const still = standing(load)

  test(`braking (${load}): the front gains M·a·h/L, the tyres balanced about the whole car's centre`, (t) => {
    const td = rolling(load, 90, 4)
    td.inputs.throttle = 0
    td.inputs.clutch = 1
    td.inputs.brake = 1
    td.advance(0.8)
    const m = measure(td, 250)
    const moved = (m.front - still.front) / 2
    const want = -m.mahAlong / L
    t.diagnostic(`decel ${(-m.along).toFixed(2)} m/s²: ${moved.toFixed(0)} N to the front, M·a·h/L ${want.toFixed(0)} N; left over ${(m.pitch).toFixed(0)} N·m (wheels' spin change ${m.spin.toFixed(0)}) of ${(-m.mahAlong).toFixed(0)}`)
    assert.ok(-m.along > 3, 'braking hard')
    assert.ok(Math.abs(m.pitch) < 0.03 * Math.abs(m.mahAlong), `the tyres turn the car ${m.pitch.toFixed(0)} N·m about its centre (M·a·h ${m.mahAlong.toFixed(0)})`)
    assert.ok(Math.abs(moved / want - 1) < 0.03, `${moved.toFixed(0)} N to the front, M·a·h/L ${want.toFixed(0)} N`)
  })

  test(`pulling away in first (${load}): the front loses M·a·h/L`, (t) => {
    const td = rolling(load, 12, 1)
    td.inputs.throttle = 1
    td.advance(0.8)
    const m = measure(td, 200)
    const moved = (still.front - m.front) / 2
    const want = m.mahAlong / L
    t.diagnostic(`accel ${m.along.toFixed(2)} m/s²: ${moved.toFixed(0)} N off the front, M·a·h/L ${want.toFixed(0)} N; left over ${m.pitch.toFixed(0)} N·m (wheels' spin change ${m.spin.toFixed(0)}) of ${m.mahAlong.toFixed(0)}`)
    assert.ok(m.along > 1.5, 'pulling hard')
    // Within 4 %: in first the speed builds fast and the pitch is still settling (fully loaded, 3.4 %).
    assert.ok(Math.abs(m.pitch) < 0.04 * Math.abs(m.mahAlong), `the tyres turn the car ${m.pitch.toFixed(0)} N·m about its centre`)
    assert.ok(Math.abs(moved / want - 1) < 0.05, `${moved.toFixed(0)} N off the front, M·a·h/L ${want.toFixed(0)} N`)
  })

  test(`a steady circle (${load}): the outside gains 2·M·a·h/track`, (t) => {
    const td = rolling(load, 43, 2)
    const hold = () => {
      td.inputs.steer = 0.25
      td.inputs.throttle = Math.max(0, Math.min(1, 0.3 + 0.5 * (12 - td.vehicle.forwardSpeed)))
    }
    for (let k = 0; k < 1500; k++) { hold(); td.advance(0.002) }
    const m = measure(td, 1000, hold)
    // Right less left, both axles: 2·M·a·h/track more than standing (each side gains or loses half of it).
    const moved = m.right - still.right
    const want = (2 * m.mahLeft) / TRACK
    t.diagnostic(`lateral ${m.left.toFixed(2)} m/s²: right less left ${moved.toFixed(0)} N more, 2·M·a·h/track ${want.toFixed(0)} N; left over ${m.roll.toFixed(0)} N·m of ${m.mahLeft.toFixed(0)}`)
    assert.ok(m.left > 3, `a real corner: ${m.left.toFixed(2)} m/s²`)
    assert.ok(Math.abs(m.roll) < 0.03 * Math.abs(m.mahLeft), `the tyres turn the car ${m.roll.toFixed(0)} N·m about its centre`)
    // Against the wheel centres' track: the body leaning out moves the centre out, the tyres' contacts move out under their
    // side forces (3-4 % less moved, as found); within 6 % either way. (Before task 10 phase 4, 14 % more: see vehicle.ts.)
    assert.ok(Math.abs(moved / want - 1) < 0.06, `${moved.toFixed(0)} N to the outside, 2·M·a·h/track ${want.toFixed(0)} N`)
  })
}
