/**
 * World revamp phase 8B: the car's body against the ground, not only its tyres.
 *
 * Until phase 8 the body touched the ground at six underbody points (sump, gearbox, rear beam ends, sills) and met
 * solids with ten hull points; a bumper meeting a ledge, a rock under the floor between those points, or a bank in
 * front of the nose went through the body. These tests drive into each and measure how deep the ground gets into
 * the body's lower outline, measured from model.glb (OUTLINE below).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BODY_OUTLINE, vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { ASPHALT, type Ground } from '@openteardown/drive/world/ground.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))
const nodes: { name: string; extras?: Record<string, unknown> }[] = gltf.nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const NORTH = Math.PI / 2

const ground = (height: (x: number, y: number) => number): Ground => ({ height, surface: () => ASPHALT, inSea: () => false, solidsNear: () => [] })

/** The body's lower outline, measured from model.glb (see BODY_OUTLINE), at x 0 and ±0.3 in the middle, ±0.58 between, ±0.8 outside. */
const OUTLINE = BODY_OUTLINE
const POINTS: [number, number, number][] = []
for (const [z, mid, between, out] of OUTLINE) {
  for (const x of [0, 0.3, -0.3]) if (mid < 9) POINTS.push([x, mid, z])
  for (const x of [0.58, -0.58]) if (between < 9) POINTS.push([x, between, z])
  for (const x of [0.8, -0.8]) if (out < 9) POINTS.push([x, out, z])
}

/** How far the ground stands inside the body's outline at its deepest, m, and where (car frame). */
function deepest(car: TestDrive, g: Ground) {
  const p = car.frame.position
  const [qx, qy, qz, qw] = car.frame.quaternion
  let worst = -Infinity
  let at: [number, number, number] = [0, 0, 0]
  for (const v of POINTS) {
    // Rotate v by q (body to world, build axes), then add the origin.
    const tx = 2 * (qy * v[2] - qz * v[1]), ty = 2 * (qz * v[0] - qx * v[2]), tz = 2 * (qx * v[1] - qy * v[0])
    const x = p[0] + v[0] + qw * tx + (qy * tz - qz * ty)
    const y = p[1] + v[1] + qw * ty + (qz * tx - qx * tz)
    const z = p[2] + v[2] + qw * tz + (qx * ty - qy * tx)
    let d = g.height(x, y) - z
    // Inside the ground: the shortest way out, straight up or sideways (past a step's face it is the way back).
    if (d > 0) {
      for (let a = 0; a < 16; a++) {
        const cx = Math.cos((a * Math.PI) / 8), cy = Math.sin((a * Math.PI) / 8)
        for (let t = 0.005; t < d; t += 0.005) if (g.height(x + t * cx, y + t * cy) < z) { d = t; break }
      }
    }
    if (d > worst) { worst = d; at = v }
  }
  return { depth: worst, at }
}

function drive(g: Ground, speed: number, seconds: number) {
  const car = new TestDrive(geometry, g, { heading: NORTH })
  car.setSpeed(speed)
  let worst = { depth: -Infinity, at: [0, 0, 0] as [number, number, number], time: 0 }
  for (let t = 0; t < seconds; t += 0.01) {
    car.update(0.01)
    const d = deepest(car, g)
    if (d.depth > worst.depth) worst = { ...d, time: t }
  }
  return { car, worst }
}

const report = (w: { depth: number; at: number[]; time: number }) =>
  `${(100 * w.depth).toFixed(1)} cm deep at (${w.at.map((c) => c.toFixed(2)).join(', ')}) after ${w.time.toFixed(2)} s`

test('the outline is the body seen from below: everything in it is above the ground at rest', () => {
  const g = ground(() => 0)
  const car = new TestDrive(geometry, g, { heading: NORTH })
  car.advance(2)
  const d = deepest(car, g)
  assert.ok(d.depth < -0.1, `lowest point ${(-100 * d.depth).toFixed(1)} cm clear`)
})

test('8B: a ledge taller than the bumper stops the bumper, not the wheels 0.7 m later', (t) => {
  // A 0.5 m wall of ground across the road, 3 m ahead of the front bumper.
  const g = ground((_x, y) => (y > 5 ? 0.5 : 0))
  const { car, worst } = drive(g, 2, 4)
  t.diagnostic(`deepest: ${report(worst)}`)
  assert.ok(worst.depth < 0.03, `the ground was ${report(worst)}`)
  // The front wheels never reach the wall: the bumper is 0.76 m ahead of them.
  const front = car.frame.position[1] + 1.29
  assert.ok(front < 5 - 0.5, `front axle at y ${front.toFixed(2)}`)
})

test('8B: a rock under the floor between the underbody points lifts the body', (t) => {
  // A dome 28 cm high and 0.6 m across, between the wheel tracks, clear of the sump, gearbox and rear beam points.
  const g = ground((x, y) => {
    const r2 = ((x - 0.3) ** 2 + (y - 5) ** 2) / 0.09
    return r2 < 1 ? 0.28 * (1 - r2) ** 0.6 : 0
  })
  const { worst } = drive(g, 2, 4)
  t.diagnostic(`deepest: ${report(worst)}`)
  assert.ok(worst.depth < 0.03, `the ground was ${report(worst)}`)
})

test('8B: driving into a ditch, the nose meets the far bank (approach angle)', (t) => {
  // Down 30° into a ditch 0.6 m deep, 1.2 m of flat bottom, then up a 35° bank: steeper than the car's approach angle.
  const down = Math.tan((30 * Math.PI) / 180), up = Math.tan((35 * Math.PI) / 180)
  const g = ground((_x, y) => {
    if (y < 4) return 0
    const bottom0 = 4 + 0.6 / down, bottom1 = bottom0 + 1.2
    if (y < bottom0) return -(y - 4) * down
    if (y < bottom1) return -0.6
    return Math.min(0, -0.6 + (y - bottom1) * up)
  })
  const { worst } = drive(g, 2, 6)
  t.diagnostic(`deepest: ${report(worst)}`)
  assert.ok(worst.depth < 0.03, `the ground was ${report(worst)}`)
})
