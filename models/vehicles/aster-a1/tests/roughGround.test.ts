import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { AutoDrive, roadPath } from '../src/sim/autodrive.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { createTerrain, type Terrain } from '../src/world/terrain.ts'
import { readTerrainData } from '../src/world/terrainNode.ts'
import type { RoadModel } from '../src/world/terrainRoads.ts'
import type { Feature, RoadsJson } from '../src/world/terrainTypes.ts'

// World revamp 6.3: rough gravel and dirt (wb/roughness.py, src/world/roughness.ts): ISO 8608, the same for the mesh and
// the tyre (tests/terrain.test.ts holds the two together), and none of it where the zones are designed to the centimetre.

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const skip = existsSync(join(EXPORT, 'features.json')) ? false : `no world export at ${EXPORT}`

/** The island as it is, and the same one without the roughness: the difference is the roughness itself. */
let cached: { rough: Terrain; smooth: Terrain; roads: RoadsJson; features: Feature[] } | null = null
function world() {
  if (!cached) {
    const data = readTerrainData(EXPORT, false)
    const features = data.features as Feature[]
    cached = {
      rough: createTerrain(data), smooth: createTerrain({ ...data, features: features.filter((f) => f.kind !== 'roughness') }),
      roads: data.roads, features,
    }
  }
  return cached
}

/** The roughness at s along a road and o to the left of its middle, m. */
function at(r: RoadModel, s: number, o: number): number {
  let i = 0
  while (i < r.n - 2 && r.s[i + 1] < s) i++
  const t = (s - r.s[i]) / (r.s[i + 1] - r.s[i])
  const x = r.x[i] + t * (r.x[i + 1] - r.x[i]) + o * (r.lx[i] + t * (r.lx[i + 1] - r.lx[i]))
  const y = r.y[i] + t * (r.y[i + 1] - r.y[i]) + o * (r.ly[i] + t * (r.ly[i + 1] - r.ly[i]))
  const { rough, smooth } = world()
  return rough.height(x, y) - smooth.height(x, y)
}

const rms = (v: number[]) => Math.sqrt(v.reduce((a, b) => a + b * b, 0) / v.length)

test('rough ground: gravel is ISO 8608 class C, about 5 mm, dirt class D, about 10 mm, and asphalt has none', { skip }, (t) => {
  const { rough, features } = world()
  const heights = (road: string, offsets: number[]) => {
    const r = rough.road(road)!
    const f = features.find((g) => g.kind === 'roughness' && g.road === road)
    const spans = (f ? (f.stretches as unknown as [number, number][]) : [[20, r.s[r.n - 1] - 20]])
    const out: number[] = []
    for (const [a, b] of spans) {
      const fade = f ? Number(f.fade) : 0
      for (let s = a + fade; s <= b - fade; s += 0.23) {
        for (const o of offsets) {
          const near = (f?.spots as unknown as number[][] | undefined)?.some(([sc, oc, q]) => Math.hypot(s - sc, o - oc) < q + Number(f!.spot_fade))
          if (!near) out.push(at(r, s, o))
        }
      }
    }
    return out
  }
  const gravel = heights('forest_trail', [-1.6, -0.7, 0.8, 1.5]), dirt = heights('rock_garden', [-2, -1, 0, 0.9, 1.9])
  const asphalt = heights('long_straight', [-2, 0, 2])
  t.diagnostic(`gravel ${(1000 * rms(gravel)).toFixed(1)} mm rms (${gravel.length} points), dirt ${(1000 * rms(dirt)).toFixed(1)} mm (${dirt.length}), asphalt ${1000 * rms(asphalt)} mm`)
  assert.ok(rms(gravel) > 0.004 && rms(gravel) < 0.006)
  assert.ok(rms(dirt) > 0.007 && rms(dirt) < 0.0125)
  assert.ok(gravel.length > 5000 && dirt.length > 300)
  assert.ok(asphalt.every((z) => z === 0), 'asphalt has none')
  // The two wheel tracks are not the same: the car rocks from side to side as well as bouncing.
  const r = rough.road('forest_trail')!
  const diff: number[] = []
  for (let s = 250; s < 360; s += 0.3) diff.push(at(r, s, 0.765) - at(r, s, -0.765))
  assert.ok(rms(diff) > 0.003, `left and right differ by ${(1000 * rms(diff)).toFixed(1)} mm rms`)
})

test('rough ground: nothing of it at junctions, gates, zone features or rocks, and it starts and ends without a step', { skip }, () => {
  const { rough, features } = world()
  const trail = rough.road('forest_trail')!, garden = rough.road('rock_garden')!
  const L = trail.s[trail.n - 1]
  const none: [RoadModel, number, number][] = [[trail, 0, 32], [trail, L - 32, L], [trail, 380, 505], [trail, 101, 189], [trail, 560, 600],
    [trail, 687, 721], [trail, 840, 980], [trail, 1101, 1169], [garden, 0, 22], [garden, garden.s[garden.n - 1] - 21, garden.s[garden.n - 1]]]
  for (const [r, a, b] of none) {
    for (let s = a; s <= b; s += 0.1) for (const o of [-2, -0.765, 0, 0.765, 2]) assert.equal(at(r, s, o), 0, `${r.name} at s = ${s.toFixed(1)}, ${o} m`)
  }
  const { smooth } = world()
  for (const f of features) {
    if (f.kind !== 'rock' || !String(f.on).startsWith('road')) continue
    const reach = Number(f.reach)
    for (let a = 0; a < 6.28; a += 0.4) {
      for (const k of [0, 0.5, 0.98]) {
        const x = f.centre[0] + k * reach * Math.cos(a), y = f.centre[1] + k * reach * Math.sin(a)
        assert.ok(Math.abs(rough.height(x, y) - smooth.height(x, y)) < 2e-4, `${f.id}`)
      }
    }
  }
  for (const r of [trail, garden]) {
    for (const o of [-0.765, 0.9]) {
      let last = 0
      for (let s = 0; s < r.s[r.n - 1]; s += 0.02) {
        const z = at(r, s, o)
        assert.ok(Math.abs(z - last) < 0.0025, `${r.name}: ${(1000 * (z - last)).toFixed(1)} mm in 2 cm at s = ${s.toFixed(2)}`)
        last = z
      }
    }
  }
})

test('rough ground: the loose shoulder of an asphalt road is felt, never by more than 3 mm, with no step at its edges', { skip }, () => {
  const r = world().rough.road('long_straight')!
  const half = r.h[300], seen: number[] = []
  for (let s = 100; s < 400; s += 0.07) {
    for (const side of [-1, 1]) {
      assert.ok(Math.abs(at(r, s, side * (half - 0.01))) < 1e-9)
      assert.ok(Math.abs(at(r, s, side * (half + 0.003))) < 1e-4)
      for (const e of [0.3, 0.5, 0.7]) if (e < r.sh) seen.push(at(r, s, side * (half + e * r.sh)))
    }
  }
  assert.ok(seen.every((z) => Math.abs(z) <= 0.00301) && rms(seen) > 0.0004, `${(1000 * rms(seen)).toFixed(2)} mm rms`)
})

test('rough ground: told apart with eyes shut, asphalt, gravel and dirt by what the body does', { skip }, (t) => {
  const buffer = readFileSync(new URL('../model.glb', import.meta.url))
  const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
  const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
  const { rough, smooth, roads } = world()
  const shake = (T: Terrain, road: string, offset: number, kmh: number, from: number, to: number) => {
    const d = new AutoDrive(new TestDrive(geometry, T, {}), roadPath(roads, [road], offset), { speedKmh: kmh })
    d.rollingStart(from - 12, kmh)
    d.drive(from, 60, 1 / 240)
    const damper: number[] = [], pitch: number[] = []
    let last = d.td.frame.pitch
    d.drive(to, 60, 1 / 240, () => {
      damper.push(d.td.frame.travelRate[0], d.td.frame.travelRate[1])
      pitch.push((d.td.frame.pitch - last) * 240)
      last = d.td.frame.pitch
    })
    return { damper: rms(damper), pitch: rms(pitch) }
  }
  const asphalt = shake(rough, 'long_straight', -1.6, 40, 300, 420)
  const was = shake(smooth, 'forest_trail', -0.6, 40, 225, 355), gravel = shake(rough, 'forest_trail', -0.6, 40, 225, 355)
  t.diagnostic(`damper speed at 40 km/h: asphalt ${asphalt.damper.toFixed(4)} m/s, the trail ${was.damper.toFixed(4)} before, ${gravel.damper.toFixed(3)} m/s now`)
  assert.ok(gravel.damper > 5 * asphalt.damper && gravel.damper > 5 * was.damper)
  assert.ok(gravel.damper < 0.25, 'still far from the washboard (about 0.6 m/s)')
})
