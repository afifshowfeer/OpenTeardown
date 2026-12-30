/**
 * The island as the tyre feels it: `Ground` (ground.ts) built from the world export (world/export/: height.bin,
 * surface.png, roads.json, features.json, scatter.json), so that what the physics stands on is what is drawn.
 *
 * - Land: height.bin, interpolated on the very triangles of the terrain mesh (LOD0 chunks and the Blender mesh both
 *   split each 1 m cell along its south-west to north-east diagonal), not bilinear, so physics and drawing agree.
 * - Roads: each road's ribbon as wb/roads.py draws it (crown and camber, the flat middle where a road has no crown
 *   vertex, shoulder, skirt; widened bends from roads.json's widths), its kerbs and pavements, and the zone features
 *   on it (terrainRoads.ts). Junction discs and the two pads of layout.PADS as wb/roads.disc / pad draw them.
 * - Zone features from features.json with the formulas their meshes are made from: potholes, rocks, ruts, speed
 *   bumps and tables, washboard, rough gravel and dirt (roughness.ts), puddles (the hollow; water_level is kept in the feature), mud (surface only), the
 *   hill-start ramp and its kerbs, the yard's apron slab, the lookout's car park and terrace, the corner pavements and
 *   aprons, the escape lane's bed and edging, the skid pad's gravel run-off. Dips and crests are already in
 *   roads.json's heights (in_roads_json) and are not added again; paint (marking, stop_line) has no height.
 * - Where several surfaces overlap, the highest is the one a tyre (and a ray cast down onto the drawn meshes) meets.
 *
 * Every lookup is O(1)-ish: a 4 m grid lists the few shapes over each cell, and nothing is allocated per call.
 * No 3D code: runs under node (tests) and in the browser (loadTerrain).
 */

import { hull, movable, type Ground, type MovableSpec, type Solid, type SurfaceGrip } from './ground.ts'
import { decodeGreyPngAsync, inflateAsync, unpackHeights } from './terrainPng.ts'
import { RockField, type RockFieldHeader } from './rockField.ts'
import {
  addKerb, Ask, BACK, buildRoad, evalSegment, IBR, insidePoly, invBilinear, KIND_WIDTH, OUTER, roadFormula, RoadHit, roadMod, roughMod, segmentBoxes,
  type RoadModel,
} from './terrainRoads.ts'
import { LOW, lowThingHeight, makeTop, solidHeight, topReach, type LowThing, type Top } from './lowThings.ts'
import { gritTile, roughPatches } from './roughness.ts'
import { worldFile } from './worldFiles.ts'
import type { Feature, HeightHeader, RoadsJson, ScatterJson, SurfaceHeader, TerrainData } from './terrainTypes.ts'
import { length2 } from './lengths.ts'

export type { Feature, TerrainData } from './terrainTypes.ts'

/** layout.PADS (wb/layout.py): not in the export's JSON, drawn by wb/roads.pad. */
const PADS = [
  { name: 'workshop_yard', surface: 'concrete', centre: [0, -60], z: 10, rect: [60, 40] as [number, number] },
  { name: 'skid_pad', surface: 'asphalt', centre: [300, -285], z: 6, circle: 45 },
]
const LIFT = 0.004 // wb/roads.LIFT
const PAD_FALL = 0.005 // the rect pad falls 0.5 % from its middle line (wb/roads.pad)
const PAD_NODES = ['yard_', 'pad_']
/** Open sea: the surface is this far under the sea (Z = 0), about a wheel's radius of water. */
export const SEA_DEPTH = 0.25
const CELL = 4 // metres: the shape grid
const NEAR_CELL = 8
const SLACK = 1e-3 // m
const NEAR_REACH = 15 // nearestRoad answers within this far beyond a road's edge
// Town corner kerbs and pavements (wb/zones/town.PROFILE): (offset, height over the carriageway edge).
const TOWN_KERB = [0, 0, 0.02, 0.12, 0.15, 0.12, 2.55, 0.168, 2.55 + BACK[0], 0.168 - BACK[1]]
const RUNOFF = { inner: 45.05, outer: 56.55, lift: 0.03, tuck: 0.08 } // wb/zones/skid_pad_build.runoff

const T_SEG = 1, T_DISC = 2, T_RECT = 3, T_POLY = 4, T_RAMP = 5, T_BED = 6, T_CKERB = 7, T_FAN = 8, T_ROCK = 9, T_RUNOFF = 10, T_LOW = 11
const SHIFT = 24
const MASK = (1 << SHIFT) - 1

/** A road leaving a junction disc (wb/roads.junction_legs): its direction, the distance along it and its rise from
 * the node at each point, its half-width plus shoulder, half-width and camber; the direction's cosine and sine and
 * the leg's angular width at the radius where it starts to shrink. */
interface Leg { ang: number; ca: number; sa: number; width: number; d: Float64Array; dz: Float64Array; hw: number; half: number; cam: number }
interface Disc { x: number; y: number; z: number; r: number; crown: number; surface: number; legs?: Leg[] }
/** wb/roads.LEG_EPS, rad: how closely a junction disc follows a leg across that leg's width. */
const LEG_EPS = 0.05

/** wb/roads.LEG_HOLD, m inside the rim: below it a leg's angular width shrinks towards the centre (no kink there). */
const LEG_HOLD = 2.2

/**
 * wb/roads.leg_rise: the disc's height above its node at (dx, dy) from its centre, blended from its legs. `rfull` is
 * the radius from which a leg keeps its angular width. The physics asks this thousands of times a frame when the car
 * stands on a junction, so what can be is worked out once per leg.
 */
function legRise(legs: Leg[], dx: number, dy: number, rfull: number): number {
  const r = length2(dx, dy)
  const a = Math.atan2(dy, dx)
  let num = 0
  let den = 1e-9
  for (let k = 0; k < legs.length; k++) {
    const leg = legs[k]
    let off = Math.abs(a - leg.ang)
    if (off > Math.PI) off = Math.abs(off - 2 * Math.PI)
    const width = r < rfull ? (leg.width * r) / rfull : Math.atan2(leg.hw, r)
    const e = off > width ? off - width : 0
    const w = 1 / (e * e + LEG_EPS * LEG_EPS)
    const { d, dz } = leg
    const n = d.length - 1
    const along = Math.max(dx * leg.ca + dy * leg.sa, 0)
    const lat = Math.abs(dy * leg.ca - dx * leg.sa)
    let h: number
    if (along <= d[0]) h = dz[0]
    else if (along >= d[n]) h = dz[n]
    else {
      let i = 1
      while (d[i] < along) i++
      h = dz[i - 1] + ((along - d[i - 1]) / (d[i] - d[i - 1])) * (dz[i] - dz[i - 1])
    }
    h -= leg.cam * Math.min(lat, leg.half) + 0.04 * Math.max(lat - leg.half, 0)
    num += w * h
    den += w
  }
  return num / den
}

function insideDisc(discs: Disc[], which: number[], x: number, y: number): boolean {
  for (const j of which) {
    const d = discs[j]
    if ((x - d.x) ** 2 + (y - d.y) ** 2 < d.r * d.r) return true
  }
  return false
}

interface RectPad { x0: number; x1: number; y0: number; y1: number; z: number; cy: number; fall: number; surface: number }
interface PolyPad { poly: Float64Array; a: number; gx: number; gy: number; fall: number; my: number; surface: number }
interface Ramp { ox: number; oy: number; ca: number; sa: number; base: number; ps: Float64Array; pz: Float64Array; inner: number; half: number; kh: number; taper: number; surface: number }
interface Bed {
  sx: number; sy: number; dx: number; dy: number; hw: number; length: number; pd: Float64Array; pz: Float64Array
  sinkD: Float64Array; sinkZ: Float64Array; edge: number; edgeW: number; edgeStart: [number, number]; surface: number; edgeSurface: number
}
interface CornerSeg { x0: number; y0: number; x1: number; y1: number; nx0: number; ny0: number; nx1: number; ny1: number; z0: number; z1: number; kerb: number; pave: number }
interface Fan { ax: number; ay: number; az: number; bx: number; by: number; bz: number; cx: number; cy: number; cz: number; surface: number }
interface Rock { cx: number; cy: number; ca: number; sa: number; a: number; b: number; h: number; exp: number; lobes: number[]; tau: number; psi: number; road: number; row: number; baseZ: number; surface: number; /** No part of it is further out than this, in its radii. */ wide: number }
interface Box { x0: number; y0: number; x1: number; y1: number }

/** Where a query point is on the road network. */
export interface RoadPlace { road: string; s: number; offset: number }

function lerpTable(xs: Float64Array, ys: Float64Array, x: number): number {
  const n = xs.length
  if (x <= xs[0]) return ys[0]
  if (x >= xs[n - 1]) return ys[n - 1]
  let lo = 0, hi = n - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (xs[m] <= x) lo = m
    else hi = m
  }
  return ys[lo] + ((ys[hi] - ys[lo]) * (x - xs[lo])) / (xs[hi] - xs[lo])
}

/** Quadratic through the three nearest samples: the escape lane's profile is a sag curve sampled every 5 m. */
function quadTable(xs: Float64Array, ys: Float64Array, x: number): number {
  const n = xs.length
  if (n < 3) return lerpTable(xs, ys, x)
  let i = 0
  while (i < n - 2 && xs[i + 1] < x) i++
  if (i > 0 && i === n - 2) i = n - 3
  else if (i > 0 && x - xs[i] < xs[i + 1] - x) i--
  const x0 = xs[i], x1 = xs[i + 1], x2 = xs[i + 2]
  const l0 = ((x - x1) * (x - x2)) / ((x0 - x1) * (x0 - x2))
  const l1 = ((x - x0) * (x - x2)) / ((x1 - x0) * (x1 - x2))
  const l2 = ((x - x0) * (x - x1)) / ((x2 - x0) * (x2 - x1))
  return ys[i] * l0 + ys[i + 1] * l1 + ys[i + 2] * l2
}

/** A uniform grid of item codes (compressed rows), built from (cell, code) pairs. */
/** Where a collision file's pieces end (its tops start): wb/collision.py `encode`. */
function piecesEnd(v: DataView): number {
  let o = 4
  for (let i = 0, n = v.getInt32(0, true); i < n; i++) {
    const flag = v.getUint8(o + 2)
    o += 15 + ((flag & 127) - 1) * (flag & 128 ? 2 : 4)
  }
  return o
}

class CellGrid {
  readonly ox: number
  readonly cell: number
  readonly n: number
  start: Int32Array
  items: Int32Array
  private pairs: number[] = []

  constructor(half: number, cell: number) {
    this.ox = -half
    this.cell = cell
    this.n = Math.ceil((2 * half) / cell)
    this.start = new Int32Array(0)
    this.items = new Int32Array(0)
  }

  add(code: number, x0: number, y0: number, x1: number, y1: number): void {
    const c0 = Math.max(0, Math.floor((x0 - this.ox) / this.cell)), c1 = Math.min(this.n - 1, Math.floor((x1 - this.ox) / this.cell))
    const r0 = Math.max(0, Math.floor((y0 - this.ox) / this.cell)), r1 = Math.min(this.n - 1, Math.floor((y1 - this.ox) / this.cell))
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.pairs.push(r * this.n + c, code)
  }

  finish(): void {
    const nc = this.n * this.n
    const count = new Int32Array(nc + 1)
    const p = this.pairs
    for (let k = 0; k < p.length; k += 2) count[p[k] + 1]++
    for (let k = 0; k < nc; k++) count[k + 1] += count[k]
    const items = new Int32Array(p.length / 2)
    const fill = count.slice(0, nc)
    for (let k = 0; k < p.length; k += 2) items[fill[p[k]]++] = p[k + 1]
    this.start = count
    this.items = items
    this.pairs = []
  }

  /** Back to taking more (`add`, then `finish` again): what it holds already is kept. */
  reopen(): void {
    const p: number[] = []
    for (let c = 0, nc = this.n * this.n; c < nc; c++) for (let k = this.start[c]; k < this.start[c + 1]; k++) p.push(c, this.items[k])
    this.pairs = p
  }

  /** Index of the cell holding (x, y), or -1 outside the grid. */
  cellOf(x: number, y: number): number {
    const c = Math.floor((x - this.ox) / this.cell), r = Math.floor((y - this.ox) / this.cell)
    if (c < 0 || r < 0 || c >= this.n || r >= this.n) return -1
    return r * this.n + c
  }
}

export class Terrain implements Ground {
  readonly heightHeader: HeightHeader
  readonly surfaceHeader: SurfaceHeader
  readonly roads: RoadModel[]
  readonly features: Feature[]
  readonly solids: Solid[] = []
  /** Where each scatter kind's solids start in `solids` (index, kind), for the collision audit's labels. */
  readonly scatterRuns: [number, string][] = []
  /** The pieces from collision.bin: where they start in `solids`, and each one's drawn object (for the collision audit). */
  fitted: { start: number; objects: string[]; index: Uint16Array } | null = null
  /** The same for the sights' collision file (collision_sights.bin, task 10 phase 3). */
  fittedLate: { start: number; objects: string[]; index: Uint16Array } | null = null
  /** Grips by surface id. */
  readonly grips: SurfaceGrip[] = []
  readonly surfaceIds: Record<string, number>
  /** Cones and light props ("movable" in features.json), which the car can knock over. */
  readonly movables: MovableSpec[] = []
  readonly startPosition: [number, number, number] | null = null

  private hgt: Float32Array
  private hn: number
  private hox: number
  private hoy: number
  private hcell: number
  private sid: Uint8Array
  private sw: number
  private sh: number
  private sox: number
  private soy: number
  private scell: number
  private grid: CellGrid
  private nearGrid: CellGrid
  private featGrid: CellGrid
  private solidGrid: CellGrid
  private segRoad: Int32Array = new Int32Array(0)
  private segRow: Int32Array = new Int32Array(0)
  /** Per piece of road: the box round it (min x, max x, min y, max y), then the lines along its two rows, as
   * a·x + b·y, at least c past the first and at most c past the second (SLACK m to spare). */
  private segCut: Float64Array = new Float64Array(0)
  private discs: Disc[] = []
  private rects: RectPad[] = []
  private polys: PolyPad[] = []
  private ramps: Ramp[] = []
  private beds: Bed[] = []
  /** Puddles' water: centre, axes' cos and sin, radii and the water's level (features.json "puddle"). */
  private pools: { x: number; y: number; c: number; s: number; a: number; b: number; level: number }[] = []
  private corners: CornerSeg[] = []
  private fans: Fan[] = []
  private rocks: Rock[] = []
  /** Small stones, logs and stumps lying about. */
  readonly lowThings: LowThing[] = []
  /** The sights' climbable tops' extents (buildTops), for the collision audit's fine ground (docs/collision/solids.ts). */
  readonly topBoxes: { x0: number; y0: number; x1: number; y1: number }[] = []
  private solidBox: Box[] = []
  private featBox: Box[] = []
  private solidStamp: Int32Array = new Int32Array(0)
  private featStamp: Int32Array = new Int32Array(0)
  private stamp = 0
  private solidOut: Solid[] = []
  private featOut: Feature[] = []
  private qz = 0
  private qsurf = -1
  private qroad = false
  /** Zone 4's rock crawl (rockField.ts): inside its rectangle it is the ground, before anything else. */
  readonly rockField: RockField | null = null
  private fieldIds = new Int32Array(0)
  private gravelId = 0
  private runoff = -1

  constructor(data: TerrainData) {
    const hh = data.heightHeader
    this.heightHeader = hh
    this.surfaceHeader = data.surfaceHeader
    this.features = data.features
    this.hn = hh.size[0]
    if (hh.size[0] !== hh.size[1]) throw new Error('height.bin must be square')
    this.hox = hh.origin[0]
    this.hoy = hh.origin[1]
    this.hcell = hh.cell
    this.hgt = new Float32Array(data.heights.length)
    for (let i = 0; i < data.heights.length; i++) this.hgt[i] = hh.min + data.heights[i] * hh.step
    const sh = data.surfaceHeader
    this.sid = data.surfaceIds
    this.sw = sh.size[0]
    this.sh = sh.size[1]
    this.sox = sh.origin[0]
    this.soy = sh.origin[1]
    this.scell = sh.cell
    this.surfaceIds = { ...sh.ids }
    for (const [name, spec] of Object.entries(sh.surfaces)) {
      this.grips[spec.id] = { id: spec.id, name, peak: spec.peak, slide: spec.slide, rolling: spec.rolling }
    }
    const half = Math.max(Math.abs(hh.origin[0]), Math.abs(hh.origin[0] + (hh.size[0] - 1) * hh.cell)) + 160
    this.grid = new CellGrid(half, CELL)
    this.nearGrid = new CellGrid(half, NEAR_CELL)
    this.featGrid = new CellGrid(half, NEAR_CELL)
    this.solidGrid = new CellGrid(half, NEAR_CELL)
    const start = data.features.find((f) => f.kind === 'start')
    if (start) this.startPosition = [start.position[0], start.position[1], start.position[2]]

    this.gravelId = this.idOf('gravel')
    if (data.rockField) {
      this.rockField = new RockField(data.rockField.header as RockFieldHeader, data.rockField.bytes)
      this.fieldIds = Int32Array.from(this.rockField.header.surfaces, (n) => this.idOf(n))
    }
    this.roads = data.roads.roads.map((r, i) => buildRoad(r, i, (n) => this.idOf(n)))
    this.buildRoadFeatures(data.features)
    for (const f of data.features) {
      if (f.kind !== 'puddle' || typeof f.water_level !== 'number') continue
      this.pools.push({ x: f.centre[0], y: f.centre[1], c: Math.cos(f.yaw), s: Math.sin(f.yaw), a: f.radii[0], b: f.radii[1], level: f.water_level })
    }
    this.buildRoadItems()
    this.buildJunctions(data.roads)
    this.buildPads()
    this.buildZoneShapes(data.features)
    this.buildLowThings(data.scatter ?? null)
    this.buildTops(data.collision ?? null)
    this.buildTops(data.collisionLate ?? null)
    this.grid.finish()
    this.nearGrid.finish()
    this.buildSolids(data.features, data.scatter ?? null, data.collision ?? null, data.collisionLate ?? null)
    this.buildFeatureIndex(data.features)
  }

  // ---------------------------------------------------------------- Ground

  height(x: number, y: number): number {
    Ask.surface = false
    this.query(x, y)
    Ask.surface = true
    return this.qz
  }

  surface(x: number, y: number): SurfaceGrip {
    this.query(x, y)
    const id = this.qsurf >= 0 ? this.qsurf : this.landSurfaceId(x, y)
    return this.grips[id] ?? this.grips[this.surfaceIds.grass]
  }

  inSea(x: number, y: number): boolean {
    this.query(x, y)
    return this.qz < -SEA_DEPTH
  }

  /** Solids whose footprint comes within `radius` of (x, y). The array is reused by the next call. */
  solidsNear(x: number, y: number, radius: number): Solid[] {
    const out = this.solidOut
    out.length = 0
    this.collect(this.solidGrid, this.solidBox, this.solidStamp, x, y, radius, (k) => out.push(this.solids[k]))
    return out
  }

  // ---------------------------------------------------------------- more for the game

  /** The bare land (height.bin on the terrain mesh's triangles), without roads or features. */
  landHeight(x: number, y: number): number {
    const n = this.hn
    let fx = (x - this.hox) / this.hcell, fy = (y - this.hoy) / this.hcell
    fx = fx < 0 ? 0 : fx > n - 1 ? n - 1 : fx
    fy = fy < 0 ? 0 : fy > n - 1 ? n - 1 : fy
    let c = Math.floor(fx), r = Math.floor(fy)
    if (c > n - 2) c = n - 2
    if (r > n - 2) r = n - 2
    const u = fx - c, v = fy - r
    const k = r * n + c
    const h = this.hgt
    const h00 = h[k], h01 = h[k + 1], h10 = h[k + n], h11 = h[k + n + 1]
    // Triangles (r,c)-(r,c+1)-(r+1,c+1) and (r,c)-(r+1,c+1)-(r+1,c): bake_terrain.lod_grid, land.terrain_object.
    return u >= v ? h00 + u * (h01 - h00) + v * (h11 - h01) : h00 + v * (h10 - h00) + u * (h11 - h10)
  }

  /** The surface id surface.png gives at (x, y) (nearest 2 m cell). */
  landSurfaceId(x: number, y: number): number {
    let c = Math.round((x - this.sox) / this.scell), r = Math.round((y - this.soy) / this.scell)
    c = c < 0 ? 0 : c >= this.sw ? this.sw - 1 : c
    r = r < 0 ? 0 : r >= this.sh ? this.sh - 1 : r
    return this.sid[(this.sh - 1 - r) * this.sw + c]
  }

  /**
   * Height of standing water's surface at (x, y), m: a puddle's level (its outline grown by `reach` m), or the sea's (0) out
   * at sea; −Infinity where dry.
   * For splashes (sim/effects.ts), not for the physics.
   */
  waterLevel(x: number, y: number, reach = 0): number {
    for (const p of this.pools) {
      const dx = x - p.x, dy = y - p.y
      const u = (dx * p.c + dy * p.s) / (p.a + reach), v = (-dx * p.s + dy * p.c) / (p.b + reach)
      if (u * u + v * v < 1) return p.level
    }
    return this.inSea(x, y) ? 0 : -Infinity
  }

  /** How far a tyre sinks into the escape lane's loose gravel at (x, y) (features.json arrester_bed "sink"); 0 elsewhere. */
  sinkAt(x: number, y: number): number {
    for (const b of this.beds) {
      const px = x - b.sx, py = y - b.sy
      const d = px * b.dx + py * b.dy, v = -px * b.dy + py * b.dx
      if (d >= 0 && d <= b.length && Math.abs(v) <= b.hw) return lerpTable(b.sinkD, b.sinkZ, d)
    }
    return 0
  }

  /** The road nearest to (x, y) within NEAR_REACH (15 m) of its edge: arc length along it and offset (+ left). */
  nearestRoad(x: number, y: number): RoadPlace | null {
    const g = this.nearGrid
    const cell = g.cellOf(x, y)
    if (cell < 0) return null
    let best = -1, bestD = Infinity, bestT = 0
    for (let k = g.start[cell]; k < g.start[cell + 1]; k++) {
      const seg = g.items[k]
      const r = this.roads[this.segRoad[seg]], i = this.segRow[seg]
      const bx = r.x[i + 1] - r.x[i], by = r.y[i + 1] - r.y[i]
      let t = ((x - r.x[i]) * bx + (y - r.y[i]) * by) / (bx * bx + by * by)
      t = t < 0 ? 0 : t > 1 ? 1 : t
      const d = length2(x - r.x[i] - t * bx, y - r.y[i] - t * by) - (r.h[i] + t * (r.h[i + 1] - r.h[i]))
      if (d < bestD) { bestD = d; best = seg; bestT = t }
    }
    if (best < 0) return null
    const r = this.roads[this.segRoad[best]], i = this.segRow[best]
    if (evalSegment(r, i, x, y)) return { road: r.name, s: RoadHit.s, offset: RoadHit.o }
    roadFormula(r, i, x, y)
    if (bestD > r.sh + NEAR_REACH) return null
    return { road: r.name, s: r.s[i] + bestT * (r.s[i + 1] - r.s[i]), offset: RoadHit.o }
  }

  /** Features (features.json entries) whose extent comes within `radius` of (x, y). The array is reused. */
  featuresNear(x: number, y: number, radius: number): Feature[] {
    const out = this.featOut
    out.length = 0
    this.collect(this.featGrid, this.featBox, this.featStamp, x, y, radius, (k) => out.push(this.features[k]))
    return out
  }

  /** Whether (x, y) lies on a junction disc (where roads meet), or within `margin` metres of one. */
  inJunction(x: number, y: number, margin = 0): boolean {
    for (const d of this.discs) {
      if (d.legs && (x - d.x) ** 2 + (y - d.y) ** 2 < (d.r + margin) ** 2) return true
    }
    return false
  }

  road(name: string): RoadModel | undefined {
    return this.roads.find((r) => r.name === name)
  }

  idOf(name: string): number {
    const id = this.surfaceHeader.ids[name]
    if (id === undefined) throw new Error(`unknown surface ${name}`)
    return id
  }

  // ---------------------------------------------------------------- the query

  private query(x: number, y: number): void {
    const field = this.rockField
    if (field !== null) {
      // On the rock crawl its triangles are the ground (the track and the land under it are drawn below it).
      const h = field.height(x, y)
      if (h === h) {
        this.qz = h
        this.qsurf = Ask.surface ? this.fieldIds[field.surfaceCode(x, y)] : -1
        this.qroad = false
        this.runoff = -1
        return
      }
    }
    let best = this.landHeight(x, y)
    let surf = -1
    this.qroad = false
    this.runoff = -1
    const g = this.grid
    const cell = g.cellOf(x, y)
    if (cell >= 0) {
      const items = g.items
      for (let k = g.start[cell], end = g.start[cell + 1]; k < end; k++) {
        const code = items[k]
        const type = code >>> SHIFT
        const idx = code & MASK
        let z = -Infinity
        let s = -1
        switch (type) {
          case T_SEG: {
            // Inside a junction disc the disc is the surface (wb/roads.carriageway sinks the road under it).
            // Most pieces of road in a cell end here: the point is outside the box round it, or not between its two rows.
            const c = this.segCut, b = idx * 10
            if (x < c[b] || x > c[b + 1] || y < c[b + 2] || y > c[b + 3]
              || c[b + 4] * x + c[b + 5] * y < c[b + 6] || c[b + 7] * x + c[b + 8] * y > c[b + 9]) break
            const road = this.roads[this.segRoad[idx]]
            const jd = road.junctionDiscs
            if (jd && insideDisc(this.discs, jd, x, y)) break
            if (evalSegment(road, this.segRow[idx], x, y)) {
              z = RoadHit.z
              s = RoadHit.surface
              if (!RoadHit.verge) this.qroad = true
            }
            break
          }
          case T_DISC: {
            const d = this.discs[idx]
            const r = length2(x - d.x, y - d.y)
            if (r <= d.r) { z = d.z - d.crown * r + (d.legs ? legRise(d.legs, x - d.x, y - d.y, d.r - LEG_HOLD) : 0); s = d.surface }
            break
          }
          case T_RECT: {
            const p = this.rects[idx]
            if (x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1) { z = p.z - p.fall * Math.abs(y - p.cy); s = p.surface }
            break
          }
          case T_POLY: {
            const p = this.polys[idx]
            if (insidePoly(p.poly, x, y)) { z = p.a + p.gx * x + p.gy * y - p.fall * Math.abs(y - p.my); s = p.surface }
            break
          }
          case T_RAMP: z = this.evalRamp(this.ramps[idx], x, y); s = this.ramps[idx].surface; break
          case T_BED: z = this.evalBed(this.beds[idx], x, y); s = this.qsurf; break
          case T_CKERB: z = this.evalCorner(this.corners[idx], x, y); s = this.qsurf; break
          case T_FAN: z = this.evalFan(this.fans[idx], x, y); s = this.fans[idx].surface; break
          case T_ROCK: z = this.evalRock(this.rocks[idx], x, y); s = this.rocks[idx].surface; break
          case T_LOW: z = lowThingHeight(this.lowThings[idx], x, y); s = this.lowThings[idx].top.surface; break
          case T_RUNOFF: this.runoff = idx; break
        }
        if (z > best) {
          best = z
          surf = s
        }
      }
    }
    if (this.runoff >= 0 && !this.qroad) {
      const z = this.evalRunoff(x, y)
      if (z > best) { best = z; surf = this.gravelId }
    }
    this.qz = best
    this.qsurf = surf
  }

  /**
   * The skid pad's gravel ring (wb/zones/skid_pad_build.runoff): rings every 0.5 m from 45.05 m, 400 steps round,
   * each vertex 3 cm over the ground (bilinear, as Grid.sample), the outermost tucked 8 cm down; faces within 0.3 m
   * of a road's edge left out. Interpolated on the drawn quads' triangles.
   */
  private evalRunoff(x: number, y: number): number {
    const [cx, cy] = PADS[1].centre
    const dx = x - cx, dy = y - cy
    const r = length2(dx, dy)
    if (r < RUNOFF.inner || r > RUNOFF.outer) return -Infinity
    const fr = (r - RUNOFF.inner) / 0.5
    let a = Math.atan2(dy, dx)
    if (a < 0) a += 2 * Math.PI
    const fa = (a / (2 * Math.PI)) * 400
    const i = Math.min(Math.floor(fr), 22), j = Math.floor(fa) % 400
    const u = fr - i, v = fa - Math.floor(fa)
    // Faces whose middle is within 0.3 m of a road's edge (as wb/terrain's road_dist measures it) are not drawn.
    const rm = RUNOFF.inner + 0.5 * (i + 0.5), am = (2 * Math.PI * (j + 0.5)) / 400
    const cr = Math.cos(Math.PI / 400)
    if (this.edgeClearance(cx + rm * cr * Math.cos(am), cy + rm * cr * Math.sin(am)) < 0.3) return -Infinity
    const z = (ii: number, jj: number) => {
      const rr = RUNOFF.inner + 0.5 * ii, aa = (2 * Math.PI * (jj % 400)) / 400
      return this.landBilinear(cx + rr * Math.cos(aa), cy + rr * Math.sin(aa)) + RUNOFF.lift - (ii === 23 ? RUNOFF.tuck : 0)
    }
    const z00 = z(i, j), z01 = z(i, j + 1), z10 = z(i + 1, j), z11 = z(i + 1, j + 1)
    // Quad (i, j), (i, j+1), (i+1, j+1), (i+1, j), split along its first diagonal.
    return v >= u ? z00 + v * (z01 - z00) + u * (z11 - z01) : z00 + u * (z10 - z00) + v * (z11 - z10)
  }

  /** Bilinear land (wb/terrain.Grid.sample), for things the zones draped on the ground. */
  landBilinear(x: number, y: number): number {
    const n = this.hn
    let fx = (x - this.hox) / this.hcell, fy = (y - this.hoy) / this.hcell
    fx = fx < 0 ? 0 : fx > n - 1 ? n - 1 : fx
    fy = fy < 0 ? 0 : fy > n - 1 ? n - 1 : fy
    let c = Math.floor(fx), r = Math.floor(fy)
    if (c > n - 2) c = n - 2
    if (r > n - 2) r = n - 2
    const u = fx - c, v = fy - r
    const k = r * n + c
    const h = this.hgt
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + n] * (1 - u) + h[k + n + 1] * u) * v
  }

  /**
   * Metres from (x, y) to the nearest road's edge (carriageway and shoulder) as wb/terrain measures it: distance to
   * the nearest 1 m sample of a centreline, less that sample's half width and shoulder. Infinity when none is near.
   */
  edgeClearance(x: number, y: number): number {
    const g = this.nearGrid
    const cell = g.cellOf(x, y)
    if (cell < 0) return Infinity
    let best = Infinity
    for (let k = g.start[cell]; k < g.start[cell + 1]; k++) {
      const seg = g.items[k]
      const r = this.roads[this.segRoad[seg]]
      for (let i = this.segRow[seg], e = i + 1; i <= e; i++) {
        const d = length2(x - r.x[i], y - r.y[i]) - r.h[i] - r.sh
        if (d < best) best = d
      }
    }
    return best
  }

  private evalRamp(m: Ramp, x: number, y: number): number {
    const px = x - m.ox, py = y - m.oy
    const d = px * m.ca + py * m.sa, v = Math.abs(-px * m.sa + py * m.ca)
    const L = m.ps[m.ps.length - 1]
    if (d < 0 || d > L || v > m.half) return -Infinity
    const z = m.base + lerpTable(m.ps, m.pz, d)
    if (v <= m.inner) return z
    let k = Math.min(d, L - d) / m.taper
    k = k < 0 ? 0 : k > 1 ? 1 : k
    return z + m.kh * k
  }

  private evalBed(b: Bed, x: number, y: number): number {
    const px = x - b.sx, py = y - b.sy
    const d = px * b.dx + py * b.dy, v = -px * b.dy + py * b.dx
    const av = Math.abs(v)
    if (d < 0 || d > b.length || av > b.hw + b.edgeW) return -Infinity
    const top = quadTable(b.pd, b.pz, d)
    if (av <= b.hw) {
      this.qsurf = b.surface
      return top - lerpTable(b.sinkD, b.sinkZ, d)
    }
    if (d < b.edgeStart[v > 0 ? 1 : 0]) return -Infinity
    this.qsurf = b.edgeSurface
    return top + b.edge
  }

  private evalCorner(c: CornerSeg, x: number, y: number): number {
    const bx = c.x1 - c.x0, by = c.y1 - c.y0
    if (!invBilinear(x - c.x0, y - c.y0, bx, by, c.nx0, c.ny0, c.nx1 - c.nx0, c.ny1 - c.ny0)) return -Infinity
    const t = IBR.t, w = IBR.w
    if (t < -1e-7 || t > 1 + 1e-7 || w < 0 || w > TOWN_KERB[TOWN_KERB.length - 2]) return -Infinity
    let dz = 0
    for (let j = 2; j < TOWN_KERB.length; j += 2) {
      if (w <= TOWN_KERB[j]) {
        const e0 = TOWN_KERB[j - 2], e1 = TOWN_KERB[j]
        dz = TOWN_KERB[j - 1] + ((TOWN_KERB[j + 1] - TOWN_KERB[j - 1]) * (w - e0)) / (e1 - e0)
        break
      }
    }
    this.qsurf = w <= 0.15 ? c.kerb : c.pave
    return c.z0 + t * (c.z1 - c.z0) + dz
  }

  private evalFan(f: Fan, x: number, y: number): number {
    const v0x = f.bx - f.ax, v0y = f.by - f.ay, v1x = f.cx - f.ax, v1y = f.cy - f.ay
    const den = v0x * v1y - v0y * v1x
    if (den === 0) return -Infinity
    const px = x - f.ax, py = y - f.ay
    const b = (px * v1y - py * v1x) / den, c = (v0x * py - v0y * px) / den
    if (b < -1e-9 || c < -1e-9 || b + c > 1 + 1e-9) return -Infinity
    return f.az + b * (f.bz - f.az) + c * (f.cz - f.az)
  }

  private evalRock(k: Rock, x: number, y: number): number {
    const dx = x - k.cx, dy = y - k.cy
    const u = dx * k.ca + dy * k.sa, v = -dx * k.sa + dy * k.ca
    const round = length2(u / k.a, v / k.b)
    if (round >= k.wide) return -Infinity
    const phi = Math.atan2(v / k.b, u / k.a)
    let lobe = 1
    for (let j = 0; j < k.lobes.length; j += 3) lobe += k.lobes[j + 1] * Math.cos(k.lobes[j] * phi + k.lobes[j + 2])
    const rho = round / lobe
    if (rho >= 1) return -Infinity
    let base: number
    if (k.road >= 0) {
      const r = this.roads[k.road]
      let i = k.row
      // The segment the point projects onto (the rock garden is straight; its rocks are a metre or two long).
      for (let step = 0; step < 4; step++) {
        const bx = r.x[i + 1] - r.x[i], by = r.y[i + 1] - r.y[i]
        const t = ((x - r.x[i]) * bx + (y - r.y[i]) * by) / (bx * bx + by * by)
        if (t < 0 && i > 0) i--
        else if (t > 1 && i < r.n - 2) i++
        else break
      }
      roadFormula(r, i, x, y)
      base = RoadHit.z
    } else base = this.landHeight(x, y)
    return base + k.h * Math.pow(1 - rho * rho, k.exp) * (1 + k.tau * rho * Math.cos(phi - k.psi))
  }

  private collect(g: CellGrid, boxes: Box[], stamps: Int32Array, x: number, y: number, radius: number, push: (k: number) => void): void {
    this.stamp++
    const c0 = Math.max(0, Math.floor((x - radius - g.ox) / g.cell)), c1 = Math.min(g.n - 1, Math.floor((x + radius - g.ox) / g.cell))
    const r0 = Math.max(0, Math.floor((y - radius - g.ox) / g.cell)), r1 = Math.min(g.n - 1, Math.floor((y + radius - g.ox) / g.cell))
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const cell = r * g.n + c
        for (let k = g.start[cell]; k < g.start[cell + 1]; k++) {
          const i = g.items[k]
          if (stamps[i] === this.stamp) continue
          stamps[i] = this.stamp
          const b = boxes[i]
          const dx = x < b.x0 ? b.x0 - x : x > b.x1 ? x - b.x1 : 0
          const dy = y < b.y0 ? b.y0 - y : y > b.y1 ? y - b.y1 : 0
          if (dx * dx + dy * dy <= radius * radius) push(i)
        }
      }
    }
  }

  // ---------------------------------------------------------------- building

  private buildRoadFeatures(features: Feature[]): void {
    const by = new Map(this.roads.map((r) => [r.name, r]))
    const id = (n: string) => this.idOf(n)
    for (const f of features) {
      if (f.in_roads_json) continue // dips and crests: already in roads.json's heights
      const r = f.road ? by.get(f.road) : undefined
      if (!r) continue
      if (f.kind === 'kerb' && !f.pavement_side) addKerb(r, f, id)
      else {
        const m = roadMod(r, f, id)
        if (m) r.mods.push(m)
      }
    }
    // Rough gravel and dirt (wb/roughness.py): roads with a feature of their own, then every other road's loose shoulders.
    for (const f of features) {
      const r = f.kind === 'roughness' ? by.get(f.road) : undefined
      if (r) for (const patch of roughPatches(f, Math.max(...r.h) + r.sh)) r.mods.push(roughMod(patch))
    }
    const grit = features.find((f) => f.kind === 'roughness' && f.where === 'shoulders')
    if (grit) {
      const tile = gritTile(grit, Math.max(...this.roads.map((r) => r.sh)))
      for (const r of this.roads) if (!r.mods.some((m) => m.rough)) r.grit = tile
    }
  }

  private buildRoadItems(): void {
    const segRoad: number[] = [], segRow: number[] = []
    for (const r of this.roads) {
      let extra = 0
      for (const k of r.kerbs) extra = Math.max(extra, k.prof[k.prof.length - 2] - r.sh)
      for (let i = 0; i < r.n - 1; i++) {
        const seg = segRoad.length
        segRoad.push(r.index)
        segRow.push(i)
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
        for (const j of [i, i + 1]) {
          const w = r.h[j] + r.sh + OUTER + Math.max(extra, 0) + 0.01
          for (const sd of [-1, 1]) {
            const px = r.x[j] + r.lx[j] * w * sd, py = r.y[j] + r.ly[j] * w * sd
            x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py)
          }
        }
        this.grid.add((T_SEG << SHIFT) | seg, x0, y0, x1, y1)
        this.nearGrid.add(seg, x0 - NEAR_REACH, y0 - NEAR_REACH, x1 + NEAR_REACH, y1 + NEAR_REACH)
      }
    }
    this.segRoad = Int32Array.from(segRoad)
    this.segRow = Int32Array.from(segRow)
    this.segCut = new Float64Array(segRoad.length * 10)
    segRoad.forEach((at, seg) => {
      const r = this.roads[at], i = segRow[seg], c = this.segCut, b = seg * 10
      c.set((r.box ??= segmentBoxes(r)).subarray(i * 4, i * 4 + 4), b)
      // A row lies along the road's left vector; a quarter turn to the right of that is along the road.
      for (const [k, j, more] of [[4, i, -SLACK], [7, i + 1, SLACK]]) {
        c[b + k] = r.ly[j]
        c[b + k + 1] = -r.lx[j]
        c[b + k + 2] = r.ly[j] * r.x[j] - r.lx[j] * r.y[j] + more
      }
    })
  }

  private addDisc(d: Disc): void {
    this.grid.add((T_DISC << SHIFT) | this.discs.length, d.x - d.r, d.y - d.r, d.x + d.r, d.y + d.r)
    this.discs.push(d)
  }

  /** wb/roads.build: a disc where two or more roads meet (not at the pads' gates). */
  private buildJunctions(roads: RoadsJson): void {
    const at = new Map<string, typeof roads.roads>()
    for (const r of roads.roads) {
      for (const end of [r.from, r.to]) at.set(end, [...(at.get(end) ?? []), r])
    }
    for (const [name, rs] of at) {
      if (rs.length < 2 || PAD_NODES.some((p) => name.startsWith(p))) continue
      const [x, y, z] = roads.nodes[name]
      const radius = Math.max(...rs.map((r) => KIND_WIDTH[r.kind] / 2 + Number(r.shoulder))) + 1.5
      const surface = rs.some((r) => r.surface === 'asphalt_worn') ? 'asphalt_worn'
        : rs.every((r) => r.surface === 'dirt' || r.surface === 'gravel') ? 'dirt' : 'asphalt'
      const legs: Leg[] = []
      for (const r of rs) {
        for (const [end, flip] of [[r.from, false], [r.to, true]] as const) {
          if (end !== name) continue
          const pts = flip ? [...r.points].reverse() : r.points
          const d = [0]
          for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
          let k = d.findIndex((v) => v >= radius)
          if (k < 0) k = d.length - 1
          const n = d.filter((v) => v <= radius + 2).length
          const ang = Math.atan2(pts[k][1] - pts[0][1], pts[k][0] - pts[0][0])
          const hw = pts[0][3] / 2 + Number(r.shoulder)
          legs.push({
            ang, ca: Math.cos(ang), sa: Math.sin(ang), hw, width: Math.atan2(hw, radius - LEG_HOLD),
            d: Float64Array.from(d.slice(0, n)),
            dz: Float64Array.from(pts.slice(0, n).map((q) => q[2] - pts[0][2])),
            half: pts[0][3] / 2,
            cam: Number(r.camber),
          })
        }
      }
      this.addDisc({ x, y, z: z + LIFT * 0.5, r: radius, crown: 0, surface: this.idOf(surface), legs })
      for (const r of rs) {
        const model = this.road(r.name)
        if (model) (model.junctionDiscs ??= []).push(this.discs.length - 1)
      }
    }
  }

  private buildPads(): void {
    for (const p of PADS) {
      if (p.rect) {
        const [w, d] = p.rect
        const r: RectPad = { x0: p.centre[0] - w / 2, x1: p.centre[0] + w / 2, y0: p.centre[1] - d / 2, y1: p.centre[1] + d / 2,
          z: p.z + LIFT, cy: p.centre[1], fall: PAD_FALL, surface: this.idOf(p.surface) }
        this.grid.add((T_RECT << SHIFT) | this.rects.length, r.x0, r.y0, r.x1, r.y1)
        this.rects.push(r)
      } else if (p.circle) {
        this.addDisc({ x: p.centre[0], y: p.centre[1], z: p.z + LIFT * 0.5, r: p.circle, crown: 0, surface: this.idOf(p.surface) })
      }
    }
  }

  private addPoly(outline: number[][], pad: Omit<PolyPad, 'poly'>): void {
    const poly = new Float64Array(outline.length * 2)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    outline.forEach((p, i) => {
      poly[2 * i] = p[0]; poly[2 * i + 1] = p[1]
      x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1])
    })
    this.grid.add((T_POLY << SHIFT) | this.polys.length, x0, y0, x1, y1)
    this.polys.push({ poly, ...pad })
  }

  private buildZoneShapes(features: Feature[]): void {
    const id = (n: string) => this.idOf(n)
    for (const f of features) {
      switch (f.kind) {
        case 'pad': {
          const [px, py, pz] = f.plane.point
          const [gx, gy] = f.plane.gradient
          this.addPoly(f.outline, { a: pz - gx * px - gy * py, gx, gy, fall: 0, my: 0, surface: id(f.surface) })
          break
        }
        case 'slab':
          this.addPoly(f.outline, { a: f.plane.z_middle, gx: 0, gy: 0, fall: f.plane.fall, my: f.plane.middle_y, surface: id(f.surface) })
          break
        case 'ramp': {
          const prof = f.profile as number[][]
          const m: Ramp = {
            ox: f.origin[0], oy: f.origin[1], ca: Math.cos(f.yaw), sa: Math.sin(f.yaw), base: f.origin[2],
            ps: Float64Array.from(prof.map((p) => p[0])), pz: Float64Array.from(prof.map((p) => p[1])),
            inner: f.width / 2, half: f.overall_width / 2, kh: f.kerb.height, taper: f.kerb.taper, surface: id(f.surface),
          }
          const L = m.ps[m.ps.length - 1]
          const xs = [m.ox - m.sa * m.half, m.ox + m.sa * m.half, m.ox + m.ca * L - m.sa * m.half, m.ox + m.ca * L + m.sa * m.half]
          const ys = [m.oy + m.ca * m.half, m.oy - m.ca * m.half, m.oy + m.sa * L + m.ca * m.half, m.oy + m.sa * L - m.ca * m.half]
          this.grid.add((T_RAMP << SHIFT) | this.ramps.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))
          this.ramps.push(m)
          break
        }
        case 'arrester_bed': this.addBed(f); break
        case 'kerb': if (f.pavement_side) this.addCorner(f); break
        case 'rock': this.addRock(f); break
        case 'surface_area':
          if (f.shape === 'annulus') {
            const [cx, cy] = f.centre
            const r = RUNOFF.outer
            this.grid.add((T_RUNOFF << SHIFT) | 0, cx - r, cy - r, cx + r, cy + r)
          }
          break
      }
    }
  }

  /** wb/zones/mountain._draw_lane: the bed (top(d) less the tyre's sink) and its 5 cm concrete edging. */
  private addBed(f: Feature): void {
    const prof = f.profile as number[][]
    const sink = f.sink as number[][]
    const dx = f.direction[0], dy = f.direction[1]
    const b: Bed = {
      sx: f.start[0], sy: f.start[1], dx, dy, hw: f.width / 2, length: f.length,
      pd: Float64Array.from(prof.map((p) => p[0])), pz: Float64Array.from(prof.map((p) => p[1])),
      sinkD: Float64Array.from(sink.map((p) => p[0])), sinkZ: Float64Array.from(sink.map((p) => p[1])),
      edge: f.edging_height ?? 0.05, edgeW: 0.3, edgeStart: [0, 0],
      surface: this.idOf(this.surfaceHeader.ids[f.surface_wanted] !== undefined ? f.surface_wanted : f.surface),
      edgeSurface: this.idOf('concrete'),
    }
    // The edging toward the road starts where it is clear of the road's edge by 0.3 m (mountain._draw_lane).
    const road = this.roads.find((r) => r.name === f.road)
    if (road) {
      for (let d = 0; d <= b.length; d += 1) {
        const ex = b.sx + dx * d + dy * (b.hw + 0.15), ey = b.sy + dy * d - dx * (b.hw + 0.15)
        let clear = Infinity
        for (let i = 0; i < road.n; i++) clear = Math.min(clear, Math.hypot(ex - road.x[i], ey - road.y[i]) - road.h[i] - road.sh)
        if (clear > 0.3) { b.edgeStart[0] = d; break }
      }
    }
    const reach = b.hw + b.edgeW
    const xs = [b.sx - dy * reach, b.sx + dy * reach, b.sx + dx * b.length - dy * reach, b.sx + dx * b.length + dy * reach]
    const ys = [b.sy + dx * reach, b.sy - dx * reach, b.sy + dy * b.length + dx * reach, b.sy + dy * b.length - dx * reach]
    this.grid.add((T_BED << SHIFT) | this.beds.length, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))
    this.beds.push(b)
  }

  /** A town corner (wb/zones/town._mesh_corners): kerb and pavement along a path, and the apron of a fillet. */
  private addCorner(f: Feature): void {
    const pts = f.points as number[][]
    const nrm = f.pavement_side as number[][]
    const kerb = this.idOf('concrete'), pave = this.idOf('pavement')
    const reach = TOWN_KERB[TOWN_KERB.length - 2]
    for (let i = 0; i < pts.length - 1; i++) {
      const c: CornerSeg = { x0: pts[i][0], y0: pts[i][1], x1: pts[i + 1][0], y1: pts[i + 1][1], nx0: nrm[i][0], ny0: nrm[i][1],
        nx1: nrm[i + 1][0], ny1: nrm[i + 1][1], z0: pts[i][2], z1: pts[i + 1][2], kerb, pave }
      const xs = [c.x0, c.x1, c.x0 + c.nx0 * reach, c.x1 + c.nx1 * reach]
      const ys = [c.y0, c.y1, c.y0 + c.ny0 * reach, c.y1 + c.ny1 * reach]
      this.grid.add((T_CKERB << SHIFT) | this.corners.length, Math.min(...xs) - 0.01, Math.min(...ys) - 0.01, Math.max(...xs) + 0.01, Math.max(...ys) + 0.01)
      this.corners.push(c)
    }
    if (f.corner !== 'fillet') return
    // The apron: a fan from the corner of the two carriageway edges (where the kerb lines' tangents meet) to the arc.
    const n = pts.length
    const t0x = -nrm[0][1], t0y = nrm[0][0], t1x = -nrm[n - 1][1], t1y = nrm[n - 1][0]
    const den = t0x * t1y - t0y * t1x
    if (Math.abs(den) < 1e-9) return
    const qx = pts[n - 1][0] - pts[0][0], qy = pts[n - 1][1] - pts[0][1]
    const a = (qx * t1y - qy * t1x) / den
    const px = pts[0][0] + a * t0x, py = pts[0][1] + a * t0y
    let zm = 0
    for (const p of pts) zm += p[2]
    const pz = zm / n + 0.002
    const surface = this.idOf('asphalt')
    for (let i = 0; i < n - 1; i++) {
      const fan: Fan = { ax: px, ay: py, az: pz, bx: pts[i][0], by: pts[i][1], bz: pts[i][2] + 0.002, cx: pts[i + 1][0], cy: pts[i + 1][1], cz: pts[i + 1][2] + 0.002, surface }
      this.grid.add((T_FAN << SHIFT) | this.fans.length, Math.min(fan.ax, fan.bx, fan.cx), Math.min(fan.ay, fan.by, fan.cy), Math.max(fan.ax, fan.bx, fan.cx), Math.max(fan.ay, fan.by, fan.cy))
      this.fans.push(fan)
    }
  }

  /** wb/zones/rock_garden.rock_height on its base: the track's surface (with ruts) or the land. */
  private addRock(f: Feature): void {
    const on = String(f.on ?? 'ground')
    let road = -1, row = 0
    if (on.startsWith('road:')) {
      const r = this.roads.find((q) => q.name === on.slice(5))
      if (r) {
        road = r.index
        let bd = Infinity
        for (let i = 0; i < r.n - 1; i++) {
          const d = Math.hypot(r.x[i] - f.centre[0], r.y[i] - f.centre[1])
          if (d < bd) { bd = d; row = Math.min(i, r.n - 2) }
        }
      }
    }
    const k: Rock = {
      cx: f.centre[0], cy: f.centre[1], ca: Math.cos(f.yaw), sa: Math.sin(f.yaw), a: f.radii[0], b: f.radii[1], h: f.h,
      exp: f.exponent ?? 0.6, lobes: (f.lobes as number[][]).flat(), tau: f.tilt[0], psi: f.tilt[1], road, row,
      baseZ: f.centre[2], surface: this.idOf(f.surface ?? 'rock'),
      wide: 1 + (f.lobes as number[][]).reduce((sum, l) => sum + Math.abs(l[1]), 0),
    }
    const reach = f.reach ?? Math.max(k.a, k.b) * 1.5
    this.grid.add((T_ROCK << SHIFT) | this.rocks.length, k.cx - reach, k.cy - reach, k.cx + reach, k.cy + reach)
    this.rocks.push(k)
  }

  /** The scatter's small stones, logs and stumps, as ground to climb (lowThings.ts). */
  private buildLowThings(scatter: ScatterJson | null): void {
    for (const kind of Object.values(scatter?.kinds ?? {})) {
      if (!kind.solid || !kind.top) continue
      const top = makeTop(kind.top, this.idOf(kind.top.surface)), reach = topReach(top)
      for (const [x, y, z, yaw, scale] of kind.placements) {
        if (solidHeight(kind.solid, scale) >= LOW) continue
        const r = reach * scale
        this.grid.add((T_LOW << SHIFT) | this.lowThings.length, x - r, y - r, x + r, y + r)
        this.lowThings.push({ x, y, z, ca: Math.cos(yaw), sa: Math.sin(yaw), scale, top })
      }
    }
  }

  /**
   * The sights' steps, plinths, bases and low walls a tyre climbs (task 10 phase 3; wb/collision.py `climb`): grids of the
   * drawn tops after a collision file's pieces, felt as ground the way the scatter's small stones are (lowThings.ts). A
   * cell with no top is -Infinity, so the ground beside a top is the land's. Heights go row by row as changes (encode).
   */
  private buildTops(file: TerrainData['collision']): void {
    if (!file) return
    const { header, bytes } = file
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let o = piecesEnd(v)
    const m = v.getInt32(o, true)
    o += 4
    const surface = this.idOf('rock'), dz: number = header.top_z ?? 0.01
    for (let t = 0; t < m; t++) {
      const x0 = v.getFloat32(o + 2, true), y0 = v.getFloat32(o + 6, true), z0 = v.getFloat32(o + 10, true)
      const step = v.getFloat32(o + 14, true), cols = v.getUint16(o + 18, true), rows = v.getUint16(o + 20, true)
      o += 22
      const z = new Float32Array(cols * rows)
      for (let j = 0; j < rows; j++) {
        let run = 0
        for (let i = 0; i < cols; i++, o += 2) {
          const d = v.getInt16(o, true)
          if (d === -32768) { run = 0; z[j * cols + i] = -Infinity; continue }
          run += d
          z[j * cols + i] = run * dz
        }
      }
      const top: Top = { step, u0: 0, v0: 0, cols, rows, z, surface }
      this.grid.add((T_LOW << SHIFT) | this.lowThings.length, x0, y0, x0 + (cols - 1) * step, y0 + (rows - 1) * step)
      this.topBoxes.push({ x0, y0, x1: x0 + (cols - 1) * step, y1: y0 + (rows - 1) * step })
      this.lowThings.push({ x: x0, y: y0, z: z0, ca: 1, sa: 0, scale: 1, top })
    }
    if (o !== bytes.byteLength) throw new Error(`${header.file}: ${bytes.byteLength - o} bytes left over after the tops`)
  }

  /**
   * A collision file that comes after the terrain was made (the sights', fetched after the first view: task 10 phase 3):
   * its tops into the ground's grid and its pieces into the solids', both grids made again with them.
   */
  addLate(file: NonNullable<TerrainData['collision']>): void {
    this.grid.reopen()
    this.solidGrid.reopen()
    this.buildTops(file)
    this.fittedLate = this.addFitted(file.header, file.bytes)
    this.grid.finish()
    this.solidGrid.finish()
    this.solidStamp = new Int32Array(this.solids.length)
  }

  // ---------------------------------------------------------------- solids and the feature index

  private addSolid(s: Solid): void {
    let b: Box
    if (s.shape === 'cylinder') b = { x0: s.x - s.radius, y0: s.y - s.radius, x1: s.x + s.radius, y1: s.y + s.radius }
    else if (s.shape === 'ellipsoid') {
      const r = Math.max(s.radii[0], s.radii[1])
      b = { x0: s.centre[0] - r, y0: s.centre[1] - r, x1: s.centre[0] + r, y1: s.centre[1] + r }
    } else if (s.shape === 'box') {
      const ca = Math.abs(Math.cos(s.yaw)), sa = Math.abs(Math.sin(s.yaw))
      const hx = (s.size[0] * ca + s.size[1] * sa) / 2, hy = (s.size[0] * sa + s.size[1] * ca) / 2
      b = { x0: s.centre[0] - hx, y0: s.centre[1] - hy, x1: s.centre[0] + hx, y1: s.centre[1] + hy }
    } else if (s.shape === 'hull') {
      b = { x0: s.x - s.r, y0: s.y - s.r, x1: s.x + s.r, y1: s.y + s.r }
    } else {
      b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
      for (const p of s.points) {
        b.x0 = Math.min(b.x0, p[0]); b.x1 = Math.max(b.x1, p[0]); b.y0 = Math.min(b.y0, p[1]); b.y1 = Math.max(b.y1, p[1])
      }
      const t = s.thickness / 2
      b.x0 -= t; b.y0 -= t; b.x1 += t; b.y1 += t
    }
    this.solidGrid.add(this.solids.length, b.x0, b.y0, b.x1, b.y1)
    this.solids.push(s)
    this.solidBox.push(b)
  }

  /** Walls of varying height (a w-beam's ends ramp into the ground): runs of equal height, ramps metre by metre. */
  private addWall(points: number[][], tops: number[] | null, height: number, thickness: number): void {
    if (points.length < 2) return
    if (!tops) {
      this.addSolid({ shape: 'wall', points: points.map((p) => [p[0], p[1], p[2]] as [number, number, number]), height, thickness })
      return
    }
    let a = 0
    for (let i = 1; i < points.length; i++) {
      const flat = Math.abs(tops[i] - tops[a]) < 1e-6
      if (flat && i < points.length - 1) continue
      const end = flat ? i : i
      const run = points.slice(a, end + 1).map((p) => [p[0], p[1], p[2]] as [number, number, number])
      const h = Math.max(tops[a], tops[end])
      if (h > 0.02) this.addSolid({ shape: 'wall', points: run, height: h, thickness })
      a = end
    }
  }

  private buildSolids(features: Feature[], scatter: ScatterJson | null, pieces: TerrainData['collision'], late: TerrainData['collision']): void {
    if (pieces) this.fitted = this.addFitted(pieces.header, pieces.bytes)
    if (late) this.fittedLate = this.addFitted(late.header, late.bytes)
    for (const f of features) {
      // Hand solids the world build has replaced with ones fitted to the drawn mesh, or that stand where nothing is drawn.
      if ((f.kind === 'solid' || f.kind === 'wall') && f.solid === false) continue
      if (f.kind === 'solid') {
        if (f.shape === 'cylinder') {
          const h = f.height ?? 2
          this.addSolid({ shape: 'cylinder', x: f.centre[0], y: f.centre[1], radius: f.radius, z0: f.centre[2] - h / 2, z1: f.centre[2] + h / 2 })
        } else if (f.shape === 'box') {
          this.addSolid({ shape: 'box', centre: [f.centre[0], f.centre[1], f.centre[2]], size: [f.size[0], f.size[1], f.size[2]], yaw: f.yaw ?? 0 })
        } else if (f.shape === 'hull') {
          // A piece of a drawn object, worked out by the world build (wb/collision.py).
          this.addSolid(hull(f.points, f.z0, f.z1))
        }
      } else if (f.kind === 'wall') {
        this.addWall(f.points, null, f.height, f.thickness ?? 0.1)
      } else if (f.kind === 'barrier') {
        if (f.solid === false) continue
        if (Array.isArray(f.top)) this.addWall(f.points, f.top, 0, 0.2)
        else this.addWall(f.points, null, f.height ?? 1, f.thickness ?? 0.1)
      } else if (f.kind === 'sign' && f.solid) {
        const z = f.position[2]
        const r = f.post_radius ?? 0.05
        if (Array.isArray(f.posts)) {
          for (const p of f.posts as number[][]) this.addSolid({ shape: 'cylinder', x: p[0], y: p[1], radius: r, z0: z, z1: z + 2.5 })
        } else if (typeof f.posts === 'number' && f.posts > 1 && f.facing) {
          // A board on several posts: one thin box across the facing direction (the posts' spacing is not exported).
          this.addSolid({ shape: 'box', centre: [f.position[0], f.position[1], z + 1.25], size: [0.1, 1.2, 2.5], yaw: Math.atan2(f.facing[1], f.facing[0]) })
        } else this.addSolid({ shape: 'cylinder', x: f.position[0], y: f.position[1], radius: r, z0: z, z1: z + 2.5 })
      }
      // Cones and props are light: not solids, but things to knock over.
      if (f.movable) {
        const [x, y, z] = f.position
        const cone = f.kind === 'cone'
        this.movables.push(movable(x, y, z, {
          height: f.height, foot: cone ? f.base / 2 : f.radius, square: cone, low: cone ? f.radius_bottom : 0.05, top: cone ? f.radius_top : 0.06, mass: f.mass,
        }))
      }
    }
    if (scatter) {
      for (const [name, kind] of Object.entries(scatter.kinds)) {
        const sol = kind.solid
        if (!sol) continue
        this.scatterRuns.push([this.solids.length, name])
        const fit = kind.fit
        for (const [x, y, z, yaw, sc] of kind.placements) {
          if (kind.top && solidHeight(sol, sc) < LOW) continue // ground, not a solid: buildLowThings
          if (fit) {
            // Fitted to the model by the world build: its own axes turned by yaw and scaled.
            const c = Math.cos(yaw), s = Math.sin(yaw)
            const at = (u: number, v: number): [number, number] => [x + sc * (c * u - s * v), y + sc * (s * u + c * v)]
            if (fit.shape === 'cylinder') {
              const [px, py] = at(fit.offset[0], fit.offset[1])
              this.addSolid({ shape: 'cylinder', x: px, y: py, radius: fit.radius * sc, z0: z, z1: z + fit.height * sc, low: fit.height * sc < 1 })
            } else if (fit.shape === 'ellipsoid') {
              const [px, py] = at(fit.offset[0], fit.offset[1])
              this.addSolid({ shape: 'ellipsoid', centre: [px, py, z], radii: [fit.radii[0] * sc, fit.radii[1] * sc, fit.radii[2] * sc], yaw: yaw + fit.yaw })
            } else {
              for (const piece of fit.pieces) this.addSolid(hull(piece.map((p) => at(p[0], p[1])), z + fit.z0 * sc, z + fit.height * sc))
            }
            continue
          }
          if (sol.shape === 'cylinder') this.addSolid({ shape: 'cylinder', x, y, radius: sol.radius * sc, z0: z, z1: z + sol.height * sc, low: sol.height * sc < 1 })
          else if (sol.shape === 'box') {
            this.addSolid({ shape: 'box', centre: [x, y, z], size: [sol.size[0] * sc, sol.size[1] * sc, sol.size[2] * sc], yaw })
          } else {
            const [a, b, c] = sol.radii
            this.addSolid({ shape: 'ellipsoid', centre: [x, y, z], radii: [a * sc, b * sc, c * sc], yaw })
          }
        }
      }
    }
    this.solidGrid.finish()
    this.solidStamp = new Int32Array(this.solids.length)
  }

  /** collision.bin (wb/collision.py `write_bin`): every solid drawn object cut into convex pieces at build time. */
  private addFitted(head: Feature, bytes: Uint8Array): { start: number; objects: string[]; index: Uint16Array } {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const xy: number = head.unit_xy, uz: number = head.unit_z
    const n = v.getInt32(0, true)
    const objects = new Uint16Array(n)
    const run = { start: this.solids.length, objects: head.objects as string[], index: objects }
    let o = 4
    for (let i = 0; i < n; i++) {
      objects[i] = v.getUint16(o, true)
      const flag = v.getUint8(o + 2), small = flag & 128, k = flag & 127
      const z0 = v.getInt16(o + 3, true) * uz, z1 = v.getInt16(o + 5, true) * uz
      let x = v.getInt32(o + 7, true), y = v.getInt32(o + 11, true)
      o += 15
      const pts: [number, number][] = [[x * xy, y * xy]]
      for (let j = 1; j < k; j++) {
        if (small) { x += v.getInt8(o); y += v.getInt8(o + 1); o += 2 } else { x += v.getInt16(o, true); y += v.getInt16(o + 2, true); o += 4 }
        pts.push([x * xy, y * xy])
      }
      this.addSolid(hull(pts, z0, z1))
    }
    return run
  }

  private buildFeatureIndex(features: Feature[]): void {
    features.forEach((f, i) => {
      const b = featureBox(f)
      this.featGrid.add(i, b.x0, b.y0, b.x1, b.y1)
      this.featBox.push(b)
    })
    this.featGrid.finish()
    this.featStamp = new Int32Array(features.length)
  }
}

/** Horizontal extent of a feature, from whatever coordinates it carries. */
export function featureBox(f: Feature): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  const put = (p: unknown) => {
    if (Array.isArray(p) && typeof p[0] === 'number' && typeof p[1] === 'number') {
      b.x0 = Math.min(b.x0, p[0]); b.x1 = Math.max(b.x1, p[0]); b.y0 = Math.min(b.y0, p[1]); b.y1 = Math.max(b.y1, p[1])
    }
  }
  for (const key of ['centre', 'position', 'origin', 'start', 'a', 'b']) put(f[key])
  for (const key of ['points', 'polyline', 'outline', 'centreline', 'crest', 'posts']) if (Array.isArray(f[key])) for (const p of f[key]) put(p)
  if (f.solid_box) put(f.solid_box.centre)
  let pad = 0.5
  if (Array.isArray(f.radii)) pad = Math.max(pad, ...f.radii.map(Number))
  for (const key of ['reach', 'radius', 'diameter', 'clear_radius']) if (typeof f[key] === 'number') pad = Math.max(pad, f[key])
  if (typeof f.length === 'number' && f.kind !== 'arrester_bed') pad = Math.max(pad, f.length / 2)
  if (typeof f.width === 'number') pad = Math.max(pad, f.width / 2)
  if (Array.isArray(f.size)) pad = Math.max(pad, Math.hypot(f.size[0], f.size[1]) / 2)
  if (f.solid_box) pad = Math.max(pad, Math.hypot(f.solid_box.size[0], f.solid_box.size[1]) / 2)
  if (!Number.isFinite(b.x0)) return { x0: 0, y0: 0, x1: -1, y1: -1 }
  return { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad }
}

/** A Terrain from already-parsed inputs (node or browser). */
export function createTerrain(data: TerrainData): Terrain {
  return new Terrain(data)
}

/** Loads the world export over fetch (the browser): `base` is the export folder's URL. scatter.json is optional. */
export async function loadTerrain(base: string, fetchFn: typeof fetch = fetch): Promise<Terrain> {
  const url = (name: string) => worldFile((base.endsWith('/') ? base : base + '/') + name)
  const json = async <T>(name: string): Promise<T> => {
    const r = await fetchFn(url(name))
    if (!r.ok) throw new Error(`${name}: ${r.status}`)
    return (await r.json()) as T
  }
  const bytes = async (name: string) => {
    const r = await fetchFn(url(name))
    if (!r.ok) throw new Error(`${name}: ${r.status}`)
    return new Uint8Array(await r.arrayBuffer())
  }
  const [heightHeader, heightBytes, surfaceHeader, png, roads, features, scatter] = await Promise.all([
    json<HeightHeader>('height.json'), bytes('height.bin'), json<SurfaceHeader>('surface.json'), bytes('surface.png'),
    json<RoadsJson>('roads.json'), json<{ features: Feature[] }>('features.json'),
    json<ScatterJson>('scatter.json').catch(() => null),
  ])
  const field = features.features.find((f) => f.kind === 'rock_field')
  const pieces = features.features.find((f) => f.kind === 'collision')
  const [img, inflated, fieldBytes, pieceBytes] = await Promise.all([decodeGreyPngAsync(png), inflateAsync(heightBytes),
    field ? bytes(field.file).then(inflateAsync) : Promise.resolve(null),
    pieces ? bytes(pieces.file).then(inflateAsync) : Promise.resolve(null)])
  const terrain = new Terrain({
    heightHeader, heights: unpackHeights(inflated, heightHeader.size[0], heightHeader.size[1]), surfaceHeader, surfaceIds: img.pixels, roads,
    features: features.features, scatter, rockField: field && fieldBytes ? { header: field, bytes: fieldBytes } : null,
    collision: pieces && pieceBytes ? { header: pieces, bytes: pieceBytes } : null,
  })
  // The sights' collision after the island is in (task 10 phase 3: off the phones' first load); they stand far from the start.
  const late = features.features.find((f) => f.kind === 'collision_late')
  if (late) {
    bytes(late.file).then(inflateAsync).then((b) => terrain.addLate({ header: late, bytes: b }),
      (e) => console.warn('The sights have no collision this visit:', e))
  }
  return terrain
}
