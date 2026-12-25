/**
 * Task 13 phase 2: the V6. Its crank table (src/sim/crank.ts): the swept volume, the firing order and gaps, each piston at its
 * top when it fires; the engine's crank angle, turning at the crank's speed and felt by nothing. And its room (spec.ts
 * ENGINE_LAYOUT.envelope), blocked out in boxes before phase 3 draws it: clear of the exported model's rails, front axle and
 * steering whatever the axles and the steering do, with what must move aside for it, and the shape the cab's tunnel needs, named.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Matrix4, Mesh, Object3D, Vector3 } from 'three'
import { flatGround } from '@openteardown/drive/world/ground.ts'
import { TruckPoser } from '../src/scene/truckPose.ts'
import { CRANK_RADIUS, CYCLE, CYLINDERS, phaseOf, pinX, pinY, pistonPin, rodLean } from '../src/sim/crank.ts'
import { wheelAngles } from '../src/sim/steering.ts'
import { Truck } from '../src/sim/truck.ts'
import { ENGINE, ENGINE_LAYOUT, PARTS } from '../src/spec.ts'
import { readGlb, sceneOf, trianglesOf } from './helpers/modelFile.ts'

const DEG = 180 / Math.PI

test('the V6 sweeps 12.8 l and fires 1-4-2-5-3-6, 90° and 150° apart in turn', () => {
  const swept = ENGINE.cylinders * (Math.PI / 4) * ENGINE.bore ** 2 * ENGINE.stroke
  assert.ok(Math.abs(swept / ENGINE.displacement - 1) < 0.002, `${(swept * 1000).toFixed(2)} l`)
  const byAngle = [...CYLINDERS].sort((a, b) => a.fires - b.fires)
  assert.deepEqual(byAngle.map((c) => c.number), ENGINE.firingOrder)
  const at = byAngle.map((c) => Math.round(c.fires * DEG * 1e6) / 1e6)
  assert.deepEqual(at, [0, 90, 240, 330, 480, 570])
  assert.deepEqual(at.map((a, k) => (k < 5 ? at[k + 1] : 720) - a), [90, 150, 90, 150, 90, 150])
  // Three on each bank, two on each throw, the throws 120° apart.
  for (const bank of [-1, 1]) assert.equal(CYLINDERS.filter((c) => c.bank === bank).length, 3)
  for (const k of [0, 1, 2]) assert.deepEqual(CYLINDERS.filter((c) => c.throw === k).map((c) => c.number), [k + 1, k + 4])
  const spread = ENGINE.throws.map((a) => ((a % 360) + 360) % 360).sort((a, b) => a - b)
  assert.deepEqual([spread[1] - spread[0], spread[2] - spread[1]], [120, 120])
})

test('each piston stands where its crank pin and rod put it, at its top when it fires', () => {
  for (const c of CYLINDERS) {
    assert.ok(Math.abs(pistonPin(c, c.fires) - (CRANK_RADIUS + ENGINE.rod)) < 1e-12, `cylinder ${c.number} at its top`)
    assert.ok(Math.abs(phaseOf(c, c.fires)) < 1e-9)
    let most = 0, least = 1
    for (let k = 0; k < 720; k++) {
      const crank = (k * CYCLE) / 720, h = pistonPin(c, crank)
      most = Math.max(most, h); least = Math.min(least, h)
      // The rod is as long as it is, from the crank pin to the piston pin on the cylinder's line, and leans as it says.
      const px = h * Math.sin(c.lean), py = h * Math.cos(c.lean), x = pinX(c.throw, crank), y = pinY(c.throw, crank)
      assert.ok(Math.abs(Math.hypot(px - x, py - y) - ENGINE.rod) < 1e-12)
      assert.ok(Math.abs((x * Math.cos(c.lean) - y * Math.sin(c.lean)) / ENGINE.rod - Math.sin(rodLean(c, crank))) < 1e-12)
    }
    assert.ok(Math.abs(most - least - ENGINE.stroke) < 1e-6, `${most - least}`)
  }
})

test("the crank's angle turns with the engine, wraps every two turns, and comes back with a snapshot", () => {
  const truck = new Truck(), ground = flatGround(0)
  truck.reset(ground, 0, 2, 0, { gear: 0, running: true, parked: true })
  let turned = 0, last = truck.engine.crank
  const from = truck.time
  for (let k = 0; k < 1000; k++) {
    truck.step(ground)
    const now = truck.engine.crank
    assert.ok(now >= 0 && now < CYCLE)
    turned += (now - last + CYCLE) % CYCLE
    last = now
  }
  const turns = turned / (2 * Math.PI), seconds = truck.time - from
  assert.ok(Math.abs(turns - (seconds * ENGINE.idleRpm) / 60) < 0.05, `${turns} turns in ${seconds} s at idle`)
  const kept = Float64Array.from(truck.buffer)
  for (let k = 0; k < 50; k++) truck.step(ground)
  assert.notEqual(truck.engine.crank, last)
  truck.buffer.set(kept)
  assert.equal(truck.engine.crank, last)
})

// ---- Its room in the truck -------------------------------------------------------------------------------------------

interface Box { name: string; toBox: Matrix4; half: Vector3 }
/** The envelope's boxes in the truck's frame: a bank's leans 45° to its side, its "across" away from the other bank. */
const boxes: Box[] = ENGINE_LAYOUT.envelope.map(({ name, bank, at, size }) => {
  const lean = (bank * ENGINE.bankAngle) / 2 / DEG, side = bank || 1
  const across = new Vector3(side * Math.cos(lean), -side * Math.sin(lean), 0), up = new Vector3(Math.sin(lean), Math.cos(lean), 0)
  const centre = new Vector3(0, ENGINE_LAYOUT.crankY, at[2]).addScaledVector(across, at[0]).addScaledVector(up, at[1])
  // (A left bank's axes are a mirror image of a right one's; a box does not mind.)
  const m = new Matrix4().makeBasis(across, up, new Vector3(0, 0, 1)).setPosition(centre)
  return { name, toBox: m.invert(), half: new Vector3(size[0] / 2, size[1] / 2, size[2] / 2) }
})

/** Whether a triangle (in the box's own axes) reaches into a box of half extents `h`: the separating axis test. */
function hits(t: Vector3[], h: Vector3) {
  const edges = [t[1].clone().sub(t[0]), t[2].clone().sub(t[1]), t[0].clone().sub(t[2])]
  const units = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]
  const axes = [...units, edges[0].clone().cross(edges[1]), ...units.flatMap((u) => edges.map((e) => u.clone().cross(e)))]
  for (const a of axes) {
    if (a.lengthSq() < 1e-18) continue
    const p = t.map((v) => v.dot(a)), r = h.x * Math.abs(a.x) + h.y * Math.abs(a.y) + h.z * Math.abs(a.z)
    if (Math.min(...p) > r || Math.max(...p) < -r) return false
  }
  return true
}

const file = readGlb('model.glb')
const triangles = new Map<string, Vector3[]>()
/** The boxes, grown by `gap`, that a mesh reaches into, as it now stands. */
function reaches(mesh: Object3D, gap: number) {
  let tri = triangles.get(mesh.name)
  if (!tri) triangles.set(mesh.name, (tri = trianglesOf(file, mesh.name)))
  const found: string[] = []
  const m = new Matrix4(), low = new Vector3(), high = new Vector3()
  for (const b of boxes) {
    m.multiplyMatrices(b.toBox, mesh.matrixWorld)
    const half = b.half.clone().addScalar(gap)
    const at = tri.map((v) => v.clone().applyMatrix4(m))
    for (let k = 0; k < at.length; k += 3) {
      const t = [at[k], at[k + 1], at[k + 2]]
      low.copy(t[0]).min(t[1]).min(t[2]); high.copy(t[0]).max(t[1]).max(t[2])
      if (low.x > half.x || low.y > half.y || low.z > half.z || high.x < -half.x || high.y < -half.y || high.z < -half.z) continue
      if (hits(t, half)) { found.push(b.name); break }
    }
  }
  return found
}
/** The drawn meshes under the nodes whose names match. */
function meshesOf(root: Object3D, which: RegExp) {
  const out: Object3D[] = []
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    for (let p: Object3D | null = o; p; p = p.parent) if (which.test(p.name)) { out.push(o); return }
  })
  return out
}

test('the V6 clears the rails, the front axle and the steering by 1 cm, whatever they do', () => {
  const root = sceneOf(file.gltf), poser = new TruckPoser(root), truck = new Truck()
  truck.reset(flatGround(0), 0, 2, 0, { gear: 0, running: true, parked: true })
  const steerAngle = new Float64Array(8), axles = { heave: new Float64Array(4), roll: new Float64Array(4) }
  const stand = Object.create(truck, { chassis: { value: Object.create(truck.chassis, { steerAngle: { value: steerAngle }, axles: { value: axles } }) } }) as Truck
  const fixed = meshesOf(root, /^(Rail_[LR]|SteeringBox|RelayBracket|Spring_[12][LR]|SpringHangers_[12][LR]|RockerBracket_[LR])$/)
  const moving = meshesOf(root, /^(Axle_[12]|PitmanArm|RelayLever|RelayLink|DragLink_[12]|Rocker_[LR])$/)
  assert.ok(fixed.length >= 10 && moving.length >= 20, `${fixed.length} and ${moving.length} meshes`)
  const bad = new Set<string>()
  for (const o of fixed) for (const b of reaches(o, 0.01)) bad.add(`${o.name} and the ${b}`)
  // Bump and rebound are the drawn springs' ends (0.15 m up, 0.12 m down at the front), then each twisted.
  for (const [h1, r1, h2, r2] of [[0, 0, 0, 0], [0.15, 0, 0.15, 0], [-0.12, 0, -0.12, 0], [0.03, 0.14, 0.03, -0.14], [0.03, -0.14, 0.03, 0.14]]) {
    for (const sigma of [-1, -0.5, 0, 0.5, 1]) {
      wheelAngles(sigma, steerAngle)
      axles.heave[0] = h1; axles.roll[0] = r1; axles.heave[1] = h2; axles.roll[1] = r2
      poser.pose(stand, 0, 0)
      root.updateMatrixWorld(true)
      for (const o of moving) for (const b of reaches(o, 0.01)) bad.add(`${o.name} and the ${b}, axles ${h1} ${r1} ${h2} ${r2}, steering ${sigma}`)
    }
  }
  assert.deepEqual([...bad], [])
})

test("what the V6 meets of the rest of the truck is the pipes that join it, and what phase 7 draws again", () => {
  const root = sceneOf(file.gltf)
  const met = new Map<string, string[]>()
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return
    for (let p: Object3D | null = o; p; p = p.parent) if (p.name === 'Engine') return // its own parts
    const b = reaches(o, 0)
    if (b.length) met.set(o.name, b)
  })
  // The cab: its floor behind the seats and the tunnel's sides, for the two heads. The tunnel wants 0.52 m each side of the
  // middle up to a height of 1.69 m, from the cab's back wall (Z 2.39) to Z 2.60; ahead of that today's is wide enough. And
  // the spare wheel's carrier behind it.
  const joins = ['AirCleaner', 'CoolingPack', 'ExhaustPipe'], phase7 = ['CabInterior', 'CabShell', 'SpareCarrier']
  assert.deepEqual([...met.keys()].sort(), [...joins, ...phase7].sort())
})

test('its centre is within 5 cm of where the mass table has the engine, so the table stays', () => {
  const total = ENGINE_LAYOUT.envelope.reduce((s, b) => s + b.mass, 0)
  const z = ENGINE_LAYOUT.envelope.reduce((s, b) => s + b.mass * b.at[2], 0) / total
  const engine = PARTS.find((p) => p.name.startsWith('engine'))!
  assert.ok(total <= engine.mass, `${total} kg`)
  assert.ok(Math.abs(z - engine.pos[2]) < 0.05, `${z.toFixed(3)} m`)
})
