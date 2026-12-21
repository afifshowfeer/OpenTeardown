/**
 * The headlamps' beams as pictures (docs/CAR_REVAMP.md 8.4): how bright the light is in each direction ahead, for a spot
 * light to throw. Angles in degrees as the driver sees them: `h` to the right, `v` up. Plain code, tested under node.
 */

const RAD = Math.PI / 180
/** Half the angle of the cone the pictures are drawn for, degrees. */
export const BEAM_CONE = 40
/** The dipped beam's aim: 1% down, so from 0.62 m up it reaches the road some 60 m ahead. */
export const DIP = Math.atan(0.01) / RAD
/** Where the beam kicks up for the verge: on the left, as the car drives on the left. 15° up, as far as this, degrees. */
const KICK = { slope: Math.tan(15 * RAD), most: 1.9 }

const bell = (x: number, width: number) => Math.exp(-0.5 * (x / width) ** 2)
const step = (x: number, width: number) => 1 / (1 + Math.exp((-4 * x) / width))

/** The height of the dipped beam's upper edge at `h`, degrees. */
export const cutoff = (h: number) => -DIP + Math.min(KICK.most, Math.max(0, -h) * KICK.slope)

/** Dipped: flat along the top, rising to the left, brightest just under the edge and spreading wide near the car. */
export function dippedBeam(h: number, v: number) {
  const under = step(cutoff(h) - v, 0.22)
  const hot = bell(h + 1.2, 4.5) * bell(v + 1.6, 1.5)
  const spread = bell(h, 17) * bell(v + 4.2, 4.2) * 0.34
  return under * (hot + spread) + 0.006 * bell(h, 20) * bell(v, 9)
}

/** Main: a round, far-reaching middle over a wide low spread. */
export const mainBeam = (h: number, v: number) => 1.25 * bell(h, 3.2) * bell(v - 0.2, 2.1) + 0.3 * bell(h, 11) * bell(v, 4.5)

/**
 * A square picture of a beam for a spot light whose cone is `half` degrees from its middle to its edge, `size` across,
 * from the bottom row up and from the driver's left.
 */
export function beamPicture(beam: (h: number, v: number) => number, half: number, size: number): Float32Array {
  const out = new Float32Array(size * size)
  const reach = Math.tan(half * RAD)
  for (let y = 0; y < size; y++) {
    const ty = (((y + 0.5) / size) * 2 - 1) * reach
    for (let x = 0; x < size; x++) {
      const tx = (((x + 0.5) / size) * 2 - 1) * reach
      out[y * size + x] = beam(Math.atan(tx) / RAD, Math.atan(ty / Math.hypot(1, tx)) / RAD)
    }
  }
  return out
}
