/**
 * A map of the island to mark things on (task 10's tools: where the fuzz driver's falls and launches happen, where the pit
 * scan finds hollows): the land shaded by its slope and height, the sea, the roads, then dots. Written as a PNG with Node's
 * own zlib, no packages. Node only.
 */

import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import type { Terrain } from '@openteardown/drive/world/terrain.ts'

export interface Dot { x: number; y: number; colour: [number, number, number]; radius?: number }

/** The island from `min` to `max` (build axes, m) at `cell` metres a pixel. */
export class IslandMap {
  readonly size: number
  readonly rgb: Uint8Array
  readonly T: Terrain
  readonly min: number
  readonly max: number
  readonly cell: number

  constructor(T: Terrain, min = -640, max = 640, cell = 2) {
    this.T = T
    this.min = min
    this.max = max
    this.cell = cell
    const n = (this.size = Math.round((max - min) / cell))
    this.rgb = new Uint8Array(n * n * 3)
    for (let row = 0; row < n; row++) {
      for (let col = 0; col < n; col++) {
        const [x, y] = this.world(col, row)
        const z = T.landHeight(x, y)
        const o = 3 * (row * n + col)
        if (T.inSea(x, y)) {
          const d = Math.min(1, Math.max(0, -z / 12))
          this.rgb.set([Math.round(150 - 90 * d), Math.round(190 - 80 * d), Math.round(215 - 40 * d)], o)
          continue
        }
        // Light from the north-west, and a little colour by height.
        const e = cell
        const gx = (T.landHeight(x + e, y) - T.landHeight(x - e, y)) / (2 * e)
        const gy = (T.landHeight(x, y + e) - T.landHeight(x, y - e)) / (2 * e)
        const shade = Math.max(0.25, Math.min(1.25, 0.85 + 0.6 * (gx * 0.7 - gy * 0.7) / Math.sqrt(1 + gx * gx + gy * gy)))
        const h = Math.min(1, Math.max(0, z / 160))
        this.rgb.set([clamp((175 + 40 * h) * shade), clamp((190 - 20 * h) * shade), clamp((150 - 10 * h) * shade)], o)
      }
    }
    for (const r of T.roads) {
      for (let i = 0; i + 1 < r.n; i++) {
        const steps = Math.ceil(Math.hypot(r.x[i + 1] - r.x[i], r.y[i + 1] - r.y[i]) / (cell / 2))
        for (let k = 0; k <= steps; k++) {
          const t = k / Math.max(1, steps)
          this.disc(r.x[i] + t * (r.x[i + 1] - r.x[i]), r.y[i] + t * (r.y[i + 1] - r.y[i]), [90, 90, 96], Math.max(1, r.h[i] / cell))
        }
      }
    }
  }

  /** The middle of pixel (col, row) in build axes (north up). */
  world(col: number, row: number): [number, number] {
    return [this.min + (col + 0.5) * this.cell, this.max - (row + 0.5) * this.cell]
  }

  /** A filled circle at (x, y), `radius` pixels. */
  disc(x: number, y: number, colour: [number, number, number], radius = 2.5) {
    const n = this.size
    const cx = (x - this.min) / this.cell, cy = (this.max - y) / this.cell
    const r = Math.max(0.6, radius)
    for (let row = Math.floor(cy - r); row <= Math.ceil(cy + r); row++) {
      for (let col = Math.floor(cx - r); col <= Math.ceil(cx + r); col++) {
        if (row < 0 || col < 0 || row >= n || col >= n) continue
        if ((col + 0.5 - cx) ** 2 + (row + 0.5 - cy) ** 2 > r * r) continue
        this.rgb.set(colour, 3 * (row * n + col))
      }
    }
  }

  /** A pixel's colour, mixed with what is there (`alpha` 0 to 1). */
  tint(x: number, y: number, colour: [number, number, number], alpha: number) {
    const n = this.size
    const col = Math.floor((x - this.min) / this.cell), row = Math.floor((this.max - y) / this.cell)
    if (row < 0 || col < 0 || row >= n || col >= n) return
    const o = 3 * (row * n + col)
    for (let k = 0; k < 3; k++) this.rgb[o + k] = clamp(this.rgb[o + k] * (1 - alpha) + colour[k] * alpha)
  }

  dots(dots: Dot[]) {
    for (const d of dots) {
      this.disc(d.x, d.y, [20, 20, 20], (d.radius ?? 2.5) + 1)
      this.disc(d.x, d.y, d.colour, d.radius ?? 2.5)
    }
  }

  save(path: string) {
    writeFileSync(path, png(this.size, this.size, this.rgb))
  }
}

const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))

/** An RGB image as a PNG file. */
export function png(width: number, height: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0
    Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1)
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(td) >>> 0)
    return Buffer.concat([len, td, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}
