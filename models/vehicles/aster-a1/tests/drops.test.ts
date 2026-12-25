/**
 * The drops of PERF_PHYSICS_REVAMP section 3 (task 10 phase 4 step 3): the car let go from 0.5, 1, 2 and 4 m over flat
 * ground (its lowest point that high), level, nose down 20° and on its side (lying on it, *provisional*), comes to rest with
 * - bounces under 15 % of the drop (how far its centre rises again after first reaching its lowest),
 * - settled within 1.5 s of first touching (its centre slower than 5 cm/s and turning slower than 0.05 rad/s from then on;
 *   on its side, at rest as the righting counts it),
 * - no point of its body deeper than 3 cm in the ground at any time.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { poseQuaternion, VEHICLE, vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { TYRE } from '../src/sim/tyre.ts'
import { flatGround } from '@openteardown/drive/world/ground.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))
const nodes: { name: string; extras?: Record<string, unknown> }[] = gltf.nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const NORTH = Math.PI / 2
const DEG = Math.PI / 180

/** World height of each body point and of each tyre's lowest point, for the car as it is now; their lowest, and the body's. */
function lowest(car: TestDrive) {
  const v = car.vehicle, R = v.R, cg = v.cg
  let body = Infinity
  for (const p of v.points) {
    const dx = p.point[0] - cg[0], dy = p.point[1] - cg[1], dz = p.point[2] - cg[2]
    body = Math.min(body, v.pos[2] + R[6] * dx + R[7] * dy + R[8] * dz)
  }
  let tyre = Infinity
  const w = new Float64Array(3)
  for (let i = 0; i < 4; i++) {
    v.wheelRest(i, w)
    const dx = w[0] - cg[0], dy = w[1] + v.travel[i] - cg[1], dz = w[2] - cg[2]
    const cz = v.pos[2] + R[6] * dx + R[7] * dy + R[8] * dz
    // The wheel's lowest point: its centre less the radius along the world's down, as far as the wheel's plane allows.
    const across = R[6] // the car's X (axle) along world Z
    tyre = Math.min(tyre, cz - TYRE.radius * Math.sqrt(Math.max(0, 1 - across * across)))
  }
  return { all: Math.min(body, tyre), body }
}

interface Drop { height: number; pose: 'level' | 'nose down' | 'on its side' }

function drop({ height, pose }: Drop) {
  const car = new TestDrive(geometry, flatGround(), { heading: NORTH })
  const v = car.vehicle
  const pitch = pose === 'nose down' ? -20 * DEG : 0, roll = pose === 'on its side' ? 90 * DEG : 0
  poseQuaternion(v.q, NORTH, pitch, roll)
  // R from q, as the vehicle keeps it: one step of nothing turns it into the matrix; then hang the car `height` up.
  v.omega.fill(0)
  v.vel.fill(0)
  v.travel.fill(0)
  v.travelRate.fill(0)
  quatToMat(v.R, v.q)
  v.pos[2] += height - lowest(car).all
  // Parked: handbrake on and the foot on the brake (a car let go in neutral rolls off on what the landing gave it).
  car.inputs.handbrake = 1
  car.inputs.brake = 1
  const h = 0.001
  let t = 0, touch = NaN, settledAt = NaN, deepest = 0
  const zs: number[] = [], speeds: [number, number][] = []
  while (t < 8) {
    car.advance(h)
    t += h
    const low = lowest(car)
    deepest = Math.max(deepest, -low.body)
    if (Number.isNaN(touch) && low.all < 0.002) touch = t
    if (Number.isNaN(touch)) continue
    zs.push(v.pos[2])
    const sp = Math.hypot(v.vel[0], v.vel[1], v.vel[2]), sw = Math.hypot(v.omega[0], v.omega[1], v.omega[2])
    speeds.push([sp, sw])
    // On its wheels, still is under 5 cm/s and 0.05 rad/s. Lying on its side it rocks on its rounded side a while (about 2 s
    // from 2 m, 73-90°), and the rest that counts is the one the righting waits for (VEHICLE.rightStill; *provisional*).
    const still = pose === 'on its side' ? sp < VEHICLE.rightStill.speed && sw < VEHICLE.rightStill.spin : sp < 0.05 && sw < 0.05
    if (!still) settledAt = NaN
    else if (Number.isNaN(settledAt)) settledAt = t
    if (t - touch > 4 || v.isRighting) break
  }
  // Bounce: how far the centre rises above where it comes to rest, after first coming down to it (the springs giving back
  // what they took is not a bounce; going up past the resting height is).
  // Where it rests: at the end, or on its side where it lay still before the righting began.
  const rest = Number.isNaN(settledAt) ? zs[zs.length - 1] : zs[Math.round((settledAt - touch) / h) - 1]
  const first = zs.findIndex((z) => z <= rest)
  let bounce = 0
  for (let i = Math.max(0, first); i < zs.length; i++) bounce = Math.max(bounce, zs[i] - rest)
  const end = speeds[speeds.length - 1]
  return { touch, bounce, settle: settledAt - touch, deepest, roll: car.frame.roll, pitch: car.frame.pitch, end, speeds }
}

/** Row-major matrix from (w, x, y, z), as vehicle.ts keeps R. */
function quatToMat(R: Float64Array, q: Float64Array) {
  const [w, x, y, z] = q
  R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y)
  R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x)
  R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y)
}

for (const pose of ['level', 'nose down', 'on its side'] as const) {
  for (const height of [0.5, 1, 2, 4]) {
    test(`dropped ${height} m ${pose}: bounces under 15 %, settles in 1.5 s, nothing 3 cm in the ground`, (t) => {
      const r = drop({ height, pose })
      if (Number.isNaN(r.settle)) t.diagnostic(`still moving: ${r.end.map((x) => x.toFixed(3))}; at 1.5 s ${r.speeds[1500]?.map((x) => x.toFixed(3))}, 2.5 s ${r.speeds[2500]?.map((x) => x.toFixed(3))}`)
      t.diagnostic(`bounce ${(r.bounce * 100).toFixed(1)} cm (${((r.bounce / height) * 100).toFixed(1)} %), settled ${r.settle.toFixed(2)} s after touching, deepest body point ${(r.deepest * 100).toFixed(1)} cm`)
      assert.ok(!Number.isNaN(r.touch), 'it reached the ground')
      assert.ok(r.bounce < 0.15 * height, `bounced ${(r.bounce * 100).toFixed(1)} cm, ${((r.bounce / height) * 100).toFixed(0)} % of the drop`)
      assert.ok(r.settle <= 1.5, `settled ${r.settle.toFixed(2)} s after touching`)
      assert.ok(r.deepest < 0.03, `a body point ${(r.deepest * 100).toFixed(1)} cm in the ground`)
      if (pose !== 'on its side') assert.ok(Math.abs(r.roll) < 5 * DEG && Math.abs(r.pitch) < 5 * DEG, 'on its wheels at the end')
    })
  }
}
