// The car's surface textures (CAR_REVAMP.md 6.4): tileable normal maps drawn from height fields, so they can be made
// again from this file alone. Each is written raw and turned into KTX2 by the world's encoder (world/bake_textures.mjs),
// full size and, for phones, half.
//
//   node models/vehicles/aster-a1/textures/make_textures.mjs
//
// Writes textures/<name>.ktx2 and textures/half/<name>.ktx2 beside this file. How large each tile is on the car, and how
// strongly each material takes it, is in src/scene/carTextures.ts.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const SIZE = 512
const raw = join(here, '.cache', 'raw')
mkdirSync(raw, { recursive: true })

/** A repeatable random number from integers. */
function hash(...n) {
  let h = 2166136261
  for (const v of n) h = Math.imul(h ^ (v | 0), 16777619) ^ (h >>> 13)
  h = Math.imul(h ^ (h >>> 16), 2246822507)
  h = Math.imul(h ^ (h >>> 13), 3266489909)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const smooth = (t) => t * t * (3 - 2 * t)

/** Value noise that repeats every `period` cells (x and y in cells). */
function noise(x, y, period, seed) {
  const xi = Math.floor(x), yi = Math.floor(y)
  const fx = smooth(x - xi), fy = smooth(y - yi)
  const at = (i, j) => hash(((i % period) + period) % period, ((j % period) + period) % period, seed)
  const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1)
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
}

/** Several octaves of noise, 0 to 1, repeating over the tile; `cells` across at the first octave. */
function fbm(u, v, cells, octaves, seed) {
  let sum = 0, weight = 0, amp = 1
  for (let o = 0; o < octaves; o++) {
    const n = cells << o
    sum += amp * noise(u * n, v * n, n, seed + o)
    weight += amp
    amp *= 0.5
  }
  return sum / weight
}

/** The nearest and second nearest of a jittered grid of points, repeating over the tile, in cells. */
function cells(u, v, n, seed) {
  const x = u * n, y = v * n
  const xi = Math.floor(x), yi = Math.floor(y)
  let f1 = 9, f2 = 9
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i, cy = yi + j
      const wx = ((cx % n) + n) % n, wy = ((cy % n) + n) % n
      const px = cx + 0.15 + 0.7 * hash(wx, wy, seed), py = cy + 0.15 + 0.7 * hash(wx, wy, seed + 1)
      const d = Math.hypot(px - x, py - y)
      if (d < f1) { f2 = f1; f1 = d } else if (d < f2) f2 = d
    }
  }
  return { f1, f2 }
}

/** Heights, 0 to 1, of each texture over its tile (u and v from 0 to 1). */
const HEIGHTS = {
  // Grained plastic: a fine pebble, small rounded domes with flat ground between.
  grain: (u, v) => {
    const { f1 } = cells(u, v, 64, 11)
    return 0.75 * Math.max(0, 1 - (f1 / 0.62) ** 2) + 0.25 * fbm(u, v, 32, 3, 12)
  },
  // Leatherette: larger irregular plates parted by soft creases, with a faint tooth.
  leather: (u, v) => {
    const { f1, f2 } = cells(u, v, 28, 21)
    return 0.7 * smooth(Math.min(1, (f2 - f1) / 0.32)) + 0.3 * fbm(u, v, 24, 4, 22)
  },
  // Seat fabric: a plain weave, each thread passing over one and under the next, with fibres along it.
  fabric: (u, v) => {
    const n = 48
    const x = u * n, y = v * n
    const across = (t) => Math.max(0, Math.cos(Math.PI * ((t % 1) - 0.5) * 1.6))
    const flip = (Math.floor(x) + Math.floor(y)) % 2 === 0 ? 1 : -1
    const lift = (t) => 0.5 + 0.5 * flip * Math.cos(Math.PI * ((t % 1) - 0.5) * 2)
    const warp = across(y) * (0.55 + 0.45 * lift(x))
    const weft = across(x) * (0.55 + 0.45 * (1 - lift(y)))
    return 0.85 * Math.max(warp, weft) + 0.15 * fbm(u, v, 96, 2, 31)
  },
  // Carpet: tufts of loops, close set and uneven.
  carpet: (u, v) => {
    const { f1 } = cells(u, v, 96, 41)
    return 0.55 * Math.max(0, 1 - f1 / 0.7) + 0.45 * fbm(u, v, 64, 3, 42)
  },
  // Headliner felt: soft, fine and shallow.
  felt: (u, v) => fbm(u, v, 48, 4, 51),
}

/** A tangent-space normal map (OpenGL: green up) from a height field, `depth` the height's strength in pixels. */
function normalMap(height, depth) {
  const h = new Float32Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) h[y * SIZE + x] = height((x + 0.5) / SIZE, (y + 0.5) / SIZE)
  const at = (x, y) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]
  const out = Buffer.alloc(8 + SIZE * SIZE * 4)
  out.writeUInt32LE(SIZE, 0)
  out.writeUInt32LE(SIZE, 4)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      // Rows run from the top, and v grows downwards there, so up the picture is minus y.
      const dx = (at(x + 1, y) - at(x - 1, y)) * depth
      const dy = (at(x, y - 1) - at(x, y + 1)) * depth
      const k = 1 / Math.hypot(dx, dy, 2)
      const i = 8 + (y * SIZE + x) * 4
      out[i] = Math.round((-dx * k * 0.5 + 0.5) * 255)
      out[i + 1] = Math.round((-dy * k * 0.5 + 0.5) * 255)
      out[i + 2] = Math.round((2 * k * 0.5 + 0.5) * 255)
      out[i + 3] = 255
    }
  }
  return out
}

const DEPTH = { grain: 6, leather: 5, fabric: 7, carpet: 7, felt: 4 }
const textures = Object.entries(HEIGHTS).map(([name, height]) => {
  const source = join(raw, `${name}.raw`)
  writeFileSync(source, normalMap(height, DEPTH[name]))
  return { name, source, kind: 'normal', file: `textures/${name}.ktx2` }
})
const jobs = join(raw, 'jobs.json')
writeFileSync(jobs, JSON.stringify({ jobs: { out: join(here, '..'), cache: join(here, '.cache', 'ktx2'), textures } }))
execFileSync(process.execPath, [join(here, '..', 'world', 'bake_textures.mjs'), jobs, join(raw, 'report.json')], { stdio: 'inherit' })
