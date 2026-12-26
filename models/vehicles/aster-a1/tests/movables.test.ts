import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { BoxGeometry, Mesh, Vector3 } from 'three'
import { AWAKE, Movables, PLACE } from '../src/sim/movables.ts'
import { Replay } from '../src/sim/replay.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { WorldMovables } from '../src/scene/worldMovables.ts'
import { flatGround, movable, type Ground, type MovableSpec } from '@openteardown/drive/world/ground.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

// World revamp 6.6: cones and light props get knocked over. They never push back on the car.

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

/** A cone of the skid pad (skid_pad.py CONE). */
const cone = (x: number, y: number) => movable(x, y, 0, { height: 0.7, foot: 0.19, square: true, low: 0.14, top: 0.03, mass: 3 })
const withThings = (movables: MovableSpec[]): Ground => ({ ...flatGround(0), movables })
/** How far thing i leans, degrees. */
const lean = (m: Movables, i = 0) => {
  const [, x, y] = m.place.subarray(i * PLACE + 3)
  return (Math.acos(Math.max(-1, 1 - 2 * (x * x + y * y))) * 180) / Math.PI
}
function coast(things: MovableSpec[], kmh: number, seconds: number, each?: (sim: TestDrive) => void) {
  const sim = new TestDrive(geometry, withThings(things), { heading: 0 })
  sim.setSpeed(kmh / 3.6)
  for (let t = 0; t < seconds * 1000; t++) {
    sim.advance(0.001)
    each?.(sim)
  }
  return sim
}

test('movable things: a cone hit by the bumper is thrown over, slides and comes to rest lying on the ground', (t) => {
  for (const kmh of [10, 25, 50, 90]) {
    const sim = coast([cone(5, 0.7)], kmh, 8, ({ movables: m }) => {
      assert.ok(m.place.every(Number.isFinite))
      // Never through the ground, never sent flying.
      assert.ok(m.place[2] > -0.05 && m.place[2] < 0.8, `${kmh} km/h: foot ${m.place[2].toFixed(2)} m up`)
    })
    const m = sim.movables, [x, y, z] = m.place
    assert.ok(m.moved[0] === 1 && m.hits === 1 && m.awake === 0, `${kmh} km/h: moved ${m.moved[0]}, awake ${m.awake}`)
    assert.ok(lean(m) > 80 && lean(m) < 120, `${kmh} km/h: leans ${lean(m).toFixed(0)} degrees`)
    assert.ok(z > 0.1 && z < 0.25, `lying on its edge: ${z.toFixed(2)} m`)
    t.diagnostic(`${kmh} km/h: ends ${(x - 5).toFixed(1)} m further on, ${(y - 0.7).toFixed(1)} m to the side, leaning ${lean(m).toFixed(0)} degrees`)
  }
})

test('movable things: the car drives exactly as if they were not there', () => {
  const things = Array.from({ length: 6 }, (_, k) => cone(5 + 2 * k, 0.3 * (k - 2)))
  const a = coast(things, 40, 3).frame, b = coast([], 40, 3).frame
  assert.deepEqual([...a.position, ...a.quaternion, ...a.travel], [...b.position, ...b.quaternion, ...b.travel])
})

test('movable things: one that is not touched does not move, at most 16 move at once, and a reset stands them all up again', () => {
  const far = coast([cone(5, 1.4)], 40, 2).movables
  assert.ok(far.hits === 0 && far.awake === 0)
  assert.deepEqual([...far.place], [...far.home])

  let most = 0
  const sim = coast(Array.from({ length: 40 }, (_, k) => cone(4 + 0.4 * Math.floor(k / 4), -0.6 + 0.4 * (k % 4))), 60, 3, (s) => {
    most = Math.max(most, s.movables.awake)
  })
  assert.equal(most, AWAKE)
  assert.ok(sim.movables.hits > 30, `${sim.movables.hits} hit`)
  sim.reset(0, 0, 0)
  assert.ok(sim.movables.awake === 0 && sim.movables.moved.every((n) => n === 0))
  assert.deepEqual([...sim.movables.place], [...sim.movables.home])
})

test('movable things: the island has its 26 cones and 2 photocell stands, standing on the ground', () => {
  const terrain = loadTerrainFromDir(process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url)))
  assert.equal(terrain.movables.length, 28)
  for (const s of terrain.movables) assert.ok(Math.abs(terrain.height(s.x, s.y) - s.z) < 0.01, `${s.x}, ${s.y}`)
})

test('movable things: a replay shows them as they were', () => {
  const sim = new TestDrive(geometry, withThings([cone(5, 0.7)]), { heading: 0 })
  const rec = new Replay(), car = { x: 0, y: 0, z: 0, heading: 0, lift: 0 }, out = new Float64Array(PLACE)
  sim.setSpeed(10)
  const seen: number[][] = []
  for (let i = 0; i < 360; i++) {
    sim.update(1 / 120)
    rec.record(sim.frame, car, sim.movables)
    seen.push([sim.frame.time, ...sim.movables.place])
  }
  assert.equal(sim.movables.hits, 1)
  for (const [time, ...place] of seen) {
    assert.ok(rec.samplePlaces(time, out))
    for (let k = 0; k < PLACE; k++) assert.ok(Math.abs(out[k] - place[k]) < 0.02, `at ${time.toFixed(2)} s: ${out[k]} for ${place[k]}`)
  }
})

test('movable things: the drawn ones move with them, in place in the merged mesh, and nothing else in it does', () => {
  const spec = movable(30, 20, 4, { height: 0.7, foot: 0.19, square: true, low: 0.14, top: 0.03, mass: 3 })
  // A cone-sized box on its place (glTF axes: x, up, -y), and 1 m away another.
  const g = new BoxGeometry(0.3, 0.7, 0.3).translate(30, 4.35, -20)
  const other = new BoxGeometry(0.3, 0.7, 0.3).translate(31, 4.35, -20)
  const n = g.getAttribute('position').count
  const both = g.clone()
  for (const name of ['position', 'normal'] as const) {
    const a = both.getAttribute(name)
    const joined = new Float32Array(2 * n * 3)
    joined.set(a.array)
    joined.set(other.getAttribute(name).array, n * 3)
    both.setAttribute(name, new (a.constructor as typeof import('three').BufferAttribute)(joined, 3))
  }
  const mesh = new Mesh(both)
  const drawn = new WorldMovables([spec], [mesh])
  assert.deepEqual(drawn.found, [n])
  const at = both.getAttribute('position'), before = Float32Array.from(at.array)
  // Tipped over eastwards (a quarter turn about the build's north, y) and 2 m to the north.
  const r = Math.SQRT1_2
  drawn.update([30, 22, 4, r, 0, r, 0])
  let top = new Vector3(-1e9, 0, 0)
  for (let k = 0; k < n; k++) if (at.getX(k) > top.x) top = new Vector3().fromBufferAttribute(at, k)
  assert.ok(Math.abs(top.x - 30.7) < 1e-4 && Math.abs(top.z + 22) < 0.16, `its top is at ${top.toArray().map((q) => q.toFixed(2))}`)
  assert.deepEqual([...at.array.subarray(n * 3)], [...before.subarray(n * 3)])
  drawn.update([30, 20, 4, 1, 0, 0, 0])
  for (let k = 0; k < before.length; k++) assert.ok(Math.abs(at.array[k] - before[k]) < 1e-5)
})
