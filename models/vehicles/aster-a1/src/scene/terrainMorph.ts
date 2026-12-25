/**
 * The land's levels of detail blend into each other instead of switching (perf revamp phase 5, decision 12): each vertex of a
 * chunk carries the height and normal of the next coarser level at its place, and the shader (worldGround.ts, TERRAIN) slides
 * the whole chunk towards them once the chunk has passed the outer edge of its level's band. A little further out it is drawn
 * exactly as the next level and switches to it, so nothing moves.
 *
 * Past the band, not inside it: inside its band a chunk is drawn exactly as before the blend, and past it a little finer than
 * before (part-way to the coarser level instead of all the way), never coarser. Blending inside the band (CDLOD's usual way)
 * drew the outer 30 % of every band coarser than today, and the plants and rocks standing on it moved with it.
 *
 * By the chunk's distance, not each vertex's (CDLOD's way): the chunks are 64 m at every level and level 0's band is 24 m, so a
 * level 0 chunk reaches 100 m and more from the camera. Blending each vertex by its own distance drew all of that beyond 17 m at
 * level 1, much coarser than today's land; by the chunk, everything is drawn as today but for the few metres of a blend.
 * Where two chunks blend by different amounts their edges part a little, which the skirts hide, as they hide the step between
 * two levels today.
 *
 * The coarser surfaces are read from the coarser chunks' own meshes (a regular grid, each cell cut along one diagonal), so
 * the blend ends on the triangles that will be drawn, not on height.bin. Pure arithmetic on arrays: no 3D code, for the tests.
 */

/** A chunk's mesh as it comes from the export: glTF axes (y up), whole 2.5 mm units, with its node's place and scale. */
export interface ChunkMesh {
  position: ArrayLike<number>
  normal: ArrayLike<number>
  index: ArrayLike<number>
  /** The node's translation, m. */
  at: ArrayLike<number>
  /** The node's scale (the same on every axis). */
  scale: number
}

/** A level's blend into the next: [start, 1 / width], m from the camera to the chunk's nearest point. */
export type MorphBand = [number, number]

/** Share of each level's own band (from the finer band's edge to its own) over which a chunk blends into the next level, past its edge. */
export const MORPH_SHARE = 0.3
/** Never: a blend that does not happen. */
const NEVER = 1e9

/** How far past its band's edge a level's blend reaches, m (MORPH_SHARE of the band's own stretch; 0 for the last level). */
function morphWidth(bands: number[], level: number) {
  const band = bands[level]
  if (level >= bands.length - 1 || !Number.isFinite(band)) return 0
  return MORPH_SHARE * (band - (level > 0 ? bands[level - 1] : 0))
}

/**
 * Each level's blend (0 to 4): from its band's edge to `morphWidth` past it. `bands` are the levels' outer edges, m; the last
 * level has no coarser one and never blends.
 */
export function morphBands(bands: number[]): MorphBand[] {
  return bands.map((band, level) => {
    const width = morphWidth(bands, level)
    return width > 0 ? [band, 1 / width] : [NEVER, 0]
  })
}

/** Where each level is drawn to, m: its band and its blend (a chunk switches to the next level once fully blended). */
export function drawnBands(bands: number[]) {
  return bands.map((band, level) => band + morphWidth(bands, level))
}

/** How far (0 to 1) a chunk `d` m from the camera has blended into its next level: what the shader is given. */
export function morphWeight(m: MorphBand, d: number) {
  const t = Math.min(1, Math.max(0, (d - m[0]) * m[1]))
  return t * t * (3 - 2 * t)
}

/**
 * A chunk's top surface, kept small: its grid's heights (m, glTF y) and normals, and which way each cell is cut. Reads the
 * height and normal at any place over the chunk as its triangles have them.
 */
export class Surface {
  /** Grid points a side, and the grid's step and first point, m (glTF x and z). */
  readonly n: number
  readonly step: number
  readonly x0: number
  readonly z0: number
  readonly heights: Float32Array
  readonly normals: Float32Array
  /** Each cell's cut: 1 from its (0, 0) corner to (1, 1), 2 from (1, 0) to (0, 1). */
  readonly cuts: Uint8Array
  /** False if the mesh was not a full grid of `cells` a side (then nothing is read from it). */
  readonly ok: boolean

  constructor(mesh: ChunkMesh, cells: number, extentUnits = 25600) {
    const n = (this.n = cells + 1)
    const unit = extentUnits / cells
    const s = mesh.scale
    this.step = unit * s
    this.x0 = mesh.at[0]
    this.z0 = mesh.at[2]
    this.heights = new Float32Array(n * n).fill(-Infinity)
    this.normals = new Float32Array(n * n * 3)
    this.cuts = new Uint8Array(cells * cells)
    const p = mesh.position, nr = mesh.normal, idx = mesh.index
    const count = p.length / 3
    // Grid place of each vertex (-1 if off the grid); the highest of those on one place is the top (the others are skirts).
    const cell = new Int32Array(count)
    let filled = 0
    for (let i = 0; i < count; i++) {
      const gx = p[i * 3] / unit, gz = p[i * 3 + 2] / unit
      const ix = Math.round(gx), iz = Math.round(gz)
      if (Math.abs(gx - ix) > 1e-3 || Math.abs(gz - iz) > 1e-3 || ix < 0 || iz < 0 || ix >= n || iz >= n) { cell[i] = -1; continue }
      const g = iz * n + ix
      cell[i] = g
      const y = mesh.at[1] + s * p[i * 3 + 1]
      if (y > this.heights[g]) {
        if (this.heights[g] === -Infinity) filled++
        this.heights[g] = y
        this.normals[g * 3] = nr[i * 3]
        this.normals[g * 3 + 1] = nr[i * 3 + 1]
        this.normals[g * 3 + 2] = nr[i * 3 + 2]
      }
    }
    for (let t = 0; t < idx.length; t += 3) {
      const a = cell[idx[t]], b = cell[idx[t + 1]], c = cell[idx[t + 2]]
      if (a < 0 || b < 0 || c < 0 || a === b || b === c || a === c) continue
      const ax = a % n, az = (a / n) | 0, bx = b % n, bz = (b / n) | 0, cx = c % n, cz = (c / n) | 0
      const lx = Math.min(ax, bx, cx), lz = Math.min(az, bz, cz)
      if (Math.max(ax, bx, cx) - lx !== 1 || Math.max(az, bz, cz) - lz !== 1) continue
      const has = (x: number, z: number) => (ax === x && az === z) || (bx === x && bz === z) || (cx === x && cz === z)
      this.cuts[lz * cells + lx] = has(lx, lz) && has(lx + 1, lz + 1) ? 1 : 2
    }
    this.ok = filled === n * n
  }

  /** Height (m) and normal at glTF (x, z), into `out` [y, nx, ny, nz]; clamped to the chunk's edge. */
  at(x: number, z: number, out: Float64Array | number[]) {
    const cells = this.n - 1
    const fx = (x - this.x0) / this.step, fz = (z - this.z0) / this.step
    const cx = Math.min(cells - 1, Math.max(0, Math.floor(fx))), cz = Math.min(cells - 1, Math.max(0, Math.floor(fz)))
    const u = Math.min(1, Math.max(0, fx - cx)), v = Math.min(1, Math.max(0, fz - cz))
    const g00 = cz * this.n + cx, g10 = g00 + 1, g01 = g00 + this.n, g11 = g01 + 1
    // Barycentric weights of the corners on the triangle (u, v) falls in.
    let w00 = 0, w10 = 0, w01 = 0, w11 = 0
    if (this.cuts[cz * cells + cx] !== 2) {
      if (u >= v) { w00 = 1 - u; w10 = u - v; w11 = v } else { w00 = 1 - v; w01 = v - u; w11 = u }
    } else if (u + v <= 1) { w00 = 1 - u - v; w10 = u; w01 = v } else { w11 = u + v - 1; w01 = 1 - u; w10 = 1 - v }
    const h = this.heights, nn = this.normals
    out[0] = w00 * h[g00] + w10 * h[g10] + w01 * h[g01] + w11 * h[g11]
    let l = 0
    for (let k = 0; k < 3; k++) {
      const c = w00 * nn[g00 * 3 + k] + w10 * nn[g10 * 3 + k] + w01 * nn[g01 * 3 + k] + w11 * nn[g11 * 3 + k]
      out[k + 1] = c
      l += c * c
    }
    l = Math.sqrt(l) || 1
    for (let k = 1; k < 4; k++) out[k] /= l
  }
}

/** The morph attributes of one chunk mesh: `_mz` (the next level's height here, in the mesh's own units) and `_mn` (its normal). */
export interface MorphTargets {
  mz: Float32Array
  mn: Int8Array
}

const pack = (v: number) => Math.max(-127, Math.min(127, Math.round(v * 127)))

/**
 * Where each vertex of `fine` goes as it blends into the next level (`next`): a top vertex onto its surface, a skirt vertex
 * by as much as the top vertex above it. No surface (the last level, a chunk drawn from a coarser level's mesh): no movement.
 */
export function morphTargets(fine: ChunkMesh, own: Surface, next: Surface | null): MorphTargets {
  const p = fine.position, nr = fine.normal, s = fine.scale
  const count = p.length / 3
  const mz = new Float32Array(count)
  const mn = new Int8Array(count * 3)
  const top = [0, 0, 0, 0]
  const a = [0, 0, 0, 0]
  const use = next?.ok ? next : null
  for (let i = 0; i < count; i++) {
    const x = fine.at[0] + s * p[i * 3], z = fine.at[2] + s * p[i * 3 + 2]
    let h = fine.at[1] + s * p[i * 3 + 1]
    let n0 = nr[i * 3], n1 = nr[i * 3 + 1], n2 = nr[i * 3 + 2]
    if (use) {
      // How far below its own surface the vertex hangs (0, or a skirt's depth): every vertex stands on a point of its own grid.
      let below = 0
      if (own.ok) {
        const ix = Math.round((x - own.x0) / own.step), iz = Math.round((z - own.z0) / own.step)
        if (ix >= 0 && iz >= 0 && ix < own.n && iz < own.n) below = Math.min(0, h - own.heights[iz * own.n + ix])
        else {
          own.at(x, z, top)
          below = Math.min(0, h - top[0])
        }
      }
      use.at(x, z, a)
      h = a[0] + below
      n0 = a[1]
      n1 = a[2]
      n2 = a[3]
    }
    mz[i] = (h - fine.at[1]) / s
    mn[i * 3] = pack(n0)
    mn[i * 3 + 1] = pack(n1)
    mn[i * 3 + 2] = pack(n2)
  }
  return { mz, mn }
}

/**
 * When (s, at most `limit`) a point leaving (px, py) at (vx, vy) m/s first comes within `edge` m of bounds [x0, y0, x1, y1]:
 * the ray against the bounds grown by `edge` (square corners: at worst a little early). Infinity if not within `limit`.
 */
export function arrival(b: number[], edge: number, px: number, py: number, vx: number, vy: number, limit: number) {
  let t0 = 0
  let t1 = limit
  for (let k = 0; k < 2; k++) {
    const p = k ? py : px, v = k ? vy : vx, lo = b[k] - edge, hi = b[k + 2] + edge
    if (Math.abs(v) < 1e-9) {
      if (p < lo || p > hi) return Infinity
      continue
    }
    let a = (lo - p) / v, c = (hi - p) / v
    if (a > c) [a, c] = [c, a]
    t0 = Math.max(t0, a)
    t1 = Math.min(t1, c)
    if (t0 > t1) return Infinity
  }
  return t0
}
