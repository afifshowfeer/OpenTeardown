import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { AutoDrive, roadPath } from '../src/sim/autodrive.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { loadTerrainFromDir } from '../src/world/terrainNode.ts'

// World revamp 6.8: what the physics costs. Most of it is looking up the ground (tests/terrain.test.ts "is fast" times one
// lookup); this holds down how many there are, and how long a whole frame's physics takes on the dearest ground.

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const skip = existsSync(`${EXPORT}/roads.json`) ? false : 'no world export'
const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

test('physics cost: at most 95 ground lookups a millisecond, and a 60 Hz frame under 4 ms on gravel, in the rock garden and on asphalt', { skip }, (t) => {
  const terrain = loadTerrainFromDir(EXPORT)
  const roads = JSON.parse(readFileSync(`${EXPORT}/roads.json`, 'utf8'))
  let lookups = 0
  const height = terrain.height.bind(terrain)
  for (const [road, offset, from, kmh, gear] of [['forest_trail', -1, 600, 30, 2], ['rock_garden', 0, 30, 6, 1], ['long_straight', -1, 200, 60, 3]] as const) {
    terrain.height = (x, y) => { lookups++; return height(x, y) }
    const d = new AutoDrive(new TestDrive(geometry, terrain, {}), roadPath(roads, [road], offset), { speedKmh: kmh, gear })
    d.rollingStart(from, kmh, gear)
    for (let k = 0; k < 30; k++) d.step(1 / 60)
    const t0 = d.td.frame.time
    lookups = 0
    for (let k = 0; k < 30; k++) d.step(1 / 60)
    const each = lookups / ((d.td.frame.time - t0) * 1000)
    terrain.height = height
    // The best of several goes: the other test files run at the same time.
    let ms = Infinity
    for (let round = 0; round < 8; round++) {
      const start = performance.now()
      for (let k = 0; k < 15; k++) d.step(1 / 60)
      ms = Math.min(ms, (performance.now() - start) / 15)
    }
    t.diagnostic(`${road}: ${each.toFixed(0)} lookups a millisecond, ${ms.toFixed(2)} ms a frame`)
    assert.ok(each <= 95, `${road}: ${each.toFixed(1)} lookups`)
    assert.ok(ms < 4, `${road}: ${ms.toFixed(2)} ms`)
  }
})
