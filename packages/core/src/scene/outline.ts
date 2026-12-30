import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, MathUtils, type Mesh } from 'three'

/** The angle between two faces from which their edge is drawn, degrees. */
const SHARP = 20
/** Corners in the same tenth of a millimetre are one. */
const GRID = 1e4
const INK = '#2b3040'

/** Numbers found by a pair or a triple of whole numbers, in plain arrays: one entry in two is free, so a search is short. */
const roomFor = (count: number) => new Int32Array(2 ** Math.ceil(Math.log2(Math.max(4, count * 2)))).fill(-1)
const mixed = (h: number) => {
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  return h ^ (h >>> 13)
}

/**
 * The edges of a shape worth drawing, both ends of each (x, y, z): where two faces meet at more than `degrees`, and where a surface
 * ends. The same ones three's EdgesGeometry gives, which looks each corner and edge up by a text and takes many times as long.
 */
export function sharpEdges(geometry: BufferGeometry, degrees = SHARP): Float32Array {
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const vertices = position.count
  const triangles = Math.floor((index ? index.count : vertices) / 3)
  const limit = Math.cos(MathUtils.degToRad(degrees))

  // Where each vertex is, and the first one that stands at the same place.
  const at = new Float64Array(vertices * 3), cell = new Int32Array(vertices * 3), place = new Int32Array(vertices)
  const places = roomFor(vertices)
  for (let v = 0; v < vertices; v++) {
    const i = v * 3
    const x = cell[i] = Math.round((at[i] = position.getX(v)) * GRID)
    const y = cell[i + 1] = Math.round((at[i + 1] = position.getY(v)) * GRID)
    const z = cell[i + 2] = Math.round((at[i + 2] = position.getZ(v)) * GRID)
    let slot = mixed(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (places.length - 1)
    for (;;) {
      const other = places[slot]
      if (other < 0) {
        places[slot] = place[v] = v
        break
      }
      const o = other * 3
      if (cell[o] === x && cell[o + 1] === y && cell[o + 2] === z) {
        place[v] = other
        break
      }
      slot = (slot + 1) & (places.length - 1)
    }
  }

  // Each edge as its face goes round it, until the face on its other side turns up (`face` is then -1).
  const from = new Int32Array(triangles * 3), to = new Int32Array(triangles * 3), face = new Int32Array(triangles * 3)
  const ends = new Int32Array(triangles * 6)
  const table = roomFor(triangles * 3)
  let edges = 0
  /** The slot this edge has or would have. */
  const slotOf = (a: number, b: number) => {
    let slot = mixed(Math.imul(a, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b)) & (table.length - 1)
    for (let e = table[slot]; e >= 0 && (from[e] !== a || to[e] !== b); e = table[slot]) slot = (slot + 1) & (table.length - 1)
    return slot
  }

  const normals = new Float64Array(triangles * 3)
  const drawn: number[] = []
  const corner = [0, 0, 0]
  for (let t = 0; t < triangles; t++) {
    for (let j = 0; j < 3; j++) corner[j] = index ? index.getX(t * 3 + j) : t * 3 + j
    const a = corner[0], b = corner[1], c = corner[2]
    if (place[a] === place[b] || place[b] === place[c] || place[c] === place[a]) continue
    const i = a * 3, j = b * 3, k = c * 3
    const ux = at[k] - at[j], uy = at[k + 1] - at[j + 1], uz = at[k + 2] - at[j + 2]
    const vx = at[i] - at[j], vy = at[i + 1] - at[j + 1], vz = at[i + 2] - at[j + 2]
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const long = nx * nx + ny * ny + nz * nz
    const unit = long > 0 ? 1 / Math.sqrt(long) : 0
    normals[t * 3] = nx *= unit
    normals[t * 3 + 1] = ny *= unit
    normals[t * 3 + 2] = nz *= unit
    for (let s = 0; s < 3; s++) {
      const v = corner[s], w = corner[(s + 1) % 3]
      const twin = table[slotOf(place[w], place[v])]
      if (twin >= 0 && face[twin] >= 0) {
        const f = face[twin] * 3
        if (nx * normals[f] + ny * normals[f + 1] + nz * normals[f + 2] <= limit) drawn.push(v, w)
        face[twin] = -1
        continue
      }
      const slot = slotOf(place[v], place[w])
      if (table[slot] >= 0) continue
      table[slot] = edges
      from[edges] = place[v]
      to[edges] = place[w]
      face[edges] = t
      ends[edges * 2] = v
      ends[edges * 2 + 1] = w
      edges++
    }
  }
  for (let e = 0; e < edges; e++) if (face[e] >= 0) drawn.push(ends[e * 2], ends[e * 2 + 1])

  const lines = new Float32Array(drawn.length * 3)
  drawn.forEach((v, i) => lines.set(at.subarray(v * 3, v * 3 + 3), i * 3))
  return lines
}

const trianglesOf = ({ geometry }: Mesh) => (geometry.getIndex() ?? geometry.getAttribute('position')).count

/**
 * The drawing style's outlines, made the first time it is used: a few milliseconds a frame, the biggest parts first, so the page goes on
 * answering while the lines fill in. Parts of one shape share their lines.
 */
export class Outlines {
  private readonly ink = new LineBasicMaterial({ color: INK })
  private readonly faint = new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.12 })
  private readonly shapes = new Map<BufferGeometry, BufferGeometry>()
  /** What each part's outline should look like now, made or not. */
  private readonly parts = new Map<Mesh, { on: boolean; dimmed: boolean; lines: LineSegments | null }>()
  /** Still to make, the biggest last. */
  private readonly left: Mesh[]

  constructor(meshes: Mesh[]) {
    this.left = [...meshes].sort((a, b) => trianglesOf(a) - trianglesOf(b))
    for (const mesh of meshes) this.parts.set(mesh, { on: false, dimmed: false, lines: null })
  }

  show(mesh: Mesh, on: boolean, dimmed: boolean) {
    const part = this.parts.get(mesh)!
    part.on = on
    part.dimmed = dimmed
    this.dress(part)
  }

  /** Makes some more, for about this many milliseconds; whether any are left. */
  make(ms: number) {
    const end = performance.now() + ms
    while (this.left.length && performance.now() < end) {
      const mesh = this.left.pop()!
      let shape = this.shapes.get(mesh.geometry)
      if (!shape) {
        shape = new BufferGeometry().setAttribute('position', new BufferAttribute(sharpEdges(mesh.geometry), 3))
        this.shapes.set(mesh.geometry, shape)
      }
      const lines = new LineSegments(shape, this.ink)
      lines.raycast = () => {} // outlines must never block picking
      mesh.add(lines)
      const part = this.parts.get(mesh)!
      part.lines = lines
      this.dress(part)
    }
    return this.left.length > 0
  }

  private dress({ on, dimmed, lines }: { on: boolean; dimmed: boolean; lines: LineSegments | null }) {
    if (!lines) return
    lines.visible = on
    lines.material = dimmed ? this.faint : this.ink
  }

  dispose() {
    for (const { lines } of this.parts.values()) lines?.removeFromParent()
    for (const shape of this.shapes.values()) shape.dispose()
    this.ink.dispose()
    this.faint.dispose()
  }
}
