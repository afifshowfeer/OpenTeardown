/**
 * Phase 6: the chassis (TRUCK.md 3.7, 3.8; section 4's chassis rows; 3.12's pull at the coupling). On the bench's free-rolling
 * wheels (tests/bench/lib/freeWheels.ts): no driveline, every wheel turning on its own bearing and brake. The longer runs and
 * the plots are the bench's `chassis` case (tests/bench/run.ts). Wheels 1L 1R 2L … 4R (0 to 7).
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { flatGround, hull, type Solid } from '@openteardown/drive/world/ground.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import { AXLE_Z, CHASSIS, G, GEOMETRY, STEERING, TYRE } from '../src/spec.ts'
import { Chassis } from '../src/sim/chassis.ts'
import { CONTACT_BODIES, CONTACT_PARTS, CONTACT_POINTS, CONTACT_PART_OF } from '../src/sim/contactPoints.ts'
import { BODY_STEP, WHEELS } from '../src/sim/contracts.ts'
import { wheelAngles } from '../src/sim/steering.ts'
import { contactPoints } from '../blender/exportContacts.ts'
import {
  DAMPER_EQUIVALENT, NORTH, bogieStep, crawl, crawlLines, drop, leafDamping, pull, staticLoads, tilt, truckLine, turningCircle,
  wheelOnBlock, spinInAir, throwDown } from './bench/chassisBench.ts'
import { axleLoads } from './bench/handCalc.ts'
import { FreeWheels } from './bench/lib/freeWheels.ts'
import { distanceToMesh, readParts } from './bench/lib/glb.ts'

const pct = (a: number, b: number) => (100 * Math.abs(a - b)) / b

// ---- Static loads ----------------------------------------------------------------------------------------------------

for (const ballast of [0, 1, 2]) {
  test(`static loads, ballast setting ${ballast}: the eight sum to the weight within 0.5 %, each axle within 2 % of 2.1's table`, () => {
    const s = staticLoads(ballast)
    const table = axleLoads(ballast)
    assert.ok(Math.abs(s.ratio - 1) < 0.005, `sum over weight ${s.ratio}`)
    s.axles.forEach((v, a) => assert.ok(pct(v, table[a]) < 2, `axle ${a + 1}: ${v.toFixed(0)} kg against ${table[a].toFixed(0)}`))
    assert.equal(s.rescues, 0)
  })
}

// ---- Articulation ----------------------------------------------------------------------------------------------------

test('articulation: a rear wheel on a 0.5 m block leaves every other wheel at least 30 % of its static load', () => {
  for (const i of [4, 7]) {
    const r = wheelOnBlock(i, 0.5)
    assert.ok(r.least >= 0.3, `wheel ${i}: least ${r.least.toFixed(3)} (wheel ${r.worst})`)
    assert.equal(r.rescues, 0)
  }
})

test('articulation: a front wheel on a 0.5 m block leaves every other wheel at least 30 % of its static load', () => {
  // With the load-sharing rockers (CHASSIS.frontRocker), 0.15 / 0.20 m of front travel, the softer bar and the roll stop.
  for (const i of [0, 3]) {
    const r = wheelOnBlock(i, 0.5)
    assert.ok(r.least >= 0.3, `wheel ${i}: least ${r.least.toFixed(3)} (wheel ${r.worst})`)
    assert.equal(r.rescues, 0)
  }
})

test("articulation: the bogie's beams share the rear load within 10 % with axle 3 on a 0.3 m step", () => {
  const r = bogieStep(0.3)
  assert.ok(r.difference < 0.1, `axle 3 ${r.axle3.toFixed(0)} kg, axle 4 ${r.axle4.toFixed(0)} kg`)
})

// ---- Tilt table, turning circle --------------------------------------------------------------------------------------

test('tilt table: stays on its wheels up to at least 33° sideways, empty', () => {
  const r = tilt(0)
  assert.ok(r.angle >= 33, `lifted at ${r.angle.toFixed(1)}°`)
  assert.equal(r.rescues, 0)
})

test("turning circle: 20 to 23 m wall to wall either way; the bogie's tyres scrub", () => {
  for (const dir of [1, -1]) {
    const r = turningCircle(dir)
    assert.ok(r.wall >= 20 && r.wall <= 23, `wall to wall ${r.wall.toFixed(2)} m`)
    // Both bogie axles slip sideways, opposite ways (the turning centre's line is between them).
    assert.ok(Math.abs(r.scrub[0]) > 1 && Math.abs(r.scrub[1]) > 1, `scrub ${r.scrub.map((a) => a.toFixed(1))}`)
    assert.ok(Math.sign(r.scrub[0]) !== Math.sign(r.scrub[1]), 'axles 3 and 4 slip opposite ways')
  }
})

test('steering: twin-steer Ackermann about the bogie\'s middle, as build.py draws it (steer_angles)', () => {
  // build.py's steer_angles, ported: the inner wheel of axle 1 at the lock times steer, the turning centre on the bogie's line.
  const KP = CHASSIS.kingpinX
  const drawn = (steer: number) => {
    const d1 = Math.abs(steer) * STEERING.innerLock[0]
    const r = (AXLE_Z[0] - GEOMETRY.bogieZ) / Math.tan((d1 * Math.PI) / 180) + KP
    const out: number[] = []
    for (const i of [0, 1]) {
      const base = AXLE_Z[i] - GEOMETRY.bogieZ
      const inner = (Math.atan(base / (r - KP)) * 180) / Math.PI, outer = (Math.atan(base / (r + KP)) * 180) / Math.PI
      const sign = steer > 0 ? 1 : -1
      out.push(sign * (steer > 0 ? inner : outer), sign * (steer > 0 ? outer : inner))
    }
    return out
  }
  const out = new Float64Array(WHEELS)
  for (const s of [-1, -0.6, -0.2, 0.3, 0.75, 1]) {
    wheelAngles(s, out)
    drawn(s).forEach((d, i) => assert.ok(Math.abs((out[i] * 180) / Math.PI - d) < 1e-9, `steer ${s}, wheel ${i}`))
    for (let i = 4; i < WHEELS; i++) assert.equal(out[i], 0)
  }
  wheelAngles(1, out)
  assert.ok(Math.abs((out[2] * 180) / Math.PI - STEERING.innerLock[1]) < 0.1, `axle 2's inner lock ${((out[2] * 180) / Math.PI).toFixed(2)}°`)
})

// ---- Drops -----------------------------------------------------------------------------------------------------------

for (const [height, attitude] of [[2, 'flat'], [2, 'side'], [1, 'nose'], [0.5, 'flat']] as const) {
  test(`drop from ${height} m, ${attitude}: bounce under 15 %, settles in 2 s, nothing deeper than 3 cm`, () => {
    const r = drop(height, attitude)
    assert.ok(r.bounce < 0.15, `bounce ${(100 * r.bounce).toFixed(1)} %`)
    assert.ok(r.settle < 2, `settles in ${r.settle.toFixed(2)} s`)
    assert.ok(r.deepest < 0.03, `deepest ${r.deepest.toFixed(3)} m`)
    assert.equal(r.rescues, 0)
  })
}

test('spinning in the air: no energy from nothing, whatever it spins about', () => {
  for (const spin of [[4, 0, 0], [0, 4, 0], [0, 0, 4], [5, -4, 5]] as const) for (const ballast of [0, 2]) {
    const r = spinInAir(spin, ballast)
    // The springs may give back a little of what they held (10 kJ at 8 rad/s); before, it grew by 6.5 times the limit.
    assert.ok(r.grew < 0.2 * r.limit, `spin ${spin}, ballast ${ballast}: grew ${(r.grew / 1000).toFixed(1)} kJ`)
  }
})

test('thrown down on any side: the ground gives back no more than it took (no energy from nothing)', () => {
  // The ten throws that lifted the truck 0.5 to 2.6 m from nothing before its masses pushed back on each other (task 13 phase 12),
  // the two worst since (of 240), and a few more.
  for (const seed of [164, 44, 182, 32, 14, 167, 119, 149, 35, 214, 216, 54, 0, 1, 2]) {
    const r = throwDown(seed)
    assert.ok(r.lift < 0.25, `throw ${seed}: gained enough to lift it ${r.lift.toFixed(2)} m`)
    assert.equal(r.rescues, 0)
  }
})

// ---- Leaf friction, the coupling ------------------------------------------------------------------------------------

test("leaf friction: the leaves hold within their give (little loss), take most on strokes of a few mm, fade as 1/X past it", () => {
  const c = new Chassis()
  const amps = [0.0005, 0.001, 0.002, 0.003, 0.004, 0.006, 0.01, 0.02, 0.05]
  const eq = leafDamping(c.preload[0], 1.5, amps)
  const peak = eq.indexOf(Math.max(...eq))
  assert.ok(amps[peak] > 0.002 && amps[peak] <= 0.01, `the most at ${amps[peak] * 1000} mm`)
  assert.ok(eq[0] < eq[peak] / 2, `at 0.5 mm (within the give) ${eq[0].toFixed(0)} N·s/m`)
  assert.ok(eq[8] < DAMPER_EQUIVALENT / 10, `at 50 mm ${eq[8].toFixed(0)} N·s/m`)
  // Coulomb friction past the give δ: W = 4 F (X − δ) a cycle, so c = 4 F (X − δ) / (π ω X²): 10 mm against 50 mm, 4.17 times.
  const ratio = (5 * (1 - 0.002 / 0.01)) / (1 - 0.002 / 0.05)
  assert.ok(Math.abs(eq[6] / eq[8] - ratio) < 0.3, `10 mm over 50 mm ${(eq[6] / eq[8]).toFixed(2)} against ${ratio.toFixed(2)}`)
})

test('3.12: a pull at the coupling slows the truck as the pull over its mass, and only moves load between the axles', () => {
  const r = pull(10000)
  assert.ok(pct(r.accel, r.expected) < 5, `${r.accel.toFixed(3)} m/s² against ${r.expected.toFixed(3)}`)
  const net = r.change.reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(net) < 20, `the axles' loads change by ${net.toFixed(1)} kg in all`)
  assert.equal(r.rescues, 0)
})

// ---- Solids: low ones are climbed, tall ones stop it ----------------------------------------------------------------

function pushedAt(solids: Solid[], seconds: number) {
  const g = flatGround(0, undefined, solids)
  const c = new Chassis()
  const rig = new FreeWheels(c)
  c.reset(g, 0, 0, NORTH)
  const e = rig.push(GEOMETRY.coupling, [0, 0, 0])
  const most = 0.25 * c.mass * G
  let deepest = 0
  rig.run(g, seconds, () => {
    e.force[2] = most * Math.max(0, Math.min(1, (1.2 - c.forwardSpeed) / 0.4))
    deepest = Math.max(deepest, c.deepest)
  })
  return { c, deepest }
}

test("a stump lower than the tyre's step is climbed by the wheel that meets it; a tall post stops the truck", () => {
  // Facing north, the truck's left wheels run at x = −1.025.
  const stump: Solid = { shape: 'cylinder', x: -1.025, y: AXLE_Z[0] + 5, radius: 0.26, z0: 0, z1: 0.4, low: true }
  const over = pushedAt([stump], 25)
  assert.ok(over.c.pos[1] > stump.y + 9, `got to ${over.c.pos[1].toFixed(1)} m`)
  assert.ok(over.deepest < 0.03 && over.c.rescues === 0)
  const post: Solid = { shape: 'cylinder', x: -1.025, y: AXLE_Z[0] + 5, radius: 0.15, z0: 0, z1: 1.5 }
  const stopped = pushedAt([post], 12)
  assert.ok(stopped.c.pos[1] < post.y, `stopped at ${stopped.c.pos[1].toFixed(1)} m`)
  assert.ok(Math.abs(stopped.c.forwardSpeed) < 0.05)
  assert.ok(stopped.deepest < 0.03 && stopped.c.rescues === 0)
})

test("the island's hull solids (task 10's rocks and props): a low one is climbed, a tall one stops the truck", () => {
  const y = AXLE_Z[0] + 5
  const rock = (r: number, top: number) =>
    hull([0, 1, 2, 3, 4, 5].map((k) => [-1.025 + r * Math.cos((k * Math.PI) / 3), y + r * Math.sin((k * Math.PI) / 3)]), 0, top)
  const over = pushedAt([rock(0.28, 0.35)], 25)
  assert.ok(over.c.pos[1] > y + 9, `got to ${over.c.pos[1].toFixed(1)} m`)
  assert.ok(over.deepest < 0.03 && over.c.rescues === 0)
  const stopped = pushedAt([rock(0.4, 1.5)], 12)
  assert.ok(stopped.c.pos[1] < y, `stopped at ${stopped.c.pos[1].toFixed(1)} m`)
  assert.ok(Math.abs(stopped.c.forwardSpeed) < 0.05)
  assert.ok(stopped.deepest < 0.03 && stopped.c.rescues === 0)
})

// ---- The same drive twice --------------------------------------------------------------------------------------------

test('the same drive gives the same state to the last bit; a snapshot put back goes on exactly as the original', () => {
  const g = flatGround(0)
  const rider = (c: Chassis) => {
    const rig = new FreeWheels(c)
    const e = rig.push(GEOMETRY.coupling, [0, 0, 0])
    rig.steer = 0.4
    // The push set before each step, from the state alone.
    return (seconds: number) => {
      for (let k = 0; k < seconds / BODY_STEP; k++) {
        e.force[2] = 20000 * Math.max(0, Math.min(1, (2 - c.forwardSpeed) / 0.4))
        rig.step(g)
      }
    }
  }
  const a = new Chassis(), b = new Chassis()
  a.reset(g, 0, 0, NORTH); b.reset(g, 0, 0, NORTH)
  const ra = rider(a), rb = rider(b)
  ra(2); rb(2)
  assert.deepEqual(a.snapshot(), b.snapshot())
  const kept = a.snapshot()
  ra(1)
  const c = new Chassis()
  c.reset(g, 0, 0, NORTH)
  c.restore(kept)
  rider(c)(1)
  assert.deepEqual(c.snapshot(), a.snapshot())
})

// ---- Contact points --------------------------------------------------------------------------------------------------

test('contactPoints.ts covers what blender/exportContacts.ts finds on model.glb, and every point lies on its part', () => {
  // The points were taken before the model was compressed. That moved its vertices by up to 0.1 mm and put its triangles in
  // another order, so another point may stand for the same cell: they are compared by place, not number by number.
  const set = contactPoints(), cell = CHASSIS.sampleSpacing * Math.sqrt(3)
  assert.deepEqual([...CONTACT_BODIES], set.bodies)
  assert.deepEqual([...CONTACT_PARTS], set.parts)
  set.points.forEach((found, b) => {
    const kept = CONTACT_POINTS[b], count = kept.length / 3
    assert.ok(Math.abs(found.length / 3 - count) <= 0.05 * count, `${set.bodies[b]}: ${count} points, the model has ${found.length / 3}`)
    for (let k = 0; k < found.length / 3; k++) {
      let near = Infinity
      for (let j = 0; j < count; j++) {
        if (CONTACT_PART_OF[b][j] === set.part[b][k]) near = Math.min(near, Math.hypot(...[0, 1, 2].map((c) => found[3 * k + c] - kept[3 * j + c])))
      }
      assert.ok(near <= cell, `${set.parts[set.part[b][k]]} at ${found.slice(3 * k, 3 * k + 3)}: no point within a cell's reach`)
    }
  })
  const meshes = readParts(fileURLToPath(new URL('../model.glb', import.meta.url)))
  const byName = new Map(meshes.map((m) => [m.name, m.triangles]))
  const origin = (body: string): number[] => {
    const a = /^axle(\d)$/.exec(body)
    if (a) return [0, TYRE.rollingRadius, AXLE_Z[Number(a[1]) - 1]]
    if (/^beam/.test(body)) return [0, CHASSIS.trunnionY, GEOMETRY.bogieZ]
    return [0, 0, 0]
  }
  let worst = 0
  CONTACT_POINTS.forEach((pts, b) => {
    const o = origin(CONTACT_BODIES[b])
    for (let k = 0; k < pts.length / 3; k++) {
      const t = byName.get(CONTACT_PARTS[CONTACT_PART_OF[b][k]])
      assert.ok(t, `no part ${CONTACT_PARTS[CONTACT_PART_OF[b][k]]}`)
      worst = Math.max(worst, distanceToMesh(t, pts[3 * k] + o[0], pts[3 * k + 1] + o[1], pts[3 * k + 2] + o[2]))
    }
  })
  assert.ok(worst < 0.0002, `furthest point ${(worst * 1000).toFixed(3)} mm off its part`)
})

// ---- The rock crawl --------------------------------------------------------------------------------------------------

test("the rock crawl's easy line, its first 30 m (the stump at 26 m): pushed through with nothing deeper than 3 cm", () => {
  const dir = fileURLToPath(new URL('../../aster-a1/world/export/', import.meta.url))
  const terrain = loadTerrainFromDir(dir)
  const r = crawl(terrain, truckLine(terrain, crawlLines(dir).easy).line, 30, 60, 0)
  assert.ok(r.reached >= 30, `reached ${r.reached.toFixed(1)} m`)
  assert.ok(r.deepest < 0.03, `deepest ${r.deepest.toFixed(3)} m`)
  assert.equal(r.rescues, 0)
})
