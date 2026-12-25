/**
 * World revamp phase 8A: zone 4, the rock garden rebuilt as a rock crawl (world/wb/zones/rock_crawl.py). Driven headless
 * on the real export by the scripted driver: each marked line gets through, a wrong line gets stuck or scrapes, and
 * nothing of the car ever goes into the rock (phase 8B's body contact). Skips when the export is missing.
 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { BODY_OUTLINE, vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { AutoDrive, makePath } from '../src/sim/autodrive.ts'
import { Challenges, type ChallengeResult } from '../src/sim/challenges.ts'
import type { Terrain } from '@openteardown/drive/world/terrain.ts'
import type { RoadsJson } from '@openteardown/drive/world/terrainTypes.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const HAVE = existsSync(join(EXPORT, 'height.bin')) && existsSync(join(EXPORT, 'rock_field.bin'))
const skip = HAVE ? false : `no world export with the rock crawl at ${EXPORT}`

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

let cache: { terrain: Terrain; roads: RoadsJson } | null = null
function world() {
  if (!cache) cache = { terrain: loadTerrainFromDir(EXPORT, false), roads: JSON.parse(readFileSync(join(EXPORT, 'roads.json'), 'utf8')) }
  return cache
}
const field = () => world().terrain.rockField!.header as unknown as { lines: Record<string, [number, number][]> }
const LENGTH = 118.85

/** The body's lower outline (model.glb), as tests/bodyContact.test.ts. */
const POINTS: [number, number, number][] = []
for (const [z, mid, between, out] of BODY_OUTLINE) {
  for (const x of [0, 0.3, -0.3]) if (mid < 9) POINTS.push([x, mid, z])
  for (const x of [0.58, -0.58]) if (between < 9) POINTS.push([x, between, z])
  for (const x of [0.8, -0.8]) if (out < 9) POINTS.push([x, out, z])
}

/** How far the ground gets into the body's outline at its deepest, m: the shortest way out (up or sideways). */
function deepest(car: TestDrive, t: Terrain) {
  const p = car.frame.position
  const [qx, qy, qz, qw] = car.frame.quaternion
  let worst = -Infinity
  for (const v of POINTS) {
    const tx = 2 * (qy * v[2] - qz * v[1]), ty = 2 * (qz * v[0] - qx * v[2]), tz = 2 * (qx * v[1] - qy * v[0])
    const x = p[0] + v[0] + qw * tx + (qy * tz - qz * ty)
    const y = p[1] + v[1] + qw * ty + (qz * tx - qx * tz)
    const z = p[2] + v[2] + qw * tz + (qx * ty - qy * tx)
    let d = t.height(x, y) - z
    if (d > 0) {
      for (let a = 0; a < 16; a++) {
        const cx = Math.cos((a * Math.PI) / 8), cy = Math.sin((a * Math.PI) / 8)
        for (let s = 0.005; s < d; s += 0.005) if (t.height(x + s * cx, y + s * cy) < z) { d = s; break }
      }
    }
    worst = Math.max(worst, d)
  }
  return worst
}

interface Crawl { reached: number; through: boolean; time: number; touches: Map<string, number[]>; sump: number; deepest: number; card?: ChallengeResult }

/** Drives `pts` (world xy along the whole road, from descent_end) at a walking pace in first, downhill or back up. */
function crawl(pts: [number, number][], uphill = false, kmh = 5): Crawl {
  const { terrain } = world()
  const route = uphill ? [...pts].reverse() : pts
  const path = makePath(route.map((p) => p[0]), route.map((p) => p[1]), 0)
  const td = new TestDrive(geometry, terrain, {})
  const d = new AutoDrive(td, path, { speedKmh: kmh, gear: 1, launchRpm: 2000 })
  d.place(2)
  d.startEngine()
  const challenges = new Challenges(terrain.features)
  const cards: ChallengeResult[] = []
  const touches = new Map<string, number[]>()
  let sump = 0, worst = -Infinity, frames = 0
  const end = path.length - 4
  d.drive(end, 240, 1 / 60, () => {
    const f = td.frame
    if (!uphill) cards.push(...challenges.update(f, td.vehicle.contactPoint))
    const along = uphill ? LENGTH - d.s : d.s
    for (const e of f.events) {
      if (e.kind !== 'underbody') continue
      if (e.index === 0) sump++
      const name = td.vehicle.points[e.index].name
      const at = touches.get(name) ?? []
      if (!at.length || Math.abs(at[at.length - 1] - along) > 1) at.push(Math.round(along))
      touches.set(name, at)
    }
    if (++frames % 6 === 0) worst = Math.max(worst, deepest(td, terrain))
  })
  return { reached: uphill ? LENGTH - d.s : d.s, through: d.s > end - 1, time: td.time, touches, sump, deepest: worst, card: cards.find((c) => c.zone === 4) }
}

const describe = (c: Crawl) =>
  `${c.through ? 'through' : `stuck at s ${c.reached.toFixed(1)}`} after ${c.time.toFixed(0)} s; body touches: ${[...c.touches].map(([n, at]) => `${n} at ${at.slice(0, 10).join(',')}`).join('; ') || 'none'}; deepest into the rock ${(100 * c.deepest).toFixed(1)} cm`

test('zone 4 rock crawl: the easy line, downhill in first at 5 km/h, gets through without a scrape and passes the challenge', { skip }, (t) => {
  const c = crawl(field().lines.easy)
  t.diagnostic(describe(c))
  t.diagnostic(`card: ${c.card ? `${c.card.passed ? 'pass' : 'fail'}: ${c.card.reason} ${c.card.figures.map((f) => `${f.label} ${f.value}${f.unit ? ' ' + f.unit : ''}`).join('; ')}` : 'none'}`)
  assert.ok(c.through, 'through')
  assert.equal(c.sump, 0, 'the sump stays clear')
  assert.equal(c.touches.size, 0, 'the right line does not scrape')
  assert.ok(c.deepest < 0.03, `nothing goes into the rock (${(100 * c.deepest).toFixed(1)} cm)`)
  assert.ok(c.card?.passed, c.card?.reason ?? 'no card')
})

test('zone 4 rock crawl: the hard line, downhill, gets through but scrapes', { skip }, (t) => {
  const c = crawl(field().lines.hard)
  t.diagnostic(describe(c))
  assert.ok(c.through, 'through')
  assert.ok(c.touches.size > 0, 'it is at the car\'s limits: the body touches')
  assert.ok(c.deepest < 0.03, `nothing goes into the rock (${(100 * c.deepest).toFixed(1)} cm)`)
})

test('zone 4 rock crawl: the easy line can be driven back up', { skip }, (t) => {
  const c = crawl(field().lines.easy, true)
  t.diagnostic(describe(c))
  assert.ok(c.through, 'through')
  // Since task 10 phase 4 (the tyre's push on a ledge no longer turns the body about the wheel centre, vehicle.ts) the
  // fuel tank brushes one rock on the way up, at 84 m, not into it: before, nothing touched. *Provisional*.
  const other = [...c.touches].filter(([n, at]) => n !== 'fuel tank' || at.length > 1)
  assert.equal(other.length, 0, 'nor on the way up, but for a brush of the fuel tank at one place')
  assert.ok(c.deepest < 0.03, `nothing goes into the rock (${(100 * c.deepest).toFixed(1)} cm)`)
})

test('zone 4 rock crawl: straight down the middle the car is stopped or scrapes, and never goes through the rock', { skip }, (t) => {
  const { roads } = world()
  const pts = roads.roads.find((r) => r.name === 'rock_garden')!.points.map((p) => [p[0], p[1]] as [number, number])
  const c = crawl(pts)
  t.diagnostic(describe(c))
  assert.ok(!c.through || c.touches.size > 0, 'stopped or scraping')
  assert.ok(c.deepest < 0.03, `nothing goes into the rock (${(100 * c.deepest).toFixed(1)} cm)`)
})

test('zone 4 rock crawl: the rock meets the track and the land at its edges without a step', { skip }, () => {
  const { terrain } = world()
  const h = terrain.rockField!.header
  const [ox, oy] = h.origin, [tx, ty] = h.along
  const [ni, nj] = h.cells
  const at = (s: number, o: number) => [ox + tx * s - ty * o, oy + ty * s + tx * o] as const
  let worst = 0, where = ''
  const edge = (s: number, o: number, ds: number, dor: number) => {
    const [x0, y0] = at(s - ds, o - dor), [x1, y1] = at(s + ds, o + dor)
    const step = Math.abs(terrain.height(x1, y1) - terrain.height(x0, y0))
    if (step > worst) { worst = step; where = `s ${s.toFixed(1)} o ${o.toFixed(2)}` }
  }
  const s1 = h.s0 + ni * h.step, o1 = h.o0 + nj * h.step
  for (let o = h.o0; o <= o1; o += 0.05) { edge(h.s0, o, 0.005, 0); edge(s1, o, 0.005, 0) }
  for (let s = h.s0; s <= s1; s += 0.1) { edge(s, h.o0, 0, 0.005); edge(s, o1, 0, 0.005) }
  assert.ok(worst < 0.012, `largest step ${(1000 * worst).toFixed(1)} mm at ${where}`)
})

test('zone 4 rock crawl: no loose stone, log or stump lies on the rock (its own stones are in its mesh)', { skip }, () => {
  const terrain = loadTerrainFromDir(EXPORT, true)
  const on = terrain.lowThings.filter((l) => terrain.rockField!.contains(l.x, l.y))
  assert.equal(on.length, 0, `${on.length} on the rock`)
})
