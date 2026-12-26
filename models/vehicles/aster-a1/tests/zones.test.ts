import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { vehicleGeometry } from '../src/sim/vehicle.ts'
import { TestDrive } from '../src/sim/testDrive.ts'
import { DEFAULT_SPEC, type Gear } from '../src/sim/drivetrain.ts'
import { AutoDrive, makePath, nearestS, pointAt, roadPath, type Path } from '../src/sim/autodrive.ts'
import { Challenges, type ChallengeResult } from '../src/sim/challenges.ts'
import type { Terrain } from '@openteardown/drive/world/terrain.ts'
import type { Feature, RoadsJson } from '@openteardown/drive/world/terrainTypes.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'

// World step 8h: the real island driven headless by a scripted driver (src/sim/autodrive.ts), checking the figures
// TEST_DRIVE 3.2 gives each zone where the world sets them. Skips when the export is missing (it is not in git);
// WB_EXPORT points at another export. Figures go out as diagnostics (node --test prints them).

const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const HAVE = existsSync(join(EXPORT, 'height.bin')) && existsSync(join(EXPORT, 'roads.json')) && existsSync(join(EXPORT, 'features.json'))
const skip = HAVE ? false : `no world export at ${EXPORT}`

const buffer = readFileSync(new URL('../model.glb', import.meta.url))
const nodes: { name: string; extras?: Record<string, unknown> }[] = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))).nodes
const geometry = vehicleGeometry((name) => nodes.find((n) => n.name === name)?.extras)

let cache: { terrain: Terrain; roads: RoadsJson; features: Feature[] } | null = null
const terrainHeight = (x: number, y: number) => world().terrain.height(x, y)
function world() {
  if (!cache) {
    const terrain = loadTerrainFromDir(EXPORT, false)
    cache = { terrain, roads: JSON.parse(readFileSync(join(EXPORT, 'roads.json'), 'utf8')), features: terrain.features }
  }
  return cache
}

/** A driver on `path` with a fresh car. */
function driver(path: Path, speedKmh: number | ((s: number) => number), gear?: Gear) {
  const td = new TestDrive(geometry, world().terrain, {})
  return new AutoDrive(td, path, { speedKmh, gear })
}

/** Arc length and offset (+ left) of (x, y) from a path, searched over all of it. */
function project(path: Path, x: number, y: number) {
  let best = 0, bd = Infinity
  for (let s = 0; s <= path.length; s += 0.5) {
    const p = pointAt(path, s)
    const d = Math.hypot(p.x - x, p.y - y)
    if (d < bd) { bd = d; best = s }
  }
  const s = nearestS(path, x, y, Math.max(0, best - 2))
  const p = pointAt(path, s)
  return { s, offset: -(x - p.x) * Math.sin(p.heading) + (y - p.y) * Math.cos(p.heading) }
}

const kmhIn = (gear: number, rpm: number) => (rpm / 60) * 2 * Math.PI * DEFAULT_SPEC.wheelRadius / (DEFAULT_SPEC.gearRatios[gear - 1] * DEFAULT_SPEC.finalDrive) * 3.6

test('zone 5 hill climb: the steepest part (22 %) is climbed from rest in first, not in second or third', { skip }, (t) => {
  const { roads } = world()
  const pts = roads.roads.find((r) => r.name === 'hill_climb')!.points
  let steep = 0, at = 0
  for (let i = 10; i + 10 < pts.length; i++) {
    const g = (pts[i + 10][2] - pts[i - 10][2]) / 20
    if (g > steep) { steep = g; at = i }
  }
  t.diagnostic(`steepest 20 m: ${(steep * 100).toFixed(1)} % at s ${at}`)
  assert.ok(steep > 0.2 && steep < 0.24, 'TEST_DRIVE 3.2: rising to 22 %')
  const path = roadPath(roads, ['hill_climb'], -1.5)
  const climb = (gear: Gear) => {
    const d = driver(path, 25, gear)
    d.options.launchRpm = 2800
    d.place(at - 15)
    d.startEngine()
    const s0 = d.s
    let best = 0, stalled = false
    while (d.td.time < 25 && d.s - s0 < 40) {
      d.step(1 / 60)
      best = Math.max(best, d.s - s0)
      stalled ||= d.td.frame.engine !== 'running'
    }
    t.diagnostic(`gear ${gear}: best ${best.toFixed(1)} m up, ended ${(d.s - s0).toFixed(1)} m, on ${d.td.frame.slope.toFixed(1)} %, stalled ${stalled}`)
    return { best, end: d.s - s0, stalled }
  }
  const first = climb(1)
  assert.ok(first.end >= 40 && !first.stalled, 'first gear climbs it')
  for (const g of [2, 3] as const) {
    const r = climb(g)
    assert.ok(r.best < 2 && r.end < 1, `gear ${g} does not`)
  }
})

test('zone 3 pothole lane: the deepest pothole reaches the bump stop at 15 km/h and at 40 km/h', { skip }, (t) => {
  const { roads, features } = world()
  const holes = features.filter((f) => f.kind === 'pothole').sort((a, b) => b.depth - a.depth)
  const p = holes[0]
  assert.ok(p.depth >= 0.1, `the deepest is ${(p.depth * 100).toFixed(1)} cm`)
  // The front wheel on the pothole's side runs through its centre.
  const wheel = p.offset > 0 ? 0 : 1
  const path = roadPath(roads, ['pothole_lane'], p.offset - (wheel === 0 ? 0.765 : -0.765))
  for (const [kmh, gear] of [[15, 1], [40, 2]] as const) {
    const d = driver(path, kmh, gear)
    d.rollingStart(Math.max(2, p.s - 20), kmh, gear)
    let hit = -1, peak = 0, speed = 0
    d.drive(p.s + 5, 15, 1 / 120, () => {
      const f = d.td.frame
      if (Math.abs(d.s - (p.s - 1.275)) < 3) peak = Math.max(peak, f.travel[wheel])
      for (const e of f.events) if (e.kind === 'bumpStop' && e.index === wheel && Math.abs(d.s - (p.s - 1.275)) < 3) { hit = d.s; speed = e.speedKmh }
    })
    t.diagnostic(`pothole s ${p.s} (${(p.depth * 100).toFixed(1)} cm, offset ${p.offset}) at ${kmh} km/h: ${wheel ? 'FR' : 'FL'} travel peak ${(peak * 1000).toFixed(0)} mm (bump stop at 60 mm), stop hit ${hit >= 0 ? `at ${speed.toFixed(0)} km/h` : 'no'}`)
    assert.ok(hit >= 0, `bump stop at ${kmh} km/h`)
  }
})

// Zone 4, the rock garden (a rock crawl since world revamp phase 8A): tests/rockCrawl.test.ts.

test('zone 8 forest washboard: the dampers work at speed / 0.7 m', { skip }, (t) => {
  const { roads } = world()
  const path = roadPath(roads, ['forest_trail'], -0.6)
  for (const [kmh, gear] of [[20, 1], [30, 2], [40, 2]] as const) {
    const d = driver(path, kmh, gear)
    d.rollingStart(385, kmh, gear)
    const measure = (a: number, b: number) => {
      let crossings = 0, prev = 0, sq = 0, n = 0, v = 0, t0 = d.td.time
      d.drive(b, 30, 1 / 240, () => {
        if (d.s < a) { t0 = d.td.time; return }
        const r = d.td.frame.travelRate[0]
        if (prev < 0 && r >= 0) crossings++
        prev = r
        sq += r * r
        v += d.td.frame.speed
        n++
      })
      return { hz: crossings / (d.td.time - t0), rms: Math.sqrt(sq / n), v: v / n }
    }
    const before = measure(390, 415)
    const wash = measure(430, 490)
    const want = wash.v / 0.7
    t.diagnostic(`${kmh} km/h: FL damper speed ${wash.hz.toFixed(1)} Hz (speed/0.7 m = ${want.toFixed(1)} Hz), rms ${wash.rms.toFixed(2)} m/s; on the trail before it ${before.hz.toFixed(1)} Hz, rms ${before.rms.toFixed(3)} m/s`)
    assert.ok(Math.abs(wash.hz / want - 1) < 0.1, 'at the washboard frequency')
    assert.ok(wash.rms > 20 * before.rms, 'far busier than the plain trail')
  }
})

test('zone 9 town: a speed bump at 10, 30 and 50 km/h', { skip }, (t) => {
  const { roads, features } = world()
  const bump = features.find((f) => f.kind === 'speed_bump' && f.road === 'town_north' && f.s === 33)!
  assert.ok(bump, 'the bump on town_north at 33 m')
  const path = roadPath(roads, ['town_north'], -1.75)
  const rows: { kmh: number; at: number; travel: number; rate: number; stops: number }[] = []
  for (const [kmh, gear] of [[10, 1], [30, 2], [50, 3]] as const) {
    const d = driver(path, kmh, gear)
    d.rollingStart(10, kmh, gear)
    const r = { kmh, at: 0, travel: 0, rate: 0, stops: 0 }
    d.drive(48, 20, 1 / 240, () => {
      const f = d.td.frame
      if (d.s < 26 || d.s > 42) return
      if (r.at === 0 && d.s > bump.s - 1.275) r.at = f.speedKmh
      r.travel = Math.max(r.travel, f.travel[0], f.travel[1])
      r.rate = Math.max(r.rate, Math.abs(f.travelRate[0]), Math.abs(f.travelRate[1]))
      for (const e of f.events) if (e.kind === 'bumpStop') r.stops++
    })
    rows.push(r)
    t.diagnostic(`${kmh} km/h (${r.at.toFixed(0)} at the bump): front travel peak ${(r.travel * 1000).toFixed(0)} mm, damper speed peak ${r.rate.toFixed(2)} m/s, bump stop hits ${r.stops}`)
  }
  assert.ok(rows[0].rate < rows[1].rate && rows[1].rate < rows[2].rate, 'the damper works harder the faster the car goes')
  assert.ok(rows[0].travel <= rows[1].travel + 0.002, 'peak travel does not fall from 10 to 30 km/h')
})

test('zone 10 long straight: top speed per gear, the challenge card, 100-0 on its asphalt, and no bounce', { skip }, (t) => {
  const { roads, features } = world()
  const path = roadPath(roads, ['long_straight'], -2)
  const d = driver(path, 250)
  d.options.upshiftRpm = 6300
  d.place(20)
  d.startEngine()
  const challenges = new Challenges(features)
  const cards: ChallengeResult[] = []
  const top: Record<number, { kmh: number; rpm: number }> = {}
  d.drive(990, 80, 1 / 60, () => {
    const f = d.td.frame
    if (typeof f.gear === 'number' && f.clutch === 'engaged' && f.speedKmh > (top[f.gear]?.kmh ?? 0)) top[f.gear] = { kmh: f.speedKmh, rpm: f.rpm }
    cards.push(...challenges.update(f, d.td.vehicle.contactPoint))
  })
  for (const [g, v] of Object.entries(top)) t.diagnostic(`gear ${g}: ${v.kmh.toFixed(1)} km/h at ${v.rpm.toFixed(0)} rpm (at 6400 rpm the ratio gives ${kmhIn(+g, 6400).toFixed(1)})`)
  for (const g of [1, 2, 3]) assert.ok(Math.abs(top[g].kmh / kmhIn(g, top[g].rpm) - 1) < 0.03, `gear ${g} on its line`)
  const card = cards.find((c) => c.zone === 10)
  assert.ok(card, 'the gear_top_speeds challenge ran from gantry to gantry')
  // Step 8i: the speeds are recorded from the road's start, so first gear (used up before the gantry) is on the card.
  assert.ok(card.figures.some((f) => f.label === 'Gear 1'), 'first gear on the card')
  t.diagnostic(`card: ${card.passed ? 'pass' : 'fail'} in ${card.time} s; ${card.figures.map((f) => `${f.label} ${f.value}${f.unit ? ' ' + f.unit : ''}`).join('; ')}`)
  assert.ok(card.passed, card.reason)
  // Fourth and fifth do not reach their limit in 1 km: from a flying 150 km/h, where they get to by the end.
  for (const g of [4, 5] as const) {
    const f = driver(path, 300, g)
    f.rollingStart(20, 150, g)
    f.drive(990, 40, 1 / 60)
    t.diagnostic(`gear ${g} from 150 km/h at s 20: ${f.td.frame.speedKmh.toFixed(1)} km/h at ${f.td.frame.rpm.toFixed(0)} rpm by s 990`)
  }
  // 100-0, clutch down, full brake with ABS.
  const b = driver(path, 100, 'N')
  b.rollingStart(300, 100, 'N')
  const [x0, y0] = b.td.frame.position
  b.override = { brake: 1, throttle: 0 }
  while (b.td.frame.speed > 0.02 && b.td.time < 20) b.step(1 / 240)
  const stop = Math.hypot(b.td.frame.position[0] - x0, b.td.frame.position[1] - y0)
  t.diagnostic(`100-0: ${stop.toFixed(1)} m`)
  assert.ok(stop > 40 && stop < 46, 'TEST_DRIVE 9: 40-46 m with ABS')
  // A flat asphalt road should not bounce the car: damper speeds stay small at 100 km/h.
  const r = driver(path, 100, 4)
  r.rollingStart(50, 100, 4)
  let rate = 0
  r.drive(950, 60, 1 / 240, () => { for (let i = 0; i < 4; i++) rate = Math.max(rate, Math.abs(r.td.frame.travelRate[i])) })
  t.diagnostic(`damper speed peak along the straight at 100 km/h: ${rate.toFixed(3)} m/s`)
  assert.ok(rate < 0.3)
})

test('zone 7 ridge descent: front disc temperatures at 60 km/h; the challenge fails in neutral on the brakes, passes in second', { skip }, (t) => {
  const { roads, features } = world()
  const path = roadPath(roads, ['ridge_descent'], -1.5)
  // The limit decided 2026-12-15 is 150 °C (wb/zones/mountain.py); an older export still says 300.
  const spec = features.find((f) => f.kind === 'challenge' && f.zone === 7)!
  const limit = spec.params.max_front_disc_c
  if (limit !== 150) t.diagnostic(`the export says max_front_disc_c ${limit}: using 150`)
  const feats = features.map((f) => (f === spec ? { ...f, params: { ...f.params, max_front_disc_c: 150 } } : f))
  const hottest: Record<string, number> = {}
  for (const gear of ['N', 2] as const) {
    const d = driver(path, 60, gear)
    d.rollingStart(10, 60, gear)
    const challenges = new Challenges(feats)
    const cards: ChallengeResult[] = []
    let hot = 0
    d.drive(835, 120, 1 / 60, () => {
      hot = Math.max(hot, d.td.frame.brakeTemp[0], d.td.frame.brakeTemp[1])
      cards.push(...challenges.update(d.td.frame, d.td.vehicle.contactPoint))
    })
    hottest[gear] = hot
    const card = cards.find((c) => c.zone === 7)
    t.diagnostic(`${gear === 'N' ? 'neutral, brakes only' : 'second gear'}: ${d.td.time.toFixed(0)} s, front discs at most ${hot.toFixed(0)} °C, rear ${d.td.frame.brakeTemp[2].toFixed(0)} °C; card ${card ? `${card.passed ? 'pass' : 'fail'}: ${card.reason}` : 'none'}`)
    assert.ok(card, 'the descent challenge ran')
    if (gear === 'N') assert.ok(!card.passed && hot > 150, 'on the brakes alone the discs pass 150 °C')
    else assert.ok(card.passed && hot < 150, 'in second the engine holds the car')
  }
  assert.ok(hottest.N > hottest[2] + 30, 'second gear spares the brakes')
})

test('lane lines: no height steps (over 5 cm in 25 cm) where the world has no feature', { skip }, (t) => {
  const { terrain, roads } = world()
  const SHAPELESS = new Set(['marking', 'stop_line', 'sign', 'barrier', 'challenge', 'timing_gate', 'solid', 'start', 'prop', 'cone', 'surface_area', 'mud'])
  const steps: string[] = []
  for (const r of roads.roads) {
    for (const frac of [-0.25, 0, 0.25]) {
      const path = makePath(r.points.map((p) => p[0]), r.points.map((p) => p[1]), (s) => frac * r.points[Math.min(r.points.length - 1, Math.round(s))][3])
      let h0 = NaN, h1 = NaN, last = -10
      for (let s = 0; s <= path.length; s += 0.25) {
        const p = pointAt(path, s)
        const h = terrain.height(p.x, p.y)
        const d2 = h - 2 * h1 + h0
        if (Math.abs(d2) > 0.05 && s - last > 2 && terrain.featuresNear(p.x, p.y, 1.2).every((f) => SHAPELESS.has(f.kind))) {
          steps.push(`${r.name} s ${s.toFixed(2)} offset ${frac}w: ${(d2 * 100).toFixed(0)} cm at (${p.x.toFixed(1)}, ${p.y.toFixed(1)})`)
          last = s
        }
        h0 = h1
        h1 = h
      }
    }
  }
  for (const s of steps) t.diagnostic(s)
  assert.equal(steps.length, 0)
})

test('road edges: a car that has run onto the land beside a road crawls back up onto it at a shallow angle', { skip }, (t) => {
  // The verge apron (wb/roads.APRON): before it, the shoulder's edge stood up to 15 cm over the land beside it as a
  // near-vertical lip, and a car crawling back at a shallow angle stuck against it (west link s 120: stopped half a
  // metre short at 5 km/h). Each run: 15 m along the land past the shoulder, then 30 m easing back across to the
  // lane (about 7°), at 5 km/h in first.
  const { terrain, roads } = world()
  const runs: [string, number, -1 | 1][] = [['west_link', 120, -1], ['west_link', 230, 1], ['long_straight', 300, -1], ['long_straight', 620, 1], // 620 m: the 600 m board stands on this line (felt since task 10 phase 2)
    ['town_link', 280, 1], ['slalom', 150, 1]]
  for (const [name, s0, side] of runs) {
    const r = roads.roads.find((x) => x.name === name)!
    const half = r.points[s0][3] / 2
    const out = half + Number(r.shoulder) + 1.2
    const lane = half / 2
    const p = r.points[s0], q = r.points[s0 + 1]
    const L = Math.hypot(q[0] - p[0], q[1] - p[1])
    const nx = -(q[1] - p[1]) / L, ny = (q[0] - p[0]) / L
    const edge = half + Number(r.shoulder)
    const at = (o: number) => terrain.height(p[0] + nx * side * o, p[1] + ny * side * o)
    const path = roadPath(roads, [name], (s) => side * (s < s0 + 15 ? out : s > s0 + 45 ? lane : out + ((lane - out) * (s - s0 - 15)) / 30))
    const d = driver(path, 5, 1)
    d.place(s0)
    d.startEngine()
    while (d.td.time < 120 && d.s < s0 + 55) d.step(1 / 60)
    t.diagnostic(`${name} s ${s0} side ${side}: land 0.3 m out ${((at(edge + 0.3) - at(edge - 0.05)) * 100).toFixed(0)} cm against the shoulder; ` +
      `reached ${(d.s - s0).toFixed(0)} m in ${d.td.time.toFixed(0)} s, ${d.offPath.toFixed(2)} m off the line`)
    assert.ok(d.s >= s0 + 55, `${name} s ${s0}: back on the road (${(d.s - s0).toFixed(0)} m of 55)`)
    assert.ok(Math.abs(d.offPath) < 0.3, `${name} s ${s0}: on its line (${d.offPath.toFixed(2)} m off)`)
  }
})

test('zone 11 suspension road: at 30 km/h in either lane it works the suspension hard and visibly, with nothing touching', { skip }, (t) => {
  // wb/zones/suspension.py: six rollers (4 m, 6 cm), eight one-side humps (1 m, 6 cm) alternating under each lane's
  // wheel tracks, fifty-one 2 cm ripples. Driven in the right-hand lane each way, the travel, roll and the dampers'
  // speed in each section, and no bump stop or underbody point on the way.
  const { roads, features } = world()
  const humps = features.filter((f) => f.zone === 11)
  assert.equal(humps.length, 73, 'the course is in features.json (rebuild the world if not)')
  for (const dir of [1, -1] as const) {
    const r = roads.roads.find((x) => x.name === 'town_link')!
    const lane = r.points[150][3] / 4
    const legs = dir === 1 ? ['town_link'] : ['-town_link']
    const path = roadPath(roads, legs, -lane)
    const d = driver(path, 30)
    const L = path.length
    const sOf = (s: number) => (dir === 1 ? s : L - s) // road s from path s
    d.place(dir === 1 ? 30 : L - 245)
    d.startEngine()
    const stats: Record<string, { travel: number; roll: number; rate: number; kmh: number[] }> = {}
    let stops = 0, under = 0
    const prev = new Float64Array(4)
    let first = true
    while (d.td.time < 60 && (dir === 1 ? d.s < 245 : d.s < L - 30)) {
      d.step(1 / 60)
      const f = d.td.frame
      const s = sOf(d.s)
      const sec = s >= 55 && s < 100 ? 'rollers' : s >= 115 && s < 165 ? 'one side' : s >= 178 && s < 225 ? 'washboard' : null
      if (!first && sec) {
        const st = (stats[sec] ??= { travel: 0, roll: 0, rate: 0, kmh: [] })
        for (let i = 0; i < 4; i++) {
          st.travel = Math.max(st.travel, Math.abs(f.travel[i]))
          st.rate = Math.max(st.rate, Math.abs(f.travel[i] - prev[i]) * 60)
        }
        st.roll = Math.max(st.roll, Math.abs(f.roll) * 180 / Math.PI)
        st.kmh.push(f.speedKmh)
        for (let i = 0; i < 4; i++) if (f.atStop[i]) stops++
        for (let i = 0; i < f.underbody.length; i++) if (f.underbody[i] > 0) under++
      }
      prev.set(f.travel)
      first = false
    }
    for (const [sec, st] of Object.entries(stats)) {
      t.diagnostic(`${dir === 1 ? 'town to yard' : 'yard to town'}, ${sec}: travel up to ${(st.travel * 1000).toFixed(0)} mm, ` +
        `roll ${st.roll.toFixed(1)}°, travel speed ${st.rate.toFixed(2)} m/s, ${Math.min(...st.kmh).toFixed(0)}-${Math.max(...st.kmh).toFixed(0)} km/h`)
    }
    assert.deepEqual(Object.keys(stats).sort(), ['one side', 'rollers', 'washboard'], 'drove through all three sections')
    assert.equal(stops, 0, 'no bump stop reached')
    assert.equal(under, 0, 'nothing under the car touched')
    assert.ok(stats.rollers.travel > 0.03, 'the rollers move the wheels more than 3 cm')
    assert.ok(stats['one side'].roll > stats.rollers.roll && stats['one side'].roll > 1, 'the one-side humps roll the body')
    assert.ok(stats.washboard.rate > 0.15, 'the ripples work the dampers quickly')
  }
})
