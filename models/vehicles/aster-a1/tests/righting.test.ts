/**
 * Righting by forces (task 10 phase 4 step 4, decision 9): a car on its roof or its side, once at rest a second, is pushed
 * back onto its wheels within 3 s, the physics running throughout: no point of its body ever 3 cm in the ground, no jump in
 * place (it is never set down anywhere, `resets` does not move), and it ends standing where it lay.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { poseQuaternion, vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { ASPHALT, type Ground } from '@openteardown/drive/world/ground.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))
const nodes: { name: string; extras?: Record<string, unknown> }[] = gltf.nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const NORTH = Math.PI / 2
const DEG = Math.PI / 180

/** Ground sloping up to the east at `slope` (rise over run). */
const sloped = (slope: number): Ground => ({ height: (x) => slope * x, surface: () => ASPHALT, inSea: () => false, solidsNear: () => [] })

/** The body's deepest point under the ground's height, m (0 when none is under). */
function deepest(car: TestDrive, g: Ground) {
  const v = car.vehicle, R = v.R, cg = v.cg
  let worst = 0
  for (const p of v.points) {
    const dx = p.point[0] - cg[0], dy = p.point[1] - cg[1], dz = p.point[2] - cg[2]
    const x = v.pos[0] + R[0] * dx + R[1] * dy + R[2] * dz
    const y = v.pos[1] + R[3] * dx + R[4] * dy + R[5] * dz
    const z = v.pos[2] + R[6] * dx + R[7] * dy + R[8] * dz
    worst = Math.max(worst, g.height(x, y) - z)
  }
  return worst
}

function tipOver(g: Ground, roll: number, heading = NORTH) {
  const car = new TestDrive(geometry, g, { heading })
  const v = car.vehicle
  car.inputs.handbrake = 1
  poseQuaternion(v.q, heading, 0, roll)
  const R = v.R, q = v.q
  const [w, x, y, z] = q
  R[0] = 1 - 2 * (y * y + z * z); R[1] = 2 * (x * y - w * z); R[2] = 2 * (x * z + w * y)
  R[3] = 2 * (x * y + w * z); R[4] = 1 - 2 * (x * x + z * z); R[5] = 2 * (y * z - w * x)
  R[6] = 2 * (x * z - w * y); R[7] = 2 * (y * z + w * x); R[8] = 1 - 2 * (x * x + y * y)
  v.vel.fill(0)
  v.omega.fill(0)
  // Hang it just clear of the ground (its deepest point 5 cm up), and let it settle there.
  v.pos[2] += deepest(car, g) + 0.05
  for (let k = 0; k < 100 && deepest(car, g) > -0.05; k++) v.pos[2] += 0.01
  return car
}

function right(g: Ground, roll: number, heading = NORTH) {
  const car = tipOver(g, roll, heading)
  const v = car.vehicle
  const resets = v.resets
  const start = [v.pos[0], v.pos[1]]
  let t = 0, began = NaN, righted = NaN, worst = 0, rescues = 0
  while (t < 10) {
    car.advance(0.002)
    t += 0.002
    worst = Math.max(worst, deepest(car, g))
    if (Number.isNaN(began) && v.isRighting) began = t
    for (const e of car.frame.events) {
      if (e.kind === 'righted' && Number.isNaN(righted)) righted = t
      if (e.kind === 'rescue') rescues++
    }
    if (!Number.isNaN(righted) && t > righted + 1.5) break
  }
  return { began, righted, took: righted - began, worst, rescues, resets: v.resets - resets, moved: Math.hypot(v.pos[0] - start[0], v.pos[1] - start[1]), car }
}

// Across a slope a car on its roof rolls down onto its wheels by itself, and so does one on its side along it: on its roof
// along it (nose uphill) it lies there to be righted.
for (const [what, g, roll, heading] of [
  ['on its roof, flat ground', sloped(0), 180 * DEG, NORTH],
  ['on its side, flat ground', sloped(0), 90 * DEG, NORTH],
  ['on its other side, flat ground', sloped(0), -90 * DEG, NORTH],
  ['on its roof along a 15° slope', sloped(Math.tan(15 * DEG)), 180 * DEG, 0],
] as const) {
  test(`righting: ${what}, back on its wheels within 3 s by forces, nothing in the ground`, (t) => {
    const r = right(g, roll, heading)
    t.diagnostic(`push began ${r.began.toFixed(2)} s, righted ${r.took.toFixed(2)} s later, deepest body point ${(r.worst * 100).toFixed(1)} cm, moved ${r.moved.toFixed(2)} m`)
    assert.ok(!Number.isNaN(r.began), 'the push began once it lay still')
    assert.ok(r.took <= 3, `righted ${r.took.toFixed(2)} s after the push began`)
    assert.ok(r.worst < 0.03, `a body point ${(r.worst * 100).toFixed(1)} cm in the ground`)
    assert.equal(r.rescues, 0, 'no safety net')
    assert.equal(r.resets, 0, 'never set down: the physics did it')
    assert.ok(r.moved < 2.5, `ends near where it lay: ${r.moved.toFixed(2)} m`)
    const f = r.car.frame
    assert.ok(r.car.vehicle.groundTilt(g) < 10 * DEG, `standing: ${(r.car.vehicle.groundTilt(g) / DEG).toFixed(1)}° from the ground's up`)
    assert.ok(f.load.filter((l) => l > 0).length === 4, 'on all four wheels')
  })
}
