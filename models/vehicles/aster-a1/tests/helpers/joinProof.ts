/**
 * Task 12 phase 5 (the join), step 2: the car's proof, recorded before anything moves. Three drives on the island with the
 * bug recorder (a road, the rock crawl, a crash into a building), saved in docs/bugs/ where tests/bugRecorder.test.ts plays
 * every recording back and checks it comes out the same to the last digit. Recorded once, with the code as it was before
 * the move; after the move the same test must still pass.
 *
 *   node --experimental-strip-types models/vehicles/aster-a1/tests/helpers/joinProof.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { vehicleGeometry } from '../../src/sim/vehicle.ts'
import { TestDrive } from '../../src/sim/testDrive.ts'
import { AutoDrive, makePath } from '../../src/sim/autodrive.ts'
import { Recorder } from '../../src/sim/bugRecorder.ts'
import type { RoadsJson } from '@openteardown/drive/world/terrainTypes.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

const EXPORT = fileURLToPath(new URL('../../world/export', import.meta.url))
const BUGS = fileURLToPath(new URL('../../docs/bugs', import.meta.url))
const buffer = readFileSync(new URL('../../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)
const terrain = loadTerrainFromDir(EXPORT)
const roads: RoadsJson = JSON.parse(readFileSync(join(EXPORT, 'roads.json'), 'utf8'))
mkdirSync(BUGS, { recursive: true })

function record(name: string, xs: number[], ys: number[], kmh: number, seconds: number, gear?: 1) {
  const td = new TestDrive(geometry, terrain, {})
  const rec = new Recorder(td)
  const d = new AutoDrive(td, makePath(xs, ys, 0), gear ? { speedKmh: kmh, gear, launchRpm: 2000 } : { speedKmh: kmh })
  d.place(2)
  d.startEngine()
  for (let t = 0; t < seconds; t += 1 / 60) d.step(1 / 60)
  const r = rec.take(`join-${name}`, { ground: 'island', why: 'task 12 phase 5 proof: the car before the move' })
  const file = join(BUGS, `2026-12-25-join-${name}.json`)
  writeFileSync(file, JSON.stringify(r))
  const p = td.frame.position
  console.log(name, `${r.log.length} steps, ${rec.seconds.toFixed(1)} s held, at ${p[0].toFixed(1)} ${p[1].toFixed(1)} ${p[2].toFixed(2)}, ${td.frame.speedKmh.toFixed(1)} km/h ->`, file)
}

// A road: the hill climb, at 50 km/h for 25 s.
const hill = roads.roads.find((r) => r.name === 'hill_climb')!.points
record('road', hill.map((p) => p[0]), hill.map((p) => p[1]), 50, 25)

// The rock crawl's easy line at a walking pace in first, 40 s.
const easy = (terrain.rockField!.header as unknown as { lines: Record<string, [number, number][]> }).lines.easy
record('crawl', easy.map((p) => p[0]), easy.map((p) => p[1]), 5, 40, 1)

// A crash: from a town street straight into the nearest building (a solid wider than 3 m), at 40 km/h.
const street = roads.roads.find((r) => r.name === 'town_north')!.points
const [sx, sy] = street[Math.floor(street.length / 2)]
let best: { x: number; y: number; d: number } | null = null
for (const s of terrain.solidsNear(sx, sy, 60)) {
  const c = s.shape === 'hull' ? { x: s.x, y: s.y, r: s.r } : s.shape === 'box' ? { x: s.centre[0], y: s.centre[1], r: Math.min(s.size[0], s.size[1]) } : null
  if (!c || c.r < 3) continue
  const d = Math.hypot(c.x - sx, c.y - sy)
  if (d > 25 && (!best || d < best.d)) best = { x: c.x, y: c.y, d }
}
if (!best) throw new Error('no building near the street')
const n = 40
record('wall', Array.from({ length: n }, (_, k) => sx + ((best!.x - sx) * k) / (n - 1)), Array.from({ length: n }, (_, k) => sy + ((best!.y - sy) * k) / (n - 1)), 40, 18)
