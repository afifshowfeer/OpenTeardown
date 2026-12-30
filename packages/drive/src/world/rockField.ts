// Zone 4's rock crawl (world revamp phase 8A): the triangles world/wb/zones/rock_crawl.py makes, drawn in Blender as
// RockGarden_field and felt here, the same triangles, so what you see is what the tyres meet. Inside its rectangle it
// is the ground (terrain.ts asks it first); outside it says nothing.
//
// rock_field.bin (zlib, little-endian): `vertices` x (uint16 i, uint16 j, uint16 height in mm over z0), then
// `triangles` x 3 uint32 vertex indices, then the surface map, uint8 codes into `surfaces`, `surface_size[1]` to a row
// along s. Vertex (i, j) stands at origin + along * (s0 + i * step) + left * (o0 + j * step), left being `along` turned
// a quarter anticlockwise. No allocation once made.

export interface RockFieldHeader {
  kind: 'rock_field'
  file: string
  origin: [number, number]
  along: [number, number]
  s0: number
  o0: number
  step: number
  cells: [number, number]
  outline: [number, number][]
  z0: number
  zstep: number
  vertices: number
  triangles: number
  surfaces: string[]
  surface_cell: number
  surface_size: [number, number]
}

/** Triangles in a bucket this many grid cells on a side. (With 8, a height among the rocks looked through up to 146 triangles, and
 *  they were four tenths of what the truck's physics cost there; with 2 it is 18 at most, for 2 MB more.) */
const BUCKET = 2

export class RockField {
  readonly header: RockFieldHeader
  private readonly vi: Uint16Array
  private readonly vj: Uint16Array
  private readonly vz: Float64Array
  private readonly tri: Uint32Array
  private readonly surf: Uint8Array
  private readonly start: Int32Array
  private readonly items: Int32Array
  private readonly nbi: number
  private readonly nbj: number
  private readonly ox: number
  private readonly oy: number
  private readonly tx: number
  private readonly ty: number
  private readonly inv: number
  /** The box round the field (world), a little over: most of the island is outside it. */
  private readonly box = [Infinity, Infinity, -Infinity, -Infinity]

  constructor(header: RockFieldHeader, bytes: Uint8Array) {
    this.header = header
    const nv = header.vertices
    const nt = header.triangles
    const [ns, no] = header.surface_size
    const need = nv * 6 + nt * 12 + ns * no
    if (bytes.byteLength !== need) throw new Error(`rock_field.bin: ${bytes.byteLength} bytes, expected ${need}`)
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.vi = new Uint16Array(nv)
    this.vj = new Uint16Array(nv)
    this.vz = new Float64Array(nv)
    for (let k = 0; k < nv; k++) {
      this.vi[k] = view.getUint16(k * 6, true)
      this.vj[k] = view.getUint16(k * 6 + 2, true)
      this.vz[k] = header.z0 + view.getUint16(k * 6 + 4, true) * header.zstep
    }
    this.tri = new Uint32Array(nt * 3)
    const t0 = nv * 6
    for (let k = 0; k < nt * 3; k++) this.tri[k] = view.getUint32(t0 + k * 4, true)
    this.surf = bytes.slice(t0 + nt * 12, need)
    const [ni, nj] = header.cells
    this.nbi = Math.ceil(ni / BUCKET)
    this.nbj = Math.ceil(nj / BUCKET)
    // Each triangle into every bucket its bounding box touches (counted, then filled).
    const count = new Int32Array(this.nbi * this.nbj + 1)
    const eachBucket = (t: number, f: (b: number) => void) => {
      const a = this.tri[t * 3], b = this.tri[t * 3 + 1], c = this.tri[t * 3 + 2]
      const i0 = Math.min(this.vi[a], this.vi[b], this.vi[c]), i1 = Math.max(this.vi[a], this.vi[b], this.vi[c])
      const j0 = Math.min(this.vj[a], this.vj[b], this.vj[c]), j1 = Math.max(this.vj[a], this.vj[b], this.vj[c])
      const bi1 = Math.min(this.nbi - 1, Math.floor(i1 / BUCKET)), bj1 = Math.min(this.nbj - 1, Math.floor(j1 / BUCKET))
      for (let bi = Math.floor(i0 / BUCKET); bi <= bi1; bi++)
        for (let bj = Math.floor(j0 / BUCKET); bj <= bj1; bj++) f(bi * this.nbj + bj)
    }
    for (let t = 0; t < nt; t++) eachBucket(t, (b) => count[b + 1]++)
    for (let b = 0; b < count.length - 1; b++) count[b + 1] += count[b]
    this.start = count
    this.items = new Int32Array(count[count.length - 1])
    const fill = count.slice(0, count.length - 1)
    for (let t = 0; t < nt; t++) eachBucket(t, (b) => { this.items[fill[b]++] = t })
    ;[this.ox, this.oy] = header.origin
    const n = Math.hypot(header.along[0], header.along[1])
    this.tx = header.along[0] / n
    this.ty = header.along[1] / n
    this.inv = 1 / header.step
    for (const i of [0, ni]) for (const j of [0, nj]) {
      const s = header.s0 + i * header.step, o = header.o0 + j * header.step
      const x = this.ox + this.tx * s - this.ty * o, y = this.oy + this.ty * s + this.tx * o
      this.box[0] = Math.min(this.box[0], x - 0.01)
      this.box[1] = Math.min(this.box[1], y - 0.01)
      this.box[2] = Math.max(this.box[2], x + 0.01)
      this.box[3] = Math.max(this.box[3], y + 0.01)
    }
  }

  /** Grid coordinates (along, across, in cells) of a world point. */
  private u(x: number, y: number): number {
    return (((x - this.ox) * this.tx + (y - this.oy) * this.ty) - this.header.s0) * this.inv
  }

  private v(x: number, y: number): number {
    return ((-(x - this.ox) * this.ty + (y - this.oy) * this.tx) - this.header.o0) * this.inv
  }

  /** Whether (x, y) is on the field. */
  contains(x: number, y: number): boolean {
    const u = this.u(x, y)
    const v = this.v(x, y)
    return u >= 0 && v >= 0 && u <= this.header.cells[0] && v <= this.header.cells[1]
  }

  /** How far (x, y) is inside the field's rectangle, m (negative outside). */
  inside(x: number, y: number): number {
    const u = this.u(x, y)
    const v = this.v(x, y)
    const [ni, nj] = this.header.cells
    return Math.min(u, v, ni - u, nj - v) * this.header.step
  }

  /** The field's height at (x, y), NaN off it. */
  height(x: number, y: number): number {
    const box = this.box
    if (x < box[0] || y < box[1] || x > box[2] || y > box[3]) return NaN
    let u = this.u(x, y)
    let v = this.v(x, y)
    const [ni, nj] = this.header.cells
    if (!(u >= 0 && v >= 0 && u <= ni && v <= nj)) return NaN
    u = Math.min(u, ni - 1e-9)
    v = Math.min(v, nj - 1e-9)
    const b = Math.floor(u / BUCKET) * this.nbj + Math.floor(v / BUCKET)
    const vi = this.vi, vj = this.vj, vz = this.vz, tri = this.tri
    let best = NaN
    let bestOut = Infinity
    for (let k = this.start[b], e = this.start[b + 1]; k < e; k++) {
      const t = this.items[k] * 3
      const a = tri[t], p = tri[t + 1], q = tri[t + 2]
      const ax = vi[a], ay = vj[a]
      const e1x = vi[p] - ax, e1y = vj[p] - ay, e2x = vi[q] - ax, e2y = vj[q] - ay
      const d = e1x * e2y - e1y * e2x
      const rx = u - ax, ry = v - ay
      const l1 = (rx * e2y - ry * e2x) / d
      const l2 = (e1x * ry - e1y * rx) / d
      const l0 = 1 - l1 - l2
      const out = -Math.min(l0, l1, l2)
      if (out <= 1e-9) return vz[a] * l0 + vz[p] * l1 + vz[q] * l2
      // Rounding on a shared edge: keep the nearest triangle in case none claims the point exactly.
      if (out < bestOut) {
        bestOut = out
        best = vz[a] * l0 + vz[p] * l1 + vz[q] * l2
      }
    }
    return best
  }

  /** The surface at (x, y) as an index into header.surfaces, -1 off the field. */
  surfaceCode(x: number, y: number): number {
    const u = this.u(x, y) * this.header.step / this.header.surface_cell
    const v = this.v(x, y) * this.header.step / this.header.surface_cell
    const [ns, no] = this.header.surface_size
    if (!(u >= 0 && v >= 0 && u <= ns && v <= no)) return -1
    return this.surf[Math.min(ns - 1, Math.floor(u)) * no + Math.min(no - 1, Math.floor(v))]
  }

  /** The surface's name at (x, y) (one of header.surfaces), '' off the field. */
  surface(x: number, y: number): string {
    const c = this.surfaceCode(x, y)
    return c < 0 ? '' : this.header.surfaces[c] ?? ''
  }
}
