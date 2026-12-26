/**
 * How gravel, dirt, grass, mud and sand differ from a road under a tyre (TEST_DRIVE 4.4, world revamp 6.5): the tyre sinks
 * in, which costs rolling resistance the more the heavier the wheel and the more it slips; a sliding tyre ploughs up a
 * bank before it, which holds it back, so it keeps more of its grip than on asphalt; and no two metres grip quite alike.
 * Illustrative figures. No 3D code; nothing here allocates, so it can run in the physics step.
 */

export const LOOSE_GROUND = {
  /** Rolling resistance of the tyre itself: what a surface has over this is from sinking in. */
  tyreRolling: 0.012,
  /** Sinking against load: the resistance coefficient goes with load to this power (Bekker, medium-loose soil). */
  loadPower: 1 / 3,
  nominalLoad: 3000,
  /** A wheel spinning or sliding digs itself in: up to this much more of it. */
  slipSinkage: 1.5,
  /** The share of the grip lost between peak and sliding that the bank in front gives back, once the tyre slides fully. */
  bank: 0.6,
  /** The share of sliding (0 rolling, 1 locked or standing spin) at which the bank starts to pile up and where it is whole. */
  bankFrom: 0.3,
  bankTo: 0.9,
  /** Grip from place to place: at most this much more or less, over patches about this large, m. */
  patchy: 0.08,
  patch: 1.7,
}

/** Rolling resistance coefficient of loose ground at a load (N) and a slip (0 rolling, 1 locked or spinning). */
export function looseRolling(rolling: number, load: number, slip: number): number {
  const L = LOOSE_GROUND
  const sink = Math.pow(Math.max(load, 200) / L.nominalLoad, L.loadPower) * (1 + L.slipSinkage * (slip > 1 ? 1 : slip))
  return L.tyreRolling + (rolling - L.tyreRolling) * sink
}

/** Sliding grip on loose ground, given how much of the tyre's movement over it is sliding (0 to 1). */
export function looseSlide(peak: number, slide: number, sliding: number): number {
  const L = LOOSE_GROUND
  const t = (sliding - L.bankFrom) / (L.bankTo - L.bankFrom)
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  return slide + (peak - slide) * L.bank * c * c * (3 - 2 * c)
}

/** A number from -1 to 1 for a point of a whole-number grid, always the same (integer hash). */
function hash(i: number, j: number): number {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + 8608) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h & 0xffff) / 32767.5 - 1
}

/** Factor on the grip at (x, y): 1 ± patchy, smooth, the same every time. */
export function patchyGrip(x: number, y: number): number {
  const fx = x / LOOSE_GROUND.patch, fy = y / LOOSE_GROUND.patch
  const i = Math.floor(fx), j = Math.floor(fy)
  let u = fx - i, v = fy - j
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  const n = a + u * (b - a) + v * (c - a) + u * v * (a - b - c + d)
  return 1 + LOOSE_GROUND.patchy * n
}
