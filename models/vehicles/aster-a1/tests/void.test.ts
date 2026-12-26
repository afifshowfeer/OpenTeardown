/**
 * Task 10, phase 1: the car never leaves the world (PERF_PHYSICS_REVAMP.md). Each test here failed before its fix.
 *
 * The fuzz driver (docs/physics/fuzz.ts) found 748 falls through the ground and 840 launches in 2,003 km. Its two
 * causes, proven step by step on fuzz seeds:
 * - **Falls:** the body's points could push on the ground with at most 80 kN together under the floor and 200 kN on the faces
 *   (`floorMost`, `faceMost`, and per point `most`, `mostUp`). A car landing nose first from a drop, or nosing into a bank,
 *   needs far more to stop, so the nose went on into the ground: 0.5 m on a 2 m drop. 49 of 50 falls happened while a cap held.
 * - **Launches:** (a) after such a fall the buried tyres (no rim to stop them) and the bump stops sprang back; (b) the
 *   solids' damping, 150 kN·s/m at each of ten points, worked out explicitly at 1 kHz, was more than the step can hold for the
 *   car's turning inertia: with a car partly inside a house its spin changed sign every few steps and its energy grew.
 */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { BODY, HULL, UPPER, VEHICLE, vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { Drivetrain } from '../src/sim/drivetrain.ts'
import { play, type Recording } from '../src/sim/bugRecorder.ts'
import { Watchdog } from '../src/sim/watchdog.ts'
import { ASPHALT, flatGround, type Ground, type Solid } from '@openteardown/drive/world/ground.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const ground = (height: (x: number, y: number) => number, solids: Solid[] = []): Ground =>
  ({ height, surface: () => ASPHALT, inSea: () => false, solidsNear: () => solids })

/** Runs the car `seconds` with a watchdog looking every 1/120 s; the deepest any point went under the ground, m. */
function watch(td: TestDrive, seconds: number, each?: () => void) {
  const dog = new Watchdog(td)
  let deepest = -Infinity
  for (let t = 0; t < seconds; t += 1 / 120) {
    each?.()
    td.update(1 / 120)
    dog.check()
    deepest = Math.max(deepest, dog.depth)
  }
  return { dog, deepest }
}

test('phase 1: a car dropped flat, nose first or on its side lands on the ground, not in it, and is not thrown back up', (t) => {
  // From 1, 2 and 4 m (4.4, 6.3 and 8.9 m/s at the ground), moving on at 10 m/s, level, nose down 25° and rolled 30°.
  const wrong: string[] = []
  for (const drop of [1, 2, 4]) {
    for (const [pitch, roll, name] of [[0, 0, 'flat'], [-0.44, 0, 'nose first'], [0, 0.52, 'on its side']] as const) {
      const td = new TestDrive(geometry, flatGround(), { x: 0, y: 0, heading: 0 })
      td.advance(0.5)
      const v = td.vehicle
      v.pose(0, pitch, roll)
      v.pos[2] += drop
      v.vel[0] = 10
      const { dog, deepest } = watch(td, 3)
      const tilt = (v.tilt * 180) / Math.PI
      t.diagnostic(`${drop} m, ${name}: deepest ${(100 * deepest).toFixed(1)} cm, falls ${dog.counts.fall}, launches ${dog.counts.launch}, tilt ${tilt.toFixed(0)}°`)
      if (dog.counts.fall) wrong.push(`${drop} m ${name}: a fall`)
      if (dog.counts.launch) wrong.push(`${drop} m ${name}: a launch ${dog.events.find((e) => e.kind === 'launch')!.value.toFixed(0)} J`)
      if (deepest >= 0.05) wrong.push(`${drop} m ${name}: ${(100 * deepest).toFixed(1)} cm into the ground`)
      if (tilt > 70) wrong.push(`${drop} m ${name}: tipped over (${tilt.toFixed(0)}°)`)
    }
  }
  assert.deepEqual(wrong, [])
})

test('phase 1: nosing into a steep bank at speed stops the bumper at its face', (t) => {
  // A 73° rock face (the land's steepest, SHEER 3.2) across the way, 8 m ahead, at 20, 40 and 60 km/h.
  for (const kmh of [20, 40, 60]) {
    const td = new TestDrive(geometry, ground((x) => (x > 10 ? Math.min(6, (x - 10) * 3.2) : 0)), { x: 0, y: 0, heading: 0 })
    td.setSpeed(kmh / 3.6)
    const { dog, deepest } = watch(td, 3)
    t.diagnostic(`${kmh} km/h: deepest ${(100 * deepest).toFixed(1)} cm (straight down, on a 3.2 face), falls ${dog.counts.fall}, launches ${dog.counts.launch}`)
    assert.equal(dog.counts.fall, 0, `${kmh} km/h: a fall`)
    assert.equal(dog.counts.launch, 0, `${kmh} km/h: a launch ${JSON.stringify(dog.events.find((e) => e.kind === 'launch'))}`)
  }
})

// No hull point inside the house (centre [1, 0.5], 9 by 6 m).
const outside = (v: TestDrive['vehicle']) => {
  for (const [x, y, z] of HULL) {
    const R = v.R, bx = x - v.cg[0], by = y - v.cg[1], bz = z - v.cg[2]
    const px = v.pos[0] + R[0] * bx + R[1] * by + R[2] * bz, py = v.pos[1] + R[3] * bx + R[4] * by + R[5] * bz
    assert.ok(Math.abs(px - 1) > 4.5 - 0.05 || Math.abs(py - 0.5) > 3 - 0.05, `hull point (${px.toFixed(2)}, ${py.toFixed(2)}) still inside`)
  }
}
const house: Solid = { shape: 'box', centre: [1, 0.5, 2], size: [9, 6, 4], yaw: 0 }

test('phase 1: a reset never sets the car down inside a house: it is put beside it, on its wheels', () => {
  // The fuzz's own start (seed 100103013) put the car inside a house in the town's west, and the house threw it.
  const td = new TestDrive(geometry, ground(() => 0, [house]), { x: 0, y: 0, heading: 0 })
  const v = td.vehicle
  outside(v)
  const { dog } = watch(td, 3)
  assert.equal(v.rescues, 0, 'the safety net was needed')
  assert.equal(dog.counts.launch + dog.counts.fall + dog.counts.nan, 0, JSON.stringify(dog.events))
  assert.ok(v.tilt < 0.1, `tilted ${(v.tilt * 57.3).toFixed(0)} degrees`)
  outside(v)
})

test('phase 1: a car found inside a house is put outside it at once, counted, and not thrown', () => {
  // As a bad step could leave it: the safety net moves it out the shortest way.
  const td = new TestDrive(geometry, ground(() => 0, [house]), { x: 0, y: 0, heading: 0 })
  const v = td.vehicle
  td.advance(0.5)
  v.pos[0] = 0
  v.pos[1] = 0
  const { dog } = watch(td, 3)
  assert.equal(dog.counts.launch, 0, `a launch ${JSON.stringify(dog.events.find((e) => e.kind === 'launch'))}`)
  assert.equal(dog.counts.nan, 0)
  assert.equal(v.rescues, 1, 'the safety net moved it, once')
  outside(v)
})

test('phase 1: the safety net is never needed in ordinary driving: drops, a bank, a wall', () => {
  const wall: Solid = { shape: 'box', centre: [20, 0, 1], size: [1, 20, 2], yaw: 0 }
  for (const kmh of [10, 30, 60]) {
    const td = new TestDrive(geometry, ground(() => 0, [wall]), { x: 0, y: 0, heading: 0 })
    td.setSpeed(kmh / 3.6)
    const { dog } = watch(td, 3)
    assert.equal(td.vehicle.rescues, 0, `${kmh} km/h into a wall: the safety net was needed`)
    assert.equal(dog.counts.launch, 0, `${kmh} km/h into a wall: a launch ${JSON.stringify(dog.events.find((e) => e.kind === 'launch'))}`)
  }
})

// Where hull point k is now (world).
const hullAt = (v: TestDrive['vehicle'], k: number) => {
  const [x, y, z] = HULL[k]
  const R = v.R, bx = x - v.cg[0], by = y - v.cg[1], bz = z - v.cg[2]
  return [v.pos[0] + R[0] * bx + R[1] * by + R[2] * bz, v.pos[1] + R[3] * bx + R[4] * by + R[5] * bz, v.pos[2] + R[6] * bx + R[7] * by + R[8] * bz]
}

test('phase 1: a corner of the car just inside a house is pushed out through the nearer wall, not thrown through the far one', () => {
  // As fuzz seed 100103013 at (-350, -249): the rear right corner 9 cm past the west wall of a house, 0.6 m in from its north
  // wall. Before, a box pushed out through the face the car's centre faced most: the north wall, 0.6 m away.
  // Since the upper body meets solids (UPPER), the right side's shoulders and glass behind that corner are in the house too
  // (8 points, up to 0.6 m past the west wall and 1 cm from the north one): the car turns its corner out, so the corner itself
  // is what goes out west (before, the hull's corner was all that was in, and the car's centre moved west with it).
  const box: Solid = { shape: 'box', centre: [0, -5, 2], size: [10, 6, 4], yaw: 0 } // x -5..5, y -8..-2
  const td = new TestDrive(geometry, ground(() => 0, [box]), { x: -10, y: 5, heading: Math.PI / 4 })
  td.advance(0.5)
  const v = td.vehicle
  const [hx, hy] = hullAt(v, 4) // rear right
  v.pos[0] += -5 + 0.09 - hx
  v.pos[1] += -2 - 0.6 - hy
  const inside = HULL.map((_, k) => hullAt(v, k)).filter(([x, y]) => Math.abs(x) < 5 && y > -8 && y < -2)
  assert.equal(inside.length, 1, 'one corner of the hull inside')
  const [x0, y0] = [v.pos[0], v.pos[1]]
  const { dog } = watch(td, 2)
  assert.equal(v.rescues, 0, 'the safety net was needed')
  assert.equal(dog.counts.launch + dog.counts.nan, 0, JSON.stringify(dog.events))
  assert.ok(v.pos[1] - y0 < 0.2, `pushed ${(v.pos[1] - y0).toFixed(2)} m north, through the far wall`)
  const [cx, cy] = hullAt(v, 4)
  assert.ok(-4.91 - cx > 0.05 && cx < -5, `the corner went ${(-4.91 - cx).toFixed(2)} m west, to ${(cx + 5).toFixed(2)} m from the near wall`)
  assert.ok(cy < -2, `the corner went out through the far wall, to ${(cy + 2).toFixed(2)} m north of it`)
  const deepest = Math.max(0, ...[...HULL, ...UPPER.map((u) => u.point)].map((p) => {
    const R = v.R, bx = p[0] - v.cg[0], by = p[1] - v.cg[1], bz = p[2] - v.cg[2]
    const x = v.pos[0] + R[0] * bx + R[1] * by + R[2] * bz, y = v.pos[1] + R[3] * bx + R[4] * by + R[5] * bz
    return Math.abs(x) < 5 && y > -8 && y < -2 ? Math.min(x + 5, -2 - y) : 0
  }))
  assert.ok(deepest < 0.03, `a point still ${deepest.toFixed(3)} m in the house`)
})

test('phase 1: a car come down onto a sheepfold stays on top of it, not shoved off sideways', () => {
  // As fuzz seed 100003003 at (-192, 454): the car came down the slope onto the round stone fold (a solid cylinder of 3 m,
  // 1.7 m high). Before, solids pushed only sideways, so its points were pushed out of the side by up to 2 m at once.
  const fold: Solid = { shape: 'cylinder', x: 0, y: 0, radius: 3, z0: 0, z1: 1.7 }
  const td = new TestDrive(geometry, ground(() => 0, [fold]), { x: -10, y: 0, heading: 0 })
  td.advance(0.5)
  const v = td.vehicle
  v.pos[0] = 0.3
  v.pos[1] = 0.2
  v.pos[2] = 1.7 + 0.2 - (hullAt(v, 0)[2] - v.pos[2])
  const { dog } = watch(td, 2)
  assert.equal(v.rescues, 0, 'the safety net was needed')
  assert.equal(dog.counts.launch + dog.counts.nan, 0, JSON.stringify(dog.events))
  assert.ok(Math.hypot(v.pos[0] - 0.3, v.pos[1] - 0.2) < 0.3, `moved ${Math.hypot(v.pos[0] - 0.3, v.pos[1] - 0.2).toFixed(2)} m across`)
  // Resting on it: the body's side, reaching 0.3 m down from the hull's points, on its top.
  const lowest = Math.min(...HULL.map((_, k) => hullAt(v, k)[2])) - 0.3
  assert.ok(lowest > 1.7 - 0.1 && lowest < 1.7 + 0.2, `the body's side ${(lowest - 1.7).toFixed(2)} m from the top`)
})

test('phase 1: changing down with the front wheels spinning in the air makes no energy (the synchroniser)', () => {
  // As fuzz seed 100003003, the car on the sheepfold: second to first with the front wheels at 100 rad/s. Before, the
  // synchroniser set the gearbox's input shaft to its new speed and made 21 kJ, which the clutch then put into the engine.
  const car = new Drivetrain(undefined, { differential: true })
  const pedals = { throttle: 0, clutch: 1, brake: 0 }
  assert.ok(car.selectGear(2, pedals))
  car.wheelL = car.wheelR = car.wheel = 100
  car.input = 100 * car.reduction!
  // The front wheels (1 kg·m² each) and the input shaft (0.04 kg·m²), as in drivetrain.ts.
  const energy = () => 0.5 * (car.wheelL ** 2 + car.wheelR ** 2) + 0.5 * 0.04 * car.input ** 2
  const before = energy()
  assert.ok(car.selectGear(1, pedals))
  assert.ok(energy() <= before + 1e-6, `${((energy() - before) / 1000).toFixed(1)} kJ made`)
  assert.ok(Math.abs(car.input - car.wheel * car.reduction!) < 1e-9, 'the shaft turns with the wheels in its new gear')
})

test('phase 1: a car on its wheels on a rock face steeper than 60° is not "righted": it slides down it on its wheels', () => {
  // As the north-west cliffs (-417, 428), fuzz seed 700421014: 31 rightings in one episode. Tipped was judged from the world's
  // up, so the car on its wheels on the face counted as rolled over, was set back on its wheels on the same face, and so on.
  const face = (x: number) => (x <= 0 ? 0 : x < 8 ? 2.75 * x : 22) // 70°
  const td = new TestDrive(geometry, ground((x) => face(x)), { x: 6.5, y: 0, heading: Math.PI })
  td.inputs.brake = 1
  const kinds: string[] = []
  const { dog } = watch(td, 6, () => kinds.push(...td.frame.events.map((e) => e.kind)))
  assert.ok(!kinds.includes('righted'), `righted ${kinds.filter((k) => k === 'righted').length} times`)
  assert.equal(dog.counts.fall + dog.counts.launch + dog.counts.nan, 0, JSON.stringify(dog.events))
  assert.ok(td.frame.position[0] < 0.5, `still on the face at x ${td.frame.position[0].toFixed(1)}`)
})

test('phase 1: driving into or along the side of a 0.9 m deck, the car is held at its face, not let in or lifted onto it', (t) => {
  // The ramp at (40, -76), fuzz seed 700521038: its side is a 0.9 m vertical step. Scraping along it, the way out was looked
  // for towards the car's middle, which ran along the face: the bumper was let 8 cm in, or taken to be over ground under the
  // body 0.84 m deep and the safety net fired. 13 falls, 3 nets and a launch there in 150 km.
  const step = (x: number, y: number) => (y > 0 ? 0.9 : 0)
  for (const deg of [3, 15, 60]) for (const kmh of [8, 18, 35]) {
    const a = (deg * Math.PI) / 180
    const td = new TestDrive(geometry, ground(step), { x: 0, y: -0.5 - (2.08 * Math.sin(a) + 0.95 * Math.cos(a)), heading: a })
    td.setSpeed(kmh / 3.6)
    td.inputs.throttle = 0.4
    const v = td.vehicle
    let past = 0
    const { dog } = watch(td, 5, () => {
      for (const p of v.points) {
        const R = v.R, bx = p.point[0] - v.cg[0], by = p.point[1] - v.cg[1], bz = p.point[2] - v.cg[2]
        const y = v.pos[1] + R[3] * bx + R[4] * by + R[5] * bz, z = v.pos[2] + R[6] * bx + R[7] * by + R[8] * bz
        if (z < 0.85) past = Math.max(past, y)
      }
    })
    t.diagnostic(`${deg}° ${kmh} km/h: ${(100 * past).toFixed(1)} cm past the face`)
    assert.equal(v.rescues, 0, `${deg}° ${kmh} km/h: the safety net was needed`)
    assert.equal(dog.counts.fall + dog.counts.launch + dog.counts.nan, 0, `${deg}° ${kmh} km/h: ${JSON.stringify(dog.events)}`)
    assert.ok(past < (deg < 30 ? 0.02 : 0.06), `${deg}° ${kmh} km/h: ${(100 * past).toFixed(1)} cm past the face`)
    assert.ok(td.frame.position[2] < 0.7, `${deg}° ${kmh} km/h: lifted onto the deck`)
  }
})

test("phase 1: a post is met anywhere along the car's side, not only at its corners and doors", () => {
  // A post (33.6, -78.5), fuzz seed 700521038: 0.66 m wide, it slipped through the 1.8 m between the hull's side points into
  // the car, and was met from inside by the rear (the safety net). The car slides sideways into it at 5 m/s.
  const post: Solid = { shape: 'cylinder', x: 0, y: 1.45, radius: 0.33, z0: 0, z1: 1 }
  const td = new TestDrive(geometry, ground(() => 0, [post]), { x: 0, y: 0, heading: 0 })
  const v = td.vehicle
  td.advance(0.3)
  v.vel[1] = 5
  // The outline round the car's hull points (front, left side, rear, right side), convex: the post's axis is as far out of it
  // as the furthest it is out past any edge's line, and the post that much less than its radius in.
  const ring = [0, 2, 1, 7, 9, 4, 5, 3, 8, 6]
  let worst = 0
  const { dog } = watch(td, 2, () => {
    const at = ring.map((k) => hullAt(v, k))
    let out = -Infinity
    for (let i = 0; i < ring.length; i++) {
      const [x0, y0] = at[i], [x1, y1] = at[(i + 1) % ring.length]
      const ex = x1 - x0, ey = y1 - y0, l = Math.hypot(ex, ey)
      let nx = ey / l, ny = -ex / l
      if (nx * (x0 - v.pos[0]) + ny * (y0 - v.pos[1]) < 0) { nx = -nx; ny = -ny }
      out = Math.max(out, (post.x - x0) * nx + (post.y - y0) * ny)
    }
    worst = Math.max(worst, post.radius - out)
  })
  assert.equal(v.rescues, 0, 'the safety net was needed')
  assert.equal(dog.counts.fall + dog.counts.launch + dog.counts.nan, 0, JSON.stringify(dog.events))
  assert.ok(worst < 0.05, `the post ${(100 * worst).toFixed(0)} cm into the car's side`)
})

test('phase 1: a car tumbling through the air gains no energy: it falls at g', () => {
  // Off the sea cliff at (-586, 391), fuzz seed 701221070: tumbling at 7 rad/s, the wheels were flung against their stops,
  // and their pull moved the whole car: it fell at 10.2 m/s², gaining 23 kJ in a second (a launch).
  const td = new TestDrive(geometry, ground(() => -2000), { x: 0, y: 0, heading: 0 })
  const v = td.vehicle
  v.pos[2] = 0
  v.vel.fill(0)
  v.omega[0] = 4; v.omega[1] = 2; v.omega[2] = 5.5
  const { pitch, yaw, roll } = VEHICLE.inertia
  const energy = () => 0.5 * VEHICLE.mass * (v.vel[0] ** 2 + v.vel[1] ** 2 + v.vel[2] ** 2) + VEHICLE.mass * 9.81 * v.pos[2]
    + 0.5 * (pitch * v.omega[0] ** 2 + yaw * v.omega[1] ** 2 + roll * v.omega[2] ** 2)
  const e0 = energy()
  let most = 0
  for (let t = 0; t < 2; t += 1 / 120) {
    td.update(1 / 120)
    most = Math.max(most, energy() - e0)
  }
  const fallG = -v.vel[2] / td.time
  assert.ok(most < 500, `gained ${(most / 1000).toFixed(1)} kJ in the air`)
  assert.ok(Math.abs(Math.hypot(...v.vel) / 2 - 9.81) < 0.15, `fell at ${(Math.hypot(...v.vel) / 2).toFixed(2)} m/s² (${fallG.toFixed(2)} down)`)
})

// Where a point of the body (car frame) is now (world).
const bodyAt = (v: TestDrive['vehicle'], p: readonly number[]) => {
  const R = v.R, bx = p[0] - v.cg[0], by = p[1] - v.cg[1], bz = p[2] - v.cg[2]
  return [v.pos[0] + R[0] * bx + R[1] * by + R[2] * bz, v.pos[1] + R[3] * bx + R[4] * by + R[5] * bz, v.pos[2] + R[6] * bx + R[7] * by + R[8] * bz]
}

test('phase 1: a car on its roof or its side lies on its roof or its side, not in the ground', (t) => {
  // Before, nothing above the hull (0.55 m) met the ground: a car on its roof sank 1.3 m into it until the underside's points
  // came up out of it, and one on its side sank onto the hull. Dropped from 0.3 m and looked at before it would be righted.
  for (const [roll, name] of [[Math.PI, 'on its roof'], [Math.PI / 2, 'on its left side'], [-Math.PI / 2, 'on its right side']] as const) {
    const td = new TestDrive(geometry, flatGround(), { x: 0, y: 0, heading: 0 })
    td.advance(0.3)
    const v = td.vehicle
    v.pose(0, 0, roll)
    v.vel.fill(0)
    v.omega.fill(0)
    v.pos[2] = 1.6
    let deepest = -Infinity
    const { dog } = watch(td, 0.9, () => {
      for (const p of UPPER) deepest = Math.max(deepest, -bodyAt(v, p.point)[2])
      for (const p of HULL) deepest = Math.max(deepest, -bodyAt(v, p)[2])
    })
    t.diagnostic(`${name}: deepest ${(100 * deepest).toFixed(1)} cm, centre of mass ${v.pos[2].toFixed(2)} m up, tilt ${((v.tilt * 180) / Math.PI).toFixed(0)}°`)
    assert.equal(v.rescues, 0, `${name}: the safety net was needed`)
    assert.equal(dog.counts.fall + dog.counts.launch + dog.counts.nan, 0, `${name}: ${JSON.stringify(dog.events)}`)
    assert.ok(deepest < 0.05, `${name}: ${(100 * deepest).toFixed(1)} cm into the ground`)
    assert.ok(v.tilt > (roll === Math.PI ? 2.6 : 1.2), `${name}: did not stay over (${((v.tilt * 180) / Math.PI).toFixed(0)}°)`)
  }
})

test('phase 1: a car on its side on a boulder is held by its side, the safety net never needed', () => {
  // As fuzz seed 1101233419 at (-413, -50): a car on its side came down against a 1.1 m boulder, which came up into its side
  // between the hull (0.55 m) and the roof: 0.67 m, the safety net, 48 times.
  const boulder: Solid = { shape: 'ellipsoid', centre: [0, 0.4, 0.3], radii: [0.6745, 0.5325, 0.71], yaw: 0 }
  for (const [roll, along] of [[Math.PI / 2, 0], [Math.PI / 2, 1.2], [-Math.PI / 2, -0.8]] as const) {
    const td = new TestDrive(geometry, ground(() => 0, [boulder]), { x: 0, y: 0, heading: 0 })
    td.advance(0.3)
    const v = td.vehicle
    v.pose(0, 0, roll)
    v.vel.fill(0)
    v.omega.fill(0)
    v.pos[0] = along
    v.pos[1] = 0
    v.pos[2] = 2.2
    const { dog } = watch(td, 0.9)
    assert.equal(v.rescues, 0, `rolled ${roll.toFixed(2)}, ${along} m along: the safety net was needed`)
    assert.equal(dog.counts.fall + dog.counts.launch + dog.counts.nan, 0, JSON.stringify(dog.events))
  }
})

test('phase 1: a car come down onto a post under its middle rests on its floor; a stump lower than the floor passes under it', () => {
  // As fuzz seed 1200836104 at (29, -42): a 1 m post passed under the car's middle as it came down off the yard's edge, and
  // rose 0.77 m up into the body from below: nothing under the floor met solids, only the outline did (the safety net).
  const post: Solid = { shape: 'cylinder', x: 0, y: 0, radius: 0.33, z0: 0, z1: 1 }
  const td = new TestDrive(geometry, ground(() => 0, [post]), { x: -10, y: 0, heading: 0 })
  td.advance(0.3)
  const v = td.vehicle
  v.vel.fill(0)
  v.omega.fill(0)
  v.pos[0] = 0
  v.pos[1] = 0
  v.pos[2] = 1.3 + (v.cg[1] - 0.2)
  const { dog } = watch(td, 1.5)
  assert.equal(v.rescues, 0, 'the safety net was needed')
  assert.equal(dog.counts.fall + dog.counts.launch + dog.counts.nan, 0, JSON.stringify(dog.events))
  // Every floor point over the post is above its top, give or take the contact's give.
  const floorOver = BODY.map((p) => {
    const R = v.R, bx = p.point[0] - v.cg[0], by = p.point[1] - v.cg[1], bz = p.point[2] - v.cg[2]
    return [v.pos[0] + R[0] * bx + R[1] * by + R[2] * bz, v.pos[1] + R[3] * bx + R[4] * by + R[5] * bz, v.pos[2] + R[6] * bx + R[7] * by + R[8] * bz]
  }).filter(([x, y]) => Math.hypot(x, y) < 0.33)
  assert.ok(floorOver.length > 0, 'the floor is over the post')
  const lowest = Math.min(...floorOver.map((p) => p[2]))
  assert.ok(lowest > 1 - 0.05, `the floor ${(1 - lowest).toFixed(3)} m into the post`)
  // A stump 0.08 m high, under the floor (0.12 m at its lowest): the car drives over it untouched by the body.
  const stump: Solid = { shape: 'cylinder', x: 0, y: 0, radius: 0.2, z0: 0, z1: 0.08 }
  const slow = new TestDrive(geometry, ground(() => 0, [stump]), { x: -4, y: 0, heading: 0 })
  slow.setSpeed(2)
  let solidForce = 0
  for (let t = 0; t < 6; t += 1 / 120) { slow.update(1 / 120); solidForce = Math.max(solidForce, slow.vehicle.solidForce) }
  assert.ok(slow.vehicle.pos[0] > 2.5, `the car stopped at ${slow.vehicle.pos[0].toFixed(2)} m, before its tail passed over the stump`)
  assert.equal(solidForce, 0, 'the body touched the stump')
})

test('phase 1: a car spinning fast about two of its axes in the air keeps its turning energy', () => {
  // As fuzz seed 1301139040 at (-529, 484): a nose strike off the north-west cliffs spun the car to 21 rad/s, pitching and
  // rolling at once; in the air its turning energy grew 8 kJ in 17 ms (a launch). The coupling between its axes (ω × Iω) was
  // stepped explicitly, which makes energy as the spin squared: 9.7 kJ in half a second here.
  for (const w of [[-11.7, 0.87, -17.3], [8, -6, 12], [0, 21, 0]]) {
    const td = new TestDrive(geometry, ground(() => -5000), { x: 0, y: 0, heading: 0 })
    const v = td.vehicle
    v.pos[2] = 0
    v.vel.fill(0)
    v.omega[0] = w[0]; v.omega[1] = w[1]; v.omega[2] = w[2]
    const dog = new Watchdog(td)
    const e0 = dog.energy() // the engine is not running: nothing gives energy
    let most = 0
    for (let t = 0; t < 0.5; t += 1 / 120) {
      td.update(1 / 120)
      dog.check()
      most = Math.max(most, dog.energy() - e0)
    }
    assert.equal(dog.counts.launch, 0, JSON.stringify(dog.events))
    // What moves to and fro between the turning and the springs (not counted) is a few hundred joules, about any axis.
    assert.ok(most < 1000, `spinning at ${w.join(', ')} rad/s: gained ${(most / 1000).toFixed(2)} kJ in the air`)
  }
})

test("phase 1: the watchdog counts the corners' own motion: wheels flung against their stops in the air are no launch", () => {
  // As fuzz seed 1101133930 at (-579, 380): a car fell 70 m off the sea cliff and struck the face below nose first at 31 m/s.
  // The body was stopped and the wheels went on into their stops, which gave their motion back to the body: the watchdog,
  // counting the wheels as moving with the body, saw 9.5 kJ made (a launch) while the car's whole energy fell throughout.
  const td = new TestDrive(geometry, ground(() => -2000), { x: 0, y: 0, heading: 0 })
  const v = td.vehicle
  v.pos[2] = 0
  v.vel.fill(0)
  v.omega.fill(0)
  for (let i = 0; i < 4; i++) v.travelRate[i] = i < 2 ? 12 : -12
  const dog = new Watchdog(td)
  const e0 = dog.energy()
  let most = 0
  for (let t = 0; t < 1; t += 1 / 120) {
    td.update(1 / 120)
    dog.check()
    most = Math.max(most, dog.energy() - e0)
  }
  assert.equal(dog.counts.launch, 0, JSON.stringify(dog.events))
  assert.ok(most < 1000, `gained ${(most / 1000).toFixed(1)} kJ in the air`)
})

// The fuzz's own recordings of the bugs (docs/bugs/fixed/): played again with the fixed physics, the watchdog stays quiet.
const FIXED = fileURLToPath(new URL('../docs/bugs/fixed', import.meta.url))
const EXPORT = fileURLToPath(new URL('../world/export', import.meta.url))
const fixed = existsSync(FIXED) ? readdirSync(FIXED).filter((f) => f.endsWith('.json')) : []
test('phase 1: the fuzz recordings of falls, launches and rightings no longer happen', { skip: !fixed.length ? 'no fixed recordings' : !existsSync(join(EXPORT, 'height.bin')) && 'no world export' }, (t) => {
  const island = loadTerrainFromDir(EXPORT)
  for (const f of fixed) {
    const rec: Recording = JSON.parse(readFileSync(join(FIXED, f), 'utf8'))
    const td = new TestDrive(geometry, island)
    let dog: Watchdog | undefined
    play(rec, td, () => { dog ??= new Watchdog(td); dog.check() })
    const what = (dog!.events).map((e) => `${e.kind} ${e.what} ${e.value.toFixed(2)}`)
    t.diagnostic(`${f}: ${rec.kind}: ${what.join(', ') || 'nothing'}`)
    assert.equal(dog!.counts.fall + dog!.counts.launch + dog!.counts.nan, 0, `${f}: ${what.join(', ')}`)
    assert.equal(td.vehicle.rescues, 0, `${f}: the safety net was needed`)
  }
})
