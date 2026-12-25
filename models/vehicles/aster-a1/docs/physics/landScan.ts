/**
 * The pit and land scan (task 10, phase 0, step 4b): over the whole island on a 1 m grid, headless.
 *
 * (a) **Drawn against felt.** Each level of the drawn land (the terrain chunks in world/export/terrain, Draco decoded, at
 *     1, 2, 4, 8 and 16 m) against what the car feels (`height()`, terrain.ts), off the roads (the roads, pads and zones are
 *     drawn by other meshes over the land). Level 0 should be the felt land exactly; anything more than 10 cm apart is
 *     listed. The coarser levels are drawn further from the camera, but under the car too while the fine pages stream in:
 *     where they sit above the felt ground the car looks sunk, where below it floats or the void shows past an edge.
 * (b) **Cracks and missing chunks.** Every chunk at every level is there; every grid point is covered at every level; and on
 *     each edge between two chunks the skirt reaches deeper than the gap between the levels that can meet there.
 * (c) **Closed hollows.** Places a car can drive into but not out of: from the roads, the cells reachable going downhill any
 *     way and uphill no steeper than the tyres can climb on that ground (`CLIMB` × the surface's grip, *provisional*), against
 *     the cells from which a road can be reached the same way. Reachable but with no way back: a trap. Grouped into hollows,
 *     largest first, with how deep each is.
 *
 *   node --experimental-strip-types models/vehicles/aster-a1/docs/physics/landScan.ts [--out <folder>] [--climb 0.6]
 *
 * Writes <out>/summary.json, hollows.json, drawn.json (the worst places at each level), seams.json, and maps:
 * hollows.png (traps red, hollows numbered by size), level1.png and level2.png (blue: drawn below the felt ground, red: above).
 * Default out: docs/physics/land/<date>.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { loadTerrainFromDir } from '@openteardown/drive/world/terrainNode.ts'
import type { Terrain } from '@openteardown/drive/world/terrain.ts'
import { IslandMap } from './islandMap.ts'

const PACK = fileURLToPath(new URL('../../', import.meta.url))
const EXPORT = process.env.WB_EXPORT ?? join(PACK, 'world/export')
const args = process.argv.slice(2)
const opt = (name: string, or: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : or)
/** How steep a slope the car climbs, as a share of the surface's peak grip: about 0.55 on paper for a front-drive car with 62 % on the front. */
const CLIMB = Number(opt('--climb', '0.6'))
const OUT = opt('--out', join(PACK, 'docs/physics/land', new Date().toISOString().slice(0, 10)))

interface Manifest {
  terrain: {
    chunk_m: number
    levels: { lod: number; step_m: number; band_m: number }[]
    chunks: { id: string; i: number; j: number; bounds: [number, number, number, number]; skirt: [number, number, number, number]; lods: { file: string; node: string }[] }[]
  }
}

/** The drawn land of one level as a 1 m grid of heights (NaN where nothing is drawn), from the chunks' triangles. */
class Drawn {
  readonly z: Float32Array
  readonly n: number
  readonly origin: number
  constructor(n: number, origin: number) {
    this.n = n
    this.origin = origin
    this.z = new Float32Array(n * n).fill(Number.NaN)
  }
  /** Writes a triangle (build axes) onto the grid points inside it. Vertical triangles (the skirts) are skipped. */
  triangle(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number) {
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(det) < 1e-9) return
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - this.origin - 1e-9)), x1 = Math.min(this.n - 1, Math.floor(Math.max(ax, bx, cx) - this.origin + 1e-9))
    const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - this.origin - 1e-9)), y1 = Math.min(this.n - 1, Math.floor(Math.max(ay, by, cy) - this.origin + 1e-9))
    for (let gy = y0; gy <= y1; gy++) {
      const py = gy + this.origin
      for (let gx = x0; gx <= x1; gx++) {
        const px = gx + this.origin
        const l1 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / det
        const l2 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / det
        const l3 = 1 - l1 - l2
        if (l1 < -1e-7 || l2 < -1e-7 || l3 < -1e-7) continue
        this.z[gy * this.n + gx] = l1 * az + l2 * bz + l3 * cz
      }
    }
  }
}

async function loadLevels(manifest: Manifest, n: number, origin: number) {
  const require = createRequire(import.meta.url)
  const { NodeIO } = require('@gltf-transform/core')
  const { ALL_EXTENSIONS } = require('@gltf-transform/extensions')
  const draco3d = require('draco3dgltf')
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() })
  const levels = manifest.terrain.levels.map(() => new Drawn(n, origin))
  /** Which nodes each file has, to find missing ones. */
  const present = new Set<string>()
  const files = new Set<string>()
  for (const c of manifest.terrain.chunks) for (const l of c.lods) files.add(l.file)
  // Which grids each node is drawn into: a flat chunk uses its level 4 mesh at every level.
  const wantedAt = new Map<string, number[]>()
  for (const c of manifest.terrain.chunks) c.lods.forEach((l, level) => wantedAt.set(l.node, [...(wantedAt.get(l.node) ?? []), level]))
  for (const file of files) {
    const doc = await io.read(join(EXPORT, file))
    for (const node of doc.getRoot().listNodes()) {
      const name: string = node.getName()
      present.add(name)
      const into = wantedAt.get(name)
      if (!into || !node.getMesh()) continue
      const [tx, ty, tz] = node.getTranslation()
      const [sx, sy, sz] = node.getScale()
      for (const prim of node.getMesh().listPrimitives()) {
        const pos = prim.getAttribute('POSITION')
        const idx = prim.getIndices()
        const count = pos.getCount()
        const P = new Float64Array(count * 3)
        const e: number[] = []
        for (let k = 0; k < count; k++) {
          pos.getElement(k, e)
          // glTF (x, y up, z south) to build (x, y north, z up).
          P[3 * k] = tx + sx * e[0]
          P[3 * k + 1] = -(tz + sz * e[2])
          P[3 * k + 2] = ty + sy * e[1]
        }
        const I = idx.getArray()
        for (const level of new Set(into)) {
          const g = levels[level]
          for (let t = 0; t < I.length; t += 3) {
            const a = 3 * I[t], b = 3 * I[t + 1], c = 3 * I[t + 2]
            g.triangle(P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2])
          }
        }
      }
    }
  }
  const missing: string[] = []
  for (const c of manifest.terrain.chunks) c.lods.forEach((l, level) => { if (!present.has(l.node)) missing.push(`${c.id} level ${level}: ${l.node} not in ${l.file}`) })
  return { levels, missing }
}

/** Off everything drawn over the land: roads with their verges, junctions, pads, zone surfaces and features. */
function openLand(T: Terrain, x: number, y: number) {
  if (T.inSea(x, y)) return false
  const r = T.nearestRoad(x, y)
  if (r && Math.abs(r.offset) < 14) return false
  if (T.inJunction(x, y, 6)) return false
  return Math.abs(T.height(x, y) - T.landHeight(x, y)) < 1e-6
}

/**
 * The felt land on a 1 m grid of n x n points from `origin` (height, grip, open land, sea) and part (c): the closed hollows,
 * largest first, split into the shore's (floor in the water) and the pits. Exported for tests/landPits.test.ts.
 */
export function closedHollows(T: Terrain, origin: number, n: number, climb = CLIMB) {
  // Felt height, surface grip and open land, once a cell.
  const felt = new Float32Array(n * n)
  const grip = new Float32Array(n * n)
  const open = new Uint8Array(n * n)
  const sea = new Uint8Array(n * n)
  for (let gy = 0; gy < n; gy++) {
    for (let gx = 0; gx < n; gx++) {
      const x = gx + origin, y = gy + origin, k = gy * n + gx
      felt[k] = T.height(x, y)
      grip[k] = T.surface(x, y).peak
      sea[k] = T.inSea(x, y) ? 1 : 0
      open[k] = openLand(T, x, y) ? 1 : 0
    }
  }
  // (c) closed hollows. Moves between the 8 neighbours: downhill always, uphill up to CLIMB × grip.
  const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
  const land = (k: number) => !sea[k]
  const canMove = (from: number, to: number, dist: number) => {
    const rise = (felt[to] - felt[from]) / dist
    return rise <= climb * Math.min(grip[from], grip[to])
  }
  const reach = (forward: boolean) => {
    const seen = new Uint8Array(n * n)
    const queue = new Int32Array(n * n)
    let head = 0, tail = 0
    for (let k = 0; k < n * n; k++) {
      const x = (k % n) + origin, y = Math.floor(k / n) + origin
      if (land(k) && !open[k] && T.nearestRoad(x, y) && Math.abs(T.nearestRoad(x, y)!.offset) < 4) { seen[k] = 1; queue[tail++] = k }
    }
    while (head < tail) {
      const k = queue[head++]
      const gx = k % n, gy = (k / n) | 0
      for (const [dx, dy] of N8) {
        const nx = gx + dx, ny = gy + dy
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue
        const m = ny * n + nx
        if (seen[m] || !land(m)) continue
        const dist = dx && dy ? Math.SQRT2 : 1
        if (forward ? canMove(k, m, dist) : canMove(m, k, dist)) { seen[m] = 1; queue[tail++] = m }
      }
    }
    return seen
  }
  const into = reach(true)
  const outOf = reach(false)
  const trap = new Uint8Array(n * n)
  let traps = 0, reachable = 0
  for (let k = 0; k < n * n; k++) {
    if (into[k]) reachable++
    if (into[k] && !outOf[k]) { trap[k] = 1; traps++ }
  }
  // Group the traps.
  const label = new Int32Array(n * n).fill(-1)
  const hollows: { id: number; cells: number; x: number; y: number; floor: number; rim: number; depth: number; steepest: number; surface: string }[] = []
  const stack: number[] = []
  for (let k = 0; k < n * n; k++) {
    if (!trap[k] || label[k] >= 0) continue
    const id = hollows.length
    let cells = 0, sx = 0, sy = 0, floor = Infinity, floorK = k, rim = -Infinity, steepest = 0
    stack.push(k)
    label[k] = id
    while (stack.length) {
      const c = stack.pop()!
      cells++
      const gx = c % n, gy = (c / n) | 0
      sx += gx; sy += gy
      if (felt[c] < floor) { floor = felt[c]; floorK = c }
      for (const [dx, dy] of N8) {
        const nx = gx + dx, ny = gy + dy
        if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue
        const m = ny * n + nx
        if (trap[m]) {
          if (label[m] < 0) { label[m] = id; stack.push(m) }
        } else if (land(m)) {
          rim = Math.max(rim, felt[m])
          steepest = Math.max(steepest, (felt[m] - felt[c]) / (dx && dy ? Math.SQRT2 : 1))
        }
      }
    }
    const fx = (floorK % n) + origin, fy = Math.floor(floorK / n) + origin
    hollows.push({ id, cells, x: Math.round(sx / cells) + origin, y: Math.round(sy / cells) + origin, floor: Math.round(floor * 100) / 100, rim: Math.round(rim * 100) / 100,
      depth: Math.round((rim - floor) * 100) / 100, steepest: Math.round(steepest * 100) / 100, surface: T.surface(fx, fy).name })
  }
  hollows.sort((a, b) => b.cells - a.cells)
  // A hollow whose floor is the shore's water is the sea's edge (the simulation puts the car back from there), not a pit.
  const shore = hollows.filter((h) => h.surface === 'water')
  const pits = hollows.filter((h) => h.surface !== 'water')
  return { felt, grip, open, sea, trap, label, hollows, traps, reachable, shore, pits }
}

/** The grid the scan uses for this export's terrain: every whole metre the height map covers. */
export function scanGrid(T: Terrain) {
  const hh = T.heightHeader
  const origin = Math.ceil(hh.origin[0])
  return { origin, n: Math.floor(hh.origin[0] + (hh.size[0] - 1) * hh.cell) - origin + 1 }
}

async function main() {
  const t0 = Date.now()
  mkdirSync(OUT, { recursive: true })
  const T = loadTerrainFromDir(EXPORT)
  const manifest: Manifest = JSON.parse(readFileSync(join(EXPORT, 'world.json'), 'utf8'))
  const { origin, n } = scanGrid(T)
  console.log(`grid ${n} x ${n} from ${origin} m`)
  const { levels, missing } = await loadLevels(manifest, n, origin)
  console.log(`drawn land loaded (${((Date.now() - t0) / 1000).toFixed(0)} s); missing nodes ${missing.length}`)

  const { felt, grip, open, sea, trap, label, hollows, traps, reachable, shore, pits } = closedHollows(T, origin, n)
  console.log(`felt ground sampled (${((Date.now() - t0) / 1000).toFixed(0)} s)`)

  // (a) drawn against felt, per level, on open land.
  const drawnReport = levels.map((g, level) => {
    let cells = 0, over10 = 0, over50 = 0, holes = 0, above = 0, below = 0
    const worst: { x: number; y: number; diff: number }[] = []
    for (let k = 0; k < n * n; k++) {
      if (sea[k]) continue
      const z = g.z[k]
      if (Number.isNaN(z)) { holes++; continue }
      if (!open[k]) continue
      cells++
      const d = z - felt[k]
      const a = Math.abs(d)
      if (a > 0.1) over10++
      if (a > 0.5) over50++
      if (d > 0.1) above++
      if (d < -0.1) below++
      if (a > 0.1) worst.push({ x: (k % n) + origin, y: Math.floor(k / n) + origin, diff: Math.round(d * 1000) / 1000 })
    }
    worst.sort((p, q) => Math.abs(q.diff) - Math.abs(p.diff))
    const spaced: typeof worst = []
    for (const w of worst) {
      if (spaced.length >= 25) break
      if (spaced.every((s) => Math.hypot(s.x - w.x, s.y - w.y) > 30)) spaced.push(w)
    }
    const step = manifest.terrain.levels[level].step_m
    return { level, step, landCells: cells, over10cm: over10, over50cm: over50, drawnAbove: above, drawnBelow: below, uncoveredLandCells: holes,
      share10: Math.round((over10 / Math.max(1, cells)) * 10000) / 100, worst: worst[0]?.diff ?? 0, worstPlaces: spaced }
  })
  for (const r of drawnReport) console.log(`level ${r.level} (${r.step} m): ${r.over10cm} cells over 10 cm (${r.share10} %), ${r.over50cm} over 50 cm, worst ${r.worst} m, uncovered ${r.uncoveredLandCells}`)

  // (b) seams: on each shared edge, the largest gap between two neighbouring levels against the shallower skirt.
  const seams: { a: string; b: string; levels: [number, number]; gap: number; skirt: number }[] = []
  const byIJ = new Map(manifest.terrain.chunks.map((c) => [`${c.i}_${c.j}`, c]))
  const C = manifest.terrain.chunk_m
  for (const c of manifest.terrain.chunks) {
    for (const [di, dj, side, other] of [[1, 0, 1, 3], [0, 1, 2, 0]] as const) {
      const d = byIJ.get(`${c.i + di}_${c.j + dj}`)
      if (!d) continue
      for (let la = 0; la < levels.length; la++) {
        for (const lb of [la - 1, la + 1]) {
          if (lb < 0 || lb >= levels.length) continue
          // Points along the edge, inside each chunk by half a metre (on the edge both grids hold the same cell).
          let gap = 0
          for (let s = 0; s <= C; s++) {
            const ex = di ? c.bounds[2] : c.bounds[0] + s, ey = di ? c.bounds[1] + s : c.bounds[3]
            const gx = Math.round(ex - origin), gy = Math.round(ey - origin)
            if (gx < 0 || gy < 0 || gx >= n || gy >= n) continue
            const k = gy * n + gx
            const za = levels[la].z[k], zb = levels[lb].z[k]
            if (Number.isNaN(za) || Number.isNaN(zb)) continue
            gap = Math.max(gap, Math.abs(za - zb))
          }
          const skirt = Math.min(c.skirt[side], d.skirt[other])
          if (gap > skirt) seams.push({ a: c.id, b: d.id, levels: [la, lb], gap: Math.round(gap * 1000) / 1000, skirt })
        }
      }
    }
  }
  console.log(`seams where the gap is deeper than the skirt: ${seams.length}`)

  console.log(`pits on the land: ${pits.length} (${pits.reduce((a, h) => a + h.cells, 0)} cells); shore: ${shore.length}; hollows: ${hollows.length}, ${traps} trap cells of ${reachable} reachable (${((traps / reachable) * 100).toFixed(1)} %)`)

  // Maps.
  const hm = new IslandMap(T)
  const pitOf = new Set(pits.map((h) => h.id))
  for (let k = 0; k < n * n; k++) if (trap[k]) hm.tint((k % n) + origin, Math.floor(k / n) + origin, pitOf.has(label[k]) ? [230, 30, 30] : [150, 90, 200], pitOf.has(label[k]) ? 0.9 : 0.5)
  hm.dots(pits.slice(0, 10).map((h) => ({ x: h.x, y: h.y, colour: [255, 255, 255] as [number, number, number], radius: 4 })))
  hm.save(join(OUT, 'hollows.png'))
  for (const level of [1, 2]) {
    const m = new IslandMap(T)
    const g = levels[level]
    for (let k = 0; k < n * n; k++) {
      if (!open[k] || Number.isNaN(g.z[k])) continue
      const d = g.z[k] - felt[k]
      if (Math.abs(d) < 0.1) continue
      const a = Math.min(1, Math.abs(d) / 1.0)
      m.tint((k % n) + origin, Math.floor(k / n) + origin, d > 0 ? [230, 30, 30] : [30, 60, 230], 0.3 + 0.7 * a)
    }
    m.save(join(OUT, `level${level}.png`))
  }

  const summary = {
    date: new Date().toISOString(), climb: CLIMB, grid: { n, origin, cell: 1 },
    missingNodes: missing.length, missing: missing.slice(0, 20),
    drawn: drawnReport.map(({ worstPlaces, ...r }) => r),
    seamsOverSkirt: seams.length,
    hollows: { count: hollows.length, trapCells: traps, reachableCells: reachable, shore: shore.length, shoreCells: shore.reduce((a, h) => a + h.cells, 0) },
    pits: { count: pits.length, cells: pits.reduce((a, h) => a + h.cells, 0), over20cells: pits.filter((h) => h.cells >= 20).length, deeper1m: pits.filter((h) => h.depth > 1).length,
      bySurface: Object.fromEntries([...new Set(pits.map((h) => h.surface))].map((k) => [k, pits.filter((h) => h.surface === k).length])), largest: pits.slice(0, 10) },
    seconds: Math.round((Date.now() - t0) / 1000),
  }
  writeFileSync(join(OUT, 'summary.json'), JSON.stringify(summary, null, 2))
  writeFileSync(join(OUT, 'hollows.json'), JSON.stringify(hollows, null, 1))
  writeFileSync(join(OUT, 'drawn.json'), JSON.stringify(drawnReport.map((r) => ({ level: r.level, worstPlaces: r.worstPlaces })), null, 1))
  writeFileSync(join(OUT, 'seams.json'), JSON.stringify(seams.slice(0, 500), null, 1))
  console.log(JSON.stringify(summary, null, 2))
  console.log(`written to ${OUT}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === resolve(process.argv[1]).toLowerCase()) await main()
