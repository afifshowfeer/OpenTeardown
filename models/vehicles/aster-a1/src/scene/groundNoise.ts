/**
 * The ground shader's noise: a seamless 256 x 256 tile of RGBA8, made once as the island loads. Every channel is spread
 * evenly from 0 to 255, so "above 0.8" is a fifth of the land. Red, green and blue have five octaves from four
 * cells a side; alpha only the first two, for outlines that bend slowly.
 */
export function noiseTile(size = 256, seed = 7): Uint8Array {
  let state = seed
  const random = () => {
    // mulberry32
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const out = new Uint8Array(size * size * 4)
  for (let channel = 0; channel < 4; channel++) {
    const sum = new Float64Array(size * size)
    for (let octave = 0; octave < (channel === 3 ? 2 : 5); octave++) {
      const cells = 4 << octave
      const values = Float64Array.from({ length: cells * cells }, random)
      const weight = 0.55 ** octave
      for (let y = 0; y < size; y++) {
        const v = (y * cells) / size
        const y0 = Math.floor(v), fy = fade(v - y0), y1 = (y0 + 1) % cells
        for (let x = 0; x < size; x++) {
          const u = (x * cells) / size
          const x0 = Math.floor(u), fx = fade(u - x0), x1 = (x0 + 1) % cells
          const top = values[y0 * cells + x0] * (1 - fx) + values[y0 * cells + x1] * fx
          const low = values[y1 * cells + x0] * (1 - fx) + values[y1 * cells + x1] * fx
          sum[y * size + x] += weight * (top * (1 - fy) + low * fy)
        }
      }
    }
    const order = Uint32Array.from(sum, (_, i) => i).sort((a, b) => sum[a] - sum[b])
    order.forEach((i, rank) => { out[i * 4 + channel] = Math.floor((rank * 256) / order.length) })
  }
  return out
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
