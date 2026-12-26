import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { TestDrive } from '../src/sim/testDrive.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { ASPHALT, type Ground, type Solid } from '@openteardown/drive/world/ground.ts'
import { LOW, solidHeight, type LowThing } from '@openteardown/drive/world/lowThings.ts'
import { createTerrain, type Terrain } from '@openteardown/drive/world/terrain.ts'
import { readTerrainData } from '@openteardown/drive/world/terrainNode.ts'
import type { TerrainData } from '@openteardown/drive/world/terrainTypes.ts'

// World revamp 6.4: stones, logs and stumps under 0.45 m are ground a wheel climbs (wb/low_things.py); larger ones are
// solids with their own rounded shape.

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const skip = existsSync(join(EXPORT, 'scatter.json')) ? false : `no world export at ${EXPORT}`

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

let cached: { data: TerrainData; T: Terrain; bare: Terrain } | null = null
/** The island with its scatter, and without. */
function world() {
  if (!cached) {
    const data = readTerrainData(EXPORT)
    cached = { data, T: createTerrain(data), bare: createTerrain({ ...data, scatter: null }) }
  }
  return cached
}

test('low things: what the tyre climbs is what is drawn, within 1 cm up or, on their steep sides, 1.5 cm across', { skip }, (t) => {
  const { T } = world()
  const probes: { x: number; y: number; z: number; object: string }[] = JSON.parse(readFileSync(join(EXPORT, 'probes.json'), 'utf8')).low_things
  const worst: Record<string, number> = {}, steep: Record<string, number> = {}, off: string[] = [], n: Record<string, number> = {}
  for (const p of probes) {
    n[p.object] = (n[p.object] ?? 0) + 1
    const e = Math.abs(T.height(p.x, p.y) - p.z)
    if (e <= 0.01) { worst[p.object] = Math.max(worst[p.object] ?? 0, e); continue }
    steep[p.object] = (steep[p.object] ?? 0) + 1
    let lo = Infinity, hi = -Infinity
    for (let a = 0; a < 6.28; a += Math.PI / 8) {
      for (const r of [0.005, 0.01, 0.015]) {
        const z = T.height(p.x + r * Math.cos(a), p.y + r * Math.sin(a))
        lo = Math.min(lo, z)
        hi = Math.max(hi, z)
      }
    }
    if (p.z < lo - 0.01 || p.z > hi + 0.01) off.push(`${p.object} at (${p.x}, ${p.y}): drawn ${p.z}, felt ${lo.toFixed(3)} to ${hi.toFixed(3)} within 1.5 cm`)
  }
  // Twigs and edges thinner than the 2 cm grid: one point in a hundred at most.
  for (const o of off) t.diagnostic(o)
  assert.ok(off.length <= probes.length / 100, `${off.length} of ${probes.length}: ${off.slice(0, 5).join('; ')}`)
  for (const k of Object.keys(n)) {
    t.diagnostic(`${k}: ${n[k]} points, at most ${(1000 * worst[k]).toFixed(1)} mm, ${steep[k] ?? 0} on steep sides`)
    assert.ok((steep[k] ?? 0) < 0.2 * n[k], 'the smaller part (a log is narrow, its sides upright)')
  }
  assert.deepEqual(Object.keys(n).sort(), ['Scatter_driftwood', 'Scatter_rock_s', 'Scatter_stump'])
})

test('low things: everything under 0.45 m is ground and no solid, everything larger solid (its pieces fitted to the model)', { skip }, (t) => {
  const { data, T, bare } = world()
  let low = 0, high = 0, rocks = 0
  for (const [name, kind] of Object.entries(data.scatter!.kinds)) {
    if (!kind.solid) continue
    // Task 10 phase 2: a kind fitted to its model as hull pieces is that many solids a placement.
    const each = kind.fit?.shape === 'hull' ? kind.fit.pieces.length : 1
    for (const [x, y, , , scale] of kind.placements) {
      const ground: boolean = solidHeight(kind.solid, scale) < LOW
      const here = T.lowThings.some((k) => k.x === x && k.y === y)
      assert.equal(here, ground, `${name} at (${x}, ${y})`)
      if (ground) low++
      else {
        high += each
        if (/rock|outcrop/.test(name)) rocks++
      }
    }
  }
  assert.equal(T.solids.length, bare.solids.length + high)
  // And the sights' climbable tops (task 10 phase 3), one low thing each.
  assert.equal(T.lowThings.length, low + T.topBoxes.length)
  t.diagnostic(`${low} low things to climb, ${high} scatter solids, ${rocks} rocks among them`)
  assert.ok(low > 2000 && rocks > 1000)
})

/** A stone on nearly level, clear land: rising at least `least` above it, the nearest such to the yard. */
function stone(least: number, most = 0.25): { k: LowThing; high: number } {
  const { T, bare } = world()
  let best: { k: LowThing; high: number } | null = null, near = Infinity
  for (const k of T.lowThings) {
    const d = Math.hypot(k.x, k.y + 60)
    if (d >= near) continue
    const high = T.height(k.x, k.y) - bare.height(k.x, k.y)
    let flat = high >= least && high < most && T.solidsNear(k.x, k.y, 9).length === 0
    const z = bare.height(k.x, k.y)
    for (let a = 0; flat && a < 6.28; a += 0.5) {
      for (const r of [2, 4, 6]) {
        const x = k.x + r * Math.cos(a), y = k.y + r * Math.sin(a)
        if (Math.abs(bare.height(x, y) - z) > 0.12 * r || T.height(x, y) - bare.height(x, y) > 0.02) { flat = false; break }
      }
    }
    if (flat) { best = { k, high }; near = d }
  }
  assert.ok(best, 'a stone to drive over')
  return best!
}

/** Drives over the stone with its middle `aside` metres left of the car's: the most load on a tyre, and whether the floor touched. */
function over(ground: Ground, k: LowThing, aside: number, kmh: number) {
  const car = new TestDrive(geometry, ground, { heading: 0 })
  car.reset(k.x - 5, k.y - aside, 0)
  car.setSpeed(kmh / 3.6)
  let load = 0, floor = 0
  for (let ms = 0; ms < (8 / (kmh / 3.6)) * 1000; ms++) {
    car.advance(0.001)
    load = Math.max(load, car.vehicle.load[0], car.vehicle.load[2])
    floor = Math.max(floor, ...car.vehicle.underbodyLoad)
  }
  assert.ok(Number.isFinite(car.vehicle.pos[0]) && car.vehicle.tilt < 0.5, 'still on its wheels')
  return { load, floor }
}

test('low things: a stone in the grass jolts the wheel that runs over it (it used to pass through)', { skip }, (t) => {
  const { T, bare } = world()
  // Under 18 cm: the arch liner's lip just ahead of each front tyre is 21 cm up (model.glb), and since phase 8B it meets a
  // taller stone before the tyre does.
  const { k, high } = stone(0.1, 0.18)
  for (const kmh of [10, 25]) {
    const was = over(bare, k, 0.765, kmh), now = over(T, k, 0.765, kmh)
    t.diagnostic(`a ${(100 * high).toFixed(0)} cm stone at (${k.x}, ${k.y}), ${kmh} km/h: tyre load up to ${(now.load / 1000).toFixed(1)} kN, was ${(was.load / 1000).toFixed(1)} kN`)
    assert.ok(now.load > was.load + 1500)
  }
})

const floorAt = (shape: (x: number, y: number) => number, solids: Solid[] = []): Ground =>
  ({ height: shape, surface: () => ASPHALT, inSea: () => false, solidsNear: () => solids })

test('low things: the floor hits a stone taller than its clearance, and even a 44 cm stump does not throw the car', () => {
  // The body's lowest point is the fuel tank, 12.4 cm up (model.glb; checked against the ground since phase 8B).
  for (const [h, hit] of [[0.1, false], [0.3, true], [0.44, true]] as const) {
    for (const kmh of [10, 30, 60]) {
      const ground = floorAt((x, y) => { const d = Math.hypot(x - 12, y); return d < 0.35 ? h : d < 0.4 ? (h * (0.4 - d)) / 0.05 : 0 })
      const car = new TestDrive(geometry, ground, { heading: 0 })
      car.setSpeed(kmh / 3.6)
      const z0 = car.vehicle.pos[2]
      let floor = 0, up = 0
      for (let ms = 0; ms < (15 / (kmh / 3.6)) * 1000; ms++) {
        car.advance(0.001)
        floor = Math.max(floor, ...car.vehicle.underbodyLoad)
        up = Math.max(up, car.vehicle.pos[2] - z0)
      }
      if (car.vehicle.pos[0] > 11) assert.equal(floor > 0, hit, `${h} m at ${kmh} km/h`)
      // Since phase 8B the bumper meets what stands taller than its lower edge (21 cm): at 60 km/h that is a crash, and the
      // nose rides up the stump, as a car's would; it still must not leave the car on its side.
      const most = kmh < 60 ? 0.5 : 1
      assert.ok(up < most && car.vehicle.tilt < 0.4, `${h} m at ${kmh} km/h: up ${up.toFixed(2)} m, tilted ${car.vehicle.tilt.toFixed(2)}`)
    }
  }
})

test('a boulder stops the car with its own rounded side: no invisible corners', () => {
  // Half sizes 1 x 0.75 x 0.6 m, so its top is only just over the bumper's middle; straight on, and turned.
  for (const yaw of [0, 0.7]) {
    const boulder: Solid = { shape: 'ellipsoid', centre: [12, 0, 0], radii: [1, 0.75, 0.6], yaw }
    const car = new TestDrive(geometry, floorAt(() => 0, [boulder]), { heading: 0 })
    car.setSpeed(20 / 3.6)
    let hit = false
    for (let ms = 0; ms < 3000; ms++) {
      car.advance(0.001)
      hit ||= car.vehicle.solidForce > 0
    }
    assert.ok(hit, 'it is hit')
    assert.ok(car.vehicle.pos[0] < 11, `stopped at ${car.vehicle.pos[0].toFixed(2)} m`)
  }
  // The corner of the box it used to be: the car's right side runs 8 cm inside that corner and touches nothing.
  const boulder: Solid = { shape: 'ellipsoid', centre: [12, 0, 0], radii: [1, 0.75, 1], yaw: Math.PI / 4 }
  const corner = Math.SQRT1_2 * 1.75
  const car = new TestDrive(geometry, floorAt(() => 0, [boulder]), { heading: 0 })
  car.reset(0, corner - 0.08 + 0.86, 0)
  car.setSpeed(30 / 3.6)
  for (let ms = 0; ms < 3000; ms++) {
    car.advance(0.001)
    assert.equal(car.vehicle.solidForce, 0, 'clear of it')
  }
})
