/**
 * A tiny PNG reader for world/export/surface.png: 8-bit greyscale (one surface id per 2 m cell), as wb/export.py
 * writes it. The zlib step is passed in, so the same code runs in node (zlib.inflateSync) and in the browser
 * (DecompressionStream('deflate')). Handles every PNG row filter, so a re-saved file still reads.
 */

export interface GreyImage {
  width: number
  height: number
  /** One byte per pixel, rows top (north) to bottom (south). */
  pixels: Uint8Array
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

/** The PNG's header and its concatenated IDAT data (still compressed). */
export function pngChunks(bytes: Uint8Array): { width: number; height: number; bitDepth: number; colourType: number; idat: Uint8Array } {
  for (let i = 0; i < 8; i++) if (bytes[i] !== SIGNATURE[i]) throw new Error('not a PNG')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let pos = 8
  let width = 0, height = 0, bitDepth = 0, colourType = 0
  const parts: Uint8Array[] = []
  while (pos + 8 <= bytes.length) {
    const len = view.getUint32(pos)
    const type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7])
    const data = bytes.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = view.getUint32(pos + 8)
      height = view.getUint32(pos + 12)
      bitDepth = bytes[pos + 16]
      colourType = bytes[pos + 17]
    } else if (type === 'IDAT') parts.push(data)
    else if (type === 'IEND') break
    pos += 12 + len
  }
  let n = 0
  for (const p of parts) n += p.length
  const idat = new Uint8Array(n)
  let o = 0
  for (const p of parts) { idat.set(p, o); o += p.length }
  return { width, height, bitDepth, colourType, idat }
}

/** Undoes the row filters of an inflated 8-bit greyscale image (one byte per pixel). */
export function unfilterGrey(raw: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height)
  const stride = width + 1
  if (raw.length < stride * height) throw new Error('PNG data too short')
  for (let r = 0; r < height; r++) {
    const f = raw[r * stride]
    const src = r * stride + 1
    const row = r * width
    const prev = row - width
    for (let c = 0; c < width; c++) {
      const x = raw[src + c]
      const a = c > 0 ? out[row + c - 1] : 0
      const b = r > 0 ? out[prev + c] : 0
      const d = r > 0 && c > 0 ? out[prev + c - 1] : 0
      let v: number
      if (f === 0) v = x
      else if (f === 1) v = x + a
      else if (f === 2) v = x + b
      else if (f === 3) v = x + ((a + b) >> 1)
      else {
        const p = a + b - d
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - d)
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : d)
      }
      out[row + c] = v & 255
    }
  }
  return out
}

/**
 * height.bin, inflated, as heights in steps (rows south to north). The file holds what each height differs by from
 * west + south − south-west (mod 65536, its sign in bit 0), all low bytes first (world/wb/export.py `packed`).
 */
export function unpackHeights(inflated: Uint8Array, columns: number, rows: number): Uint16Array {
  const n = columns * rows
  if (inflated.length !== 2 * n) throw new Error(`height.bin: ${inflated.length} bytes for ${columns} x ${rows}`)
  const out = new Uint16Array(n)
  for (let r = 0, i = 0; r < rows; r++) {
    let left = 0
    let corner = 0
    for (let c = 0; c < columns; c++, i++) {
      const z = inflated[i] | (inflated[n + i] << 8)
      const below = r ? out[i - columns] : 0
      out[i] = left + below - corner + ((z >>> 1) ^ -(z & 1))
      left = out[i]
      corner = below
    }
  }
  return out
}

/** The browser's zlib. */
export async function inflateAsync(zlib: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([zlib as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Decodes an 8-bit greyscale PNG with the given zlib inflate (synchronous). */
export function decodeGreyPng(bytes: Uint8Array, inflate: (zlib: Uint8Array) => Uint8Array): GreyImage {
  const h = pngChunks(bytes)
  if (h.bitDepth !== 8 || h.colourType !== 0) throw new Error(`surface.png must be 8-bit grey (got depth ${h.bitDepth}, type ${h.colourType})`)
  return { width: h.width, height: h.height, pixels: unfilterGrey(inflate(h.idat), h.width, h.height) }
}

/** The same, in the browser: zlib through DecompressionStream('deflate'). */
export async function decodeGreyPngAsync(bytes: Uint8Array): Promise<GreyImage> {
  const h = pngChunks(bytes)
  if (h.bitDepth !== 8 || h.colourType !== 0) throw new Error('surface.png must be 8-bit grey')
  return { width: h.width, height: h.height, pixels: unfilterGrey(await inflateAsync(h.idat), h.width, h.height) }
}
