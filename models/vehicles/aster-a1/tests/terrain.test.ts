import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'
import type { Ground } from '@openteardown/drive/world/ground.ts'
import type { Terrain } from '@openteardown/drive/world/terrain.ts'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import { decodeGreyPng } from '@openteardown/drive/world/terrainPng.ts'

// The world export is not in git: every test here skips when it is missing. WB_EXPORT points at another export
// (a trial build); WB_PROBES at a probes.json (wb/probes.py), else <export>/probes.json is used when present.
const EXPORT = process.env.WB_EXPORT ?? fileURLToPath(new URL('../world/export', import.meta.url))
const HAVE = existsSync(join(EXPORT, 'height.bin')) && existsSync(join(EXPORT, 'roads.json'))
const PROBES = process.env.WB_PROBES ?? join(EXPORT, 'probes.json')
const skip = HAVE ? false : `no world export at ${EXPORT}`

let cached: Terrain | null = null
const terrain = (): Terrain => (cached ??= loadTerrainFromDir(EXPORT))

interface Probe { x: number; y: number; z: number; object: string; what: string }

/**
 * Where the drawn mesh is known not to be the feature's formula (the physics follows the formula), and by how much:
 * - the escape lane's bed is drawn with random raked furrows (±1.5 cm, drawing only); the physics lets the tyre sink
 *   (features.json "sink"), so the probe is compared with height + sink;
 * - a junction disc is drawn on 144 x 12 vertices and the roads' ribbons sink under it only 1.2 m inside its rim:
 *   where two roads leave at a narrow angle (the long straight's west end, the town's north-west corner) a ribbon's
 *   last rows stand up to 1.8 cm above the disc's blend between them.
 * Everything else holds 1 cm, the forest trail's ruts and puddles included: since phase 5 of the world revamp their meshes
 * are fine enough (they were up to 1.7 cm out before). The rock garden's rock crawl (phase 8A) is felt on the very
 * triangles it is drawn with.
 */
function tolerance(p: Probe, T: Terrain): number {
  if (T.inJunction(p.x, p.y, 0.5)) return 0.02
  if (p.object === 'Mountain_EscapeLane_Bed') return 0.025
  return 0.01
}

test('terrain: height() equals the drawn meshes at the probes (wb/probes.py), within 1 cm', { skip: skip || (!existsSync(PROBES) && `no probes at ${PROBES}`) }, (t) => {
  const T = terrain()
  const probes: Probe[] = JSON.parse(readFileSync(PROBES, 'utf8')).probes
  const stats = new Map<string, { n: number; max: number; sq: number; worst: Probe | null }>()
  const bad: string[] = []
  for (const p of probes) {
    let z = T.height(p.x, p.y)
    if (p.object === 'Mountain_EscapeLane_Bed') z += T.sinkAt(p.x, p.y)
    const e = z - p.z
    const s = stats.get(p.what) ?? { n: 0, max: 0, sq: 0, worst: null }
    s.n++
    s.sq += e * e
    if (Math.abs(e) > Math.abs(s.max)) { s.max = e; s.worst = p }
    stats.set(p.what, s)
    if (Math.abs(e) > tolerance(p, T)) bad.push(`${p.what} at (${p.x}, ${p.y}) on ${p.object}: ${(e * 100).toFixed(1)} cm`)
  }
  for (const [what, s] of [...stats].sort()) {
    t.diagnostic(`${what.padEnd(13)} n=${String(s.n).padStart(5)}  max ${(s.max * 1000).toFixed(1).padStart(6)} mm  rms ${(Math.sqrt(s.sq / s.n) * 1000).toFixed(1)} mm`)
  }
  assert.ok(probes.length > 1000, 'a few thousand probes')
  for (const b of bad.slice(0, 20)) t.diagnostic(`OFF ${b}`)
  assert.equal(bad.length, 0, `${bad.length} probes off: ${bad.slice(0, 5).join('; ')}`)
})

test('terrain: the hill climb rises 8, 12, 16 and 22 % where the map says', { skip }, () => {
  const T = terrain()
  const r = T.road('hill_climb')!
  // layout.ROADS: 260 m at 8 %, 250 m at 12 %, 220 m at 16 %, 170 m at 22 % (grade changes rounded over ~20 m).
  const sections: [number, number, number][] = [[20, 245, 0.08], [275, 495, 0.12], [525, 715, 0.16], [745, 885, 0.22]]
  for (const [a, b, grade] of sections) {
    for (let s = a; s + 10 <= b; s += 10) {
      const z0 = T.height(r.x[s], r.y[s]), z1 = T.height(r.x[s + 10], r.y[s + 10])
      const g = (z1 - z0) / (r.s[s + 10] - r.s[s])
      assert.ok(Math.abs(g - grade) < 0.003, `hill climb at s=${s}: ${(g * 100).toFixed(2)} %, map ${grade * 100} %`)
    }
  }
  assert.ok(Math.abs(T.height(r.x[0], r.y[0]) - 10) < 0.01 && Math.abs(T.height(r.x[r.n - 1], r.y[r.n - 1]) - 140) < 0.05, '10 m to 140 m')
})

test("terrain: a pothole's depth is what features.json says, and on the rock crawl its own triangles are the ground", { skip }, () => {
  const T = terrain()
  const holes = T.features.filter((f) => f.kind === 'pothole')
  const rocks = T.features.filter((f) => f.kind === 'rock')
  assert.ok(holes.length >= 20)
  const field = T.rockField
  assert.ok(field, 'the rock crawl is loaded (rock_field.bin)')
  const [ox, oy] = field.header.origin, [tx, ty] = field.header.along
  const names = new Set<string>()
  for (let k = 0; k < 4000; k++) {
    const s: number = field.header.s0 + (0.001 + 0.998 * ((k * 0.6180339887) % 1)) * field.header.cells[0] * field.header.step
    const o: number = field.header.o0 + (0.001 + 0.998 * ((k * 0.7548776662) % 1)) * field.header.cells[1] * field.header.step
    const x: number = ox + tx * s - ty * o, y: number = oy + ty * s + tx * o
    assert.equal(T.height(x, y), field.height(x, y))
    names.add(T.surface(x, y).name)
  }
  assert.deepEqual([...names].sort(), ['dirt', 'gravel', 'rock'])
  for (const f of holes) {
    const [x, y, zRoad] = f.centre
    const floor = T.height(x, y)
    assert.ok(Math.abs(zRoad - floor - f.depth) < 0.002, `${f.id}: ${((zRoad - floor) * 100).toFixed(1)} cm deep, map ${f.depth * 100} cm`)
    assert.ok(f.depth >= 0.04 - 1e-9 && f.depth <= 0.15 + 1e-9)
    // No step at the rim: the wall starts from the road surface.
    const at = (k: number) => T.height(x + Math.cos(f.yaw) * f.radii[0] * k, y + Math.sin(f.yaw) * f.radii[0] * k)
    assert.ok(Math.abs(at(0.999) - at(1.001)) < 0.002, `${f.id}: no step at the rim`)
    assert.equal(T.surface(x, y).name, f.floor_surface)
  }
  assert.equal(rocks.length, 0, 'the 52 small rocks are gone (phase 8A): the rock crawl is one field')
})

test('terrain: height is continuous across the terrain chunks\' edges', { skip }, () => {
  const T = terrain()
  let checked = 0, drivable = 0
  for (let k = 1; k < 24; k++) {
    const e = -768 + 64 * k
    if (Math.abs(e) > 600) continue
    for (let w = -580; w <= 580; w += 0.37) {
      for (const [x0, y0, dx, dy] of [[e, w, 1, 0], [w, e, 0, 1]]) {
        // The land (the chunks are land; roads and zone shapes have their own edges, drawn as such).
        const a = T.landHeight(x0 - dx * 1e-4, y0 - dy * 1e-4), b = T.landHeight(x0 + dx * 1e-4, y0 + dy * 1e-4)
        assert.ok(Math.abs(a - b) < 0.002, `jump at (${x0}, ${y0})`)
        // No step over 2 cm across 5 cm on drivable ground: where every edge of the 1 m cells either side rises
        // less than 0.3 m (the triangles' slopes are those edges' rises), a step would be the only way past 1.5 cm.
        const ix = Math.floor(x0), iy = Math.floor(y0)
        let steep = 0
        for (let a = -1; a <= 1; a++) {
          for (let b = -1; b <= 1; b++) {
            const c = T.landHeight(ix + a, iy + b)
            steep = Math.max(steep, Math.abs(T.landHeight(ix + a + 1, iy + b) - c), Math.abs(T.landHeight(ix + a, iy + b + 1) - c))
          }
        }
        if (steep < 0.3) {
          const l = T.landHeight(x0 - dx * 0.025, y0 - dy * 0.025), r = T.landHeight(x0 + dx * 0.025, y0 + dy * 0.025)
          assert.ok(Math.abs(r - l) <= 0.02, `step ${(Math.abs(r - l) * 100).toFixed(1)} cm at (${x0}, ${y0})`)
          drivable++
        }
        checked++
      }
    }
  }
  assert.ok(checked > 10000 && drivable > checked / 2)
})

test('terrain: the car starts in the yard at its height, on concrete', { skip }, () => {
  const T = terrain()
  const [x, y, z] = T.startPosition!
  assert.ok(Math.abs(T.height(x, y) - z) < 0.01, `start at ${T.height(x, y).toFixed(3)} m, map ${z} m`)
  assert.equal(T.surface(x, y).name, 'concrete')
  // Flat round it: the four wheels (1.53 m track, 2.55 m wheelbase) within 1 cm of each other.
  const hs = [[-0.765, 1.275], [0.765, 1.275], [-0.765, -1.275], [0.765, -1.275]].map(([a, b]) => T.height(x + a, y + b))
  assert.ok(Math.max(...hs) - Math.min(...hs) < 0.01)
})

test('terrain: surfaces, the sea, solids and the road network', { skip }, () => {
  const T: Terrain = terrain()
  const g: Ground = T
  // Roads: the hill climb is asphalt, its shoulder gravel; the forest trail gravel with mud patches.
  const hc = T.road('hill_climb')!
  const i = 300
  assert.equal(g.surface(hc.x[i], hc.y[i]).name, 'asphalt')
  const sh = hc.h[i] + 0.4
  assert.equal(g.surface(hc.x[i] + hc.lx[i] * sh, hc.y[i] + hc.ly[i] * sh).name, 'gravel')
  const mud = T.features.find((f) => f.kind === 'mud')!
  assert.equal(g.surface(mud.centre[0], mud.centre[1]).name, 'mud')
  assert.equal(g.surface(300, -285).name, 'asphalt') // the skid pad
  const bed = T.features.find((f) => f.kind === 'arrester_bed')!
  const bx = bed.start[0] + bed.direction[0] * 50, by = bed.start[1] + bed.direction[1] * 50
  assert.equal(g.surface(bx, by).name, 'arrester_gravel')
  assert.ok(T.sinkAt(bx, by) > 0.05)
  // The sea: open water off the coast, not on land or on the beach road.
  assert.ok(g.inSea(0, -640) && g.inSea(700, 700))
  assert.ok(!g.inSea(0, -60) && !g.inSea(0, -480))
  // Solids: the workshop in the yard (fitted to its drawing as hulls since task 10 phase 2); the same array each call (no allocation).
  const near = g.solidsNear(-21, -45.5, 2)
  assert.ok(near.some((s) => s.shape === 'box' || s.shape === 'hull'))
  assert.equal(g.solidsNear(-21, -45.5, 2), near)
  assert.equal(g.solidsNear(0, -60, 3).length, 0, 'the start is clear')
  // nearestRoad and featuresNear.
  const p = T.nearestRoad(hc.x[i] + hc.lx[i], hc.y[i] + hc.ly[i])!
  assert.equal(p.road, 'hill_climb')
  assert.ok(Math.abs(p.s - hc.s[i]) < 0.05 && Math.abs(p.offset - 1) < 0.05)
  assert.equal(T.nearestRoad(0, 0) === null || T.nearestRoad(0, 0)!.road !== '', true)
  const hole = T.features.find((f) => f.kind === 'pothole')!
  assert.ok(T.featuresNear(hole.centre[0], hole.centre[1], 1).includes(hole))
})

test('terrain: surface.png decodes to one id per 2 m cell', { skip }, () => {
  const head = JSON.parse(readFileSync(join(EXPORT, 'surface.json'), 'utf8'))
  const img = decodeGreyPng(new Uint8Array(readFileSync(join(EXPORT, 'surface.png'))), (z) => new Uint8Array(inflateSync(z)))
  assert.deepEqual([img.width, img.height], head.size)
  const ids = new Set(Object.values(head.ids) as number[])
  for (let k = 0; k < img.pixels.length; k += 97) assert.ok(ids.has(img.pixels[k]), `id ${img.pixels[k]}`)
})

test('terrain: height() is fast (1e6 random lookups under 0.8 s)', { skip }, (t) => {
  const T = terrain()
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const N = 1_000_000
  const xs = new Float64Array(N), ys = new Float64Array(N)
  // Half anywhere on the island, half on and beside the roads (the slow case).
  for (let k = 0; k < N; k++) {
    if (k % 2) { xs[k] = -600 + 1200 * rnd(); ys[k] = -600 + 1200 * rnd(); continue }
    const r = T.roads[Math.floor(rnd() * T.roads.length)]
    const i = Math.floor(rnd() * (r.n - 1)), o = (2 * rnd() - 1) * (r.h[i] + r.sh + 1)
    xs[k] = r.x[i] + r.lx[i] * o
    ys[k] = r.y[i] + r.ly[i] * o
  }
  let acc = 0
  for (let k = 0; k < 20000; k++) acc += T.height(xs[k], ys[k])
  // The best of several rounds: the other test files run at the same time, and their load is not this code's.
  let ms = Infinity
  for (let round = 0; round < 12 && (round < 3 || ms >= 800); round++) {
    const t0 = performance.now()
    for (let k = 0; k < N; k++) acc += T.height(xs[k], ys[k])
    ms = Math.min(ms, performance.now() - t0)
  }
  t.diagnostic(`${ms.toFixed(0)} ms for 1e6 lookups`)
  assert.ok(Number.isFinite(acc))
  assert.ok(ms < 800, `${ms.toFixed(0)} ms for 1e6 lookups`)
})
