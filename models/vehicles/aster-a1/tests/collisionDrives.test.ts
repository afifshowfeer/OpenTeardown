/**
 * Task 10 phase 2, step 5: the car driven into things. A wall, a building's corner, a post and a boulder at 10, 30 and 60 km/h:
 * it stops or glances off, never passes through, never jumps; and dropped from 1 m onto a low wall or a boulder it rests on
 * it. Each in the shapes the world had before (box, cylinder, ellipsoid) and as the hulls the world build now works out from
 * the drawn model (wb/collision.py).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { ASPHALT, flatGround, hull, type Solid } from '@openteardown/drive/world/ground.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const jsonLength = buffer.readUInt32LE(12)
const nodes = (JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8')) as { nodes: { name: string; extras?: Record<string, unknown> }[] }).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const NORTH = Math.PI / 2

/** A box as a hull, for the same tests in the build's shape. */
function boxHull(cx: number, cy: number, sx: number, sy: number, z0: number, z1: number, yaw = 0): Solid {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cx + (c * u * sx - s * v * sy) / 2, cy + (s * u * sx + c * v * sy) / 2])
  return hull(pts, z0, z1)
}

/** A round post as an eight-sided hull, as the build makes of a post drawn with eight sides. */
function postHull(cx: number, cy: number, r: number, h: number): Solid {
  const pts = Array.from({ length: 8 }, (_, k) => [cx + r * Math.cos((k * Math.PI) / 4), cy + r * Math.sin((k * Math.PI) / 4)])
  return hull(pts, 0, h)
}

/** Points of a solid's footprint that must never come inside the car's outline: a few on and inside its edge. */
function inner(s: Solid): [number, number][] {
  if (s.shape === 'cylinder') return [[s.x, s.y]]
  if (s.shape === 'hull') return [[s.x, s.y], ...s.points.map((p) => [0.7 * p[0] + 0.3 * s.x, 0.7 * p[1] + 0.3 * s.y] as [number, number])]
  if (s.shape === 'ellipsoid') return [[s.centre[0], s.centre[1]]]
  if (s.shape === 'box') {
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw), out: [number, number][] = [[s.centre[0], s.centre[1]]]
    for (const [u, v] of [[-0.35, -0.35], [0.35, -0.35], [0.35, 0.35], [-0.35, 0.35]]) {
      out.push([s.centre[0] + c * u * s.size[0] - n * v * s.size[1], s.centre[1] + n * u * s.size[0] + c * v * s.size[1]])
    }
    return out
  }
  return []
}

/** Drives at `kmh` with the throttle off into `solids` for 5 s, from the origin heading north. */
function drive(solids: Solid[], kmh: number, x0 = 0) {
  const car = new TestDrive(geometry, flatGround(0, ASPHALT, solids), { heading: NORTH })
  car.vehicle.pos[0] += x0
  car.advance(0.3)
  car.setSpeed(kmh / 3.6)
  const z0 = car.vehicle.pos[2]
  let rise = 0, hit = false, rescues = 0, inside = 0, maxY = -Infinity
  const v = car.vehicle
  for (let t = 0; t < 5; t += 0.01) {
    car.update(0.01)
    rise = Math.max(rise, v.pos[2] - z0)
    maxY = Math.max(maxY, v.pos[1])
    for (const e of car.frame.events) {
      if (e.kind === 'solid') hit = true
      if (e.kind === 'rescue') rescues++
    }
    // Is any of the solids' inner points inside the car's floor outline (car frame: x across, z forward)?
    const R = v.R
    for (const s of solids) {
      for (const [px, py] of inner(s)) {
        const dx = px - v.pos[0], dy = py - v.pos[1]
        const bx = R[0] * dx + R[3] * dy + v.cg[0], bz = R[2] * dx + R[5] * dy + v.cg[2]
        if (Math.abs(bx) < 0.7 && bz < 1.9 && bz > -1.85) inside = Math.max(inside, 1)
      }
    }
  }
  return { car, rise, hit, rescues, inside, maxY }
}

const SPEEDS = [10, 30, 60]

const CASES: [string, Solid[], number][] = [
  ['a wall (box)', [{ shape: 'box', centre: [0, 14, 1], size: [8, 0.5, 2], yaw: 0 }], 0],
  ['a wall (hull)', [boxHull(0, 14, 8, 0.5, -0.5, 2)], 0],
  ['a building corner (box)', [{ shape: 'box', centre: [1.5, 17, 3], size: [6, 6, 6], yaw: Math.PI / 4 }], 0],
  ['a building corner (hull)', [boxHull(1.5, 17, 6, 6, -0.5, 6, Math.PI / 4)], 0],
  ['a post (cylinder)', [{ shape: 'cylinder', x: 0.45, y: 14, radius: 0.08, z0: -0.5, z1: 2.5 }], 0],
  ['a post (hull)', [postHull(0.45, 14, 0.08, 2.5)], 0],
  ['a square post (hull)', [boxHull(-0.5, 14, 0.12, 0.12, -0.5, 2.5)], 0],
  ['a boulder (ellipsoid)', [{ shape: 'ellipsoid', centre: [0.3, 14, 0.2], radii: [1.1, 0.9, 0.9], yaw: 0.4 }], 0],
]

for (const [name, solids] of CASES) {
  test(`driven into ${name} at 10, 30 and 60 km/h: stops or glances off, never through, never thrown`, () => {
    for (const kmh of SPEEDS) {
      const r = drive(solids, kmh)
      assert.ok(r.hit, `${kmh} km/h: it touched`)
      assert.equal(r.rescues, 0, `${kmh} km/h: the safety net was needed`)
      assert.equal(r.inside, 0, `${kmh} km/h: the solid came inside the car's outline`)
      assert.ok(r.rise < 0.35, `${kmh} km/h: the car rose ${r.rise.toFixed(2)} m`)
      const v = r.car.vehicle
      assert.ok(v.tilt < 0.6, `${kmh} km/h: tilted ${(v.tilt * 57.3).toFixed(0)}°`)
      for (const x of v.pos) assert.ok(Number.isFinite(x))
    }
  })
}

test('a wall as a hull stops the car where a wall as a box does (within 3 cm), without bouncing it back', () => {
  for (const kmh of [10, 30]) {
    const a = drive([{ shape: 'box', centre: [0, 14, 1], size: [8, 0.5, 2], yaw: 0 }], kmh)
    const b = drive([boxHull(0, 14, 8, 0.5, 0, 2)], kmh)
    assert.ok(Math.abs(a.maxY - b.maxY) < 0.03, `${kmh} km/h: box ${a.maxY.toFixed(3)}, hull ${b.maxY.toFixed(3)}`)
    assert.ok(b.car.frame.velocity[1] > -0.5, `${kmh} km/h: rebound ${b.car.frame.velocity[1].toFixed(2)} m/s`)
  }
})

/** Drops the car level from `h` m over its resting height onto `solids`, and lets it settle for 4 s. */
function drop(solids: Solid[], h: number) {
  // The solids come only once the car stands at rest (set down on them, Reset would move it off them first).
  const here: Solid[] = []
  const car = new TestDrive(geometry, flatGround(0, ASPHALT, here), { heading: NORTH })
  car.advance(0.5)
  const rest = car.vehicle.pos[2]
  car.vehicle.pos[2] += h
  here.push(...solids)
  let rescues = 0
  for (let t = 0; t < 4; t += 0.01) {
    car.update(0.01)
    for (const e of car.frame.events) if (e.kind === 'rescue') rescues++
  }
  return { car, rest, rescues }
}

test('dropped from 1 m across a low wall, the car rests on it (box and hull)', () => {
  // A 0.45 m wall across the car's middle, under the floor between the axles: the car comes to rest on its floor on top.
  for (const wall of [{ shape: 'box', centre: [0, 0.2, 0.225], size: [6, 0.4, 0.45], yaw: 0 } as Solid, boxHull(0, 0.2, 6, 0.4, 0, 0.45)]) {
    const r = drop([wall], 1)
    assert.equal(r.rescues, 0, `${wall.shape}: the safety net was needed`)
    const v = r.car.vehicle
    assert.ok(v.pos[2] > r.rest + 0.15, `${wall.shape}: held up ${(v.pos[2] - r.rest).toFixed(2)} m over its rest (the wall stands 0.45 m)`)
    assert.ok(Math.abs(v.vel[2]) < 0.05, `${wall.shape}: still settling at ${v.vel[2].toFixed(2)} m/s`)
  }
})

test('dropped from 1 m onto a boulder under its middle, the car rests on it', () => {
  const r = drop([{ shape: 'ellipsoid', centre: [0, 0, 0], radii: [0.9, 0.9, 0.55], yaw: 0 }], 1)
  assert.equal(r.rescues, 0, 'the safety net was needed')
  const v = r.car.vehicle
  assert.ok(v.pos[2] > r.rest + 0.15, `held up ${(v.pos[2] - r.rest).toFixed(2)} m over its rest`)
  assert.ok(Math.abs(v.vel[2]) < 0.05, `still settling at ${v.vel[2].toFixed(2)} m/s`)
})
