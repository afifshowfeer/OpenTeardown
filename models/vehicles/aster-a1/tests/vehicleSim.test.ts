import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { poseQuaternion, stopForce, UNDERBODY, VEHICLE, vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { RATES } from '../src/sim/suspension.ts'
import { ASPHALT, flatGround, type Ground, type Solid } from '@openteardown/drive/world/ground.ts'

interface GltfNode {
  name: string
  extras?: Record<string, unknown>
  children?: number[]
  mesh?: number
  matrix?: number[]
  translation?: number[]
  rotation?: number[]
  scale?: number[]
}
const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const gltf = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12)))
const nodes: GltfNode[] = gltf.nodes
/** The vehicle's geometry, read from model.glb's node extras as a rig reads it from the loaded model. */
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const NORTH = Math.PI / 2

/** Plain ground from a height function. */
const ground = (height: (x: number, y: number) => number, solids: Solid[] = [], sea = (_x: number, _y: number) => false): Ground =>
  ({ height, surface: () => ASPHALT, inSea: sea, solidsNear: () => solids })

/** A pothole under the left wheels of a car driving north from y = 0: rim from y0 to y0 + length, walls at `wall`°. */
function pothole(y0: number, length: number, depth: number, wall: number) {
  const k = Math.tan((wall * Math.PI) / 180)
  const [x0, x1] = [-1.15, -0.4] // the car's left wheels are at x = −0.765 when it faces north
  return ground((x, y) => {
    const inside = Math.min(y - y0, y0 + length - y, x - x0, x1 - x)
    return inside <= 0 ? 0 : -Math.min(depth, inside * k)
  })
}

/** World-space bounding box of a node and everything under it, from the accessors' bounds. */
function bounds(name: string) {
  const parent = new Map<number, number>()
  nodes.forEach((n, i) => n.children?.forEach((c) => parent.set(c, i)))
  const local = (n: GltfNode) => {
    if (n.matrix) return n.matrix
    const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1]
    const t = n.translation ?? [0, 0, 0]
    const s = n.scale ?? [1, 1, 1]
    return [
      (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
      2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
      2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
      t[0], t[1], t[2], 1,
    ]
  }
  const mul = (a: number[], b: number[]) => {
    const r = new Array(16).fill(0)
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) r[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]
    return r
  }
  const world = (i: number) => {
    let m = local(nodes[i])
    for (let p = parent.get(i); p !== undefined; p = parent.get(p)) m = mul(local(nodes[p]), m)
    return m
  }
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  const visit = (i: number) => {
    const n = nodes[i]
    if (n.mesh !== undefined) {
      const m = world(i)
      for (const prim of gltf.meshes[n.mesh].primitives) {
        const a = gltf.accessors[prim.attributes.POSITION]
        for (let c = 0; c < 8; c++) {
          const p = [c & 1 ? a.max[0] : a.min[0], c & 2 ? a.max[1] : a.min[1], c & 4 ? a.max[2] : a.min[2]]
          for (let r = 0; r < 3; r++) {
            const w = m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]
            min[r] = Math.min(min[r], w)
            max[r] = Math.max(max[r], w)
          }
        }
      }
    }
    n.children?.forEach(visit)
  }
  visit(nodes.findIndex((n) => n.name === name))
  return { min, max }
}

test('the vehicle reads its geometry from the model: suspension, steering, gearbox', () => {
  assert.equal(geometry.susp.travel.bump, 0.06)
  assert.equal(geometry.susp.travel.rebound, 0.075)
  assert.equal(geometry.steering.wheelbase, 2.55)
  assert.deepEqual(geometry.gearbox?.gearRatios, [3.42, 1.95, 1.28, 0.95, 0.76])
  assert.equal(geometry.underbody.length, 6)
})

test('the underbody points sit under the sump, gearbox, rear beam and sills of model.glb', () => {
  const tray = bounds('Body_Undertray')
  const sump = bounds('Eng_OilPan')
  const gearbox = bounds('Trans_GearCase')
  const beam = bounds('Susp_RearCrossBeam')
  const sills = bounds('Body_Sills')
  const at = (name: string) => UNDERBODY.find((u) => u.name === name)!.point
  const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 0.002, `${what}: ${a} vs ${b.toFixed(3)}`)
  // The undertray covers the sump and the gearbox: what touches first is the tray beneath them.
  for (const [name, part] of [['sump', sump], ['gearbox', gearbox]] as const) {
    const p = at(name)
    near(p[0], (part.min[0] + part.max[0]) / 2, `${name} x`)
    near(p[2], (part.min[2] + part.max[2]) / 2, `${name} z`)
    near(p[1], tray.min[1], `${name} y`)
    assert.ok(p[0] > tray.min[0] && p[0] < tray.max[0] && p[2] > tray.min[2] && p[2] < tray.max[2], `${name} is over the tray`)
  }
  for (const name of ['rear beam left', 'rear beam right']) {
    const p = at(name)
    near(p[1], beam.min[1], `${name} y`)
    near(p[2], (beam.min[2] + beam.max[2]) / 2, `${name} z`)
    assert.ok(Math.abs(p[0]) < beam.max[0])
  }
  for (const name of ['left sill', 'right sill']) {
    const p = at(name)
    near(p[1], sills.min[1], `${name} y`)
    near(p[2], (sills.min[2] + sills.max[2]) / 2, `${name} z`)
    assert.ok(Math.abs(p[0]) < sills.max[0])
  }
})

test('standing on the flat, the static loads are section 4.1\'s, and the Suspension view\'s (RATES.load) within 2 %', () => {
  const car = new TestDrive(geometry, flatGround())
  car.advance(3)
  const [fl, fr, rl, rr] = car.frame.load
  const front = (VEHICLE.mass * 9.81 * VEHICLE.frontShare) / 2
  const rear = (VEHICLE.mass * 9.81 * (1 - VEHICLE.frontShare)) / 2
  for (const [load, want, what] of [[fl, front, 'FL'], [fr, front, 'FR'], [rl, rear, 'RL'], [rr, rear, 'RR']] as const) {
    assert.ok(Math.abs(load / want - 1) < 0.02, `${what}: ${load.toFixed(0)} N, 4.1 gives ${want.toFixed(0)} N`)
  }
  assert.ok(Math.abs(fl / RATES.load.front - 1) < 0.02, `front ${fl.toFixed(0)} N, RATES.load.front ${RATES.load.front} N`)
  assert.ok(Math.abs(rl / RATES.load.rear - 1) < 0.02, `rear ${rl.toFixed(0)} N, RATES.load.rear ${RATES.load.rear} N`)
  for (const t of car.frame.travel) assert.ok(Math.abs(t) < 0.001, 'standing at its ride height')
})

test('body bounce on the flat: 1.3-1.6 Hz', () => {
  for (const damping of [0, 1]) {
    const car = new TestDrive(geometry, flatGround(), { damping })
    car.advance(2)
    const z0 = car.vehicle.pos[2]
    car.vehicle.pos[2] -= 0.03
    const ups: number[] = []
    let prev = -1
    for (let i = 0; i < 4000; i++) {
      car.advance(0.001)
      const d = car.vehicle.pos[2] - z0
      if (prev < 0 && d >= 0) ups.push(car.time)
      prev = d
    }
    const f = 1 / (ups[1] - ups[0])
    if (damping === 0) assert.ok(f > 1.3 && f < 1.6, `undamped ride frequency ${f.toFixed(2)} Hz`)
    else assert.ok(f > 1.2 && f < 1.6, `damped ${f.toFixed(2)} Hz`)
  }
})

test('a 10 cm pothole hits the front bump stop at 15 km/h and at 40 km/h (TEST_DRIVE 3.2)', () => {
  for (const length of [1.2, 1.4]) {
    for (const kmh of [15, 40]) {
      const car = new TestDrive(geometry, pothole(5, length, 0.1, 48), { heading: NORTH })
      car.advance(0.5)
      car.setSpeed(kmh / 3.6)
      let maxTravel = 0
      const hits: number[] = []
      for (let s = 0; s < 12 / (kmh / 3.6); s += 0.01) {
        car.update(0.01)
        maxTravel = Math.max(maxTravel, car.frame.travel[0])
        for (const e of car.frame.events) if (e.kind === 'bumpStop') hits.push(e.index)
      }
      assert.ok(hits.includes(0), `${length} m at ${kmh} km/h: FL travel reached ${(maxTravel * 1000).toFixed(0)} mm`)
      assert.ok(!hits.includes(1), 'the right wheel missed the hole')
    }
  }
})

test('a wall stops the car without bouncing it back', () => {
  const wall: Solid = { shape: 'box', centre: [0, 12, 1], size: [6, 0.5, 2], yaw: 0 }
  const car = new TestDrive(geometry, flatGround(0, ASPHALT, [wall]), { heading: NORTH })
  car.advance(0.3)
  car.setSpeed(20 / 3.6)
  let back = 0
  let front = 0
  let hit = false
  for (let s = 0; s < 4; s += 0.01) {
    car.update(0.01)
    back = Math.min(back, car.frame.velocity[1])
    front = Math.max(front, car.frame.position[1] + 2.05)
    hit ||= car.frame.events.some((e) => e.kind === 'solid')
  }
  assert.ok(hit, 'the impact is an event')
  assert.ok(front < 11.75 + 0.1 && front > 11.6, `the bumper stopped at y ${front.toFixed(2)} (wall face 11.75)`)
  assert.ok(back > -0.15, `rebound ${(-back).toFixed(2)} m/s from 5.6 m/s`)
  // Same wall as a polyline, thin: the car still cannot pass.
  const thin: Solid = { shape: 'wall', points: [[-5, 12, 0], [5, 12, 0]], height: 1.2, thickness: 0.2 }
  const other = new TestDrive(geometry, flatGround(0, ASPHALT, [thin]), { heading: NORTH })
  other.setSpeed(40 / 3.6)
  other.advance(4)
  assert.ok(other.frame.position[1] + 2.05 < 12, `stopped at ${(other.frame.position[1] + 2.05).toFixed(2)}`)
})

test('tipped past 60° for a second, the car is put back on its wheels', () => {
  const car = new TestDrive(geometry, flatGround(), { heading: NORTH })
  poseQuaternion(car.vehicle.q, NORTH, 0, 1.7)
  car.vehicle.pos[2] = 1
  const kinds: string[] = []
  for (let s = 0; s < 4; s += 0.05) {
    car.update(0.05)
    for (const e of car.frame.events) kinds.push(e.kind)
  }
  assert.ok(kinds.includes('righted'))
  assert.ok(car.vehicle.tilt < 0.05, `tilt ${car.vehicle.tilt}`)
  for (const load of car.frame.load) assert.ok(load > 1500, 'all four wheels on the ground')
})

test('the sea is a hard edge: the car is put back where it was, at rest', () => {
  const car = new TestDrive(geometry, ground(() => 0, [], (_x, y) => y > 30), { heading: NORTH })
  car.setSpeed(15)
  let sea = false
  for (let s = 0; s < 4 && !sea; s += 0.01) {
    car.update(0.01)
    sea = car.frame.events.some((e) => e.kind === 'sea')
  }
  assert.ok(sea)
  assert.ok(car.frame.position[1] < 30 && Math.abs(car.frame.speed) < 0.01, `back at y ${car.frame.position[1].toFixed(1)}, ${car.frame.speed.toFixed(3)} m/s`)
})

test('a hump under the floor grounds the underbody, and it slides on with friction', () => {
  // A 22 cm ridge across the road, 1.5 m long, between the wheel tracks.
  const ridge = ground((x, y) => (Math.abs(x) < 0.45 && y > 4 && y < 5.5 ? 0.22 * Math.sin(((y - 4) / 1.5) * Math.PI) : 0))
  const car = new TestDrive(geometry, ridge, { heading: NORTH })
  car.setSpeed(3)
  const touched = new Set<number>()
  for (let s = 0; s < 3; s += 0.01) {
    car.update(0.01)
    for (const e of car.frame.events) if (e.kind === 'underbody') touched.add(e.index)
  }
  // The sump, or since phase 8B the undertray round it, which reaches the ridge's top a few centimetres sooner.
  const names = [...touched].map((i) => car.vehicle.points[i].name)
  assert.ok(names.includes('sump') || names.includes('front underside'), `touched: ${names.join(', ')}`)
})

test('the bump stops start soft and stiffen fast', () => {
  assert.equal(stopForce(0), 0)
  const k = (p: number) => (stopForce(p + 1e-6) - stopForce(p - 1e-6)) / 2e-6
  assert.ok(Math.abs(k(0.005) - 40_000) < 100)
  assert.ok(Math.abs(k(0.015) - 400_000) < 1000)
  assert.ok(k(0.001) < 10_000)
})
