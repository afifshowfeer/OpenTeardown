import type { Headlamps, LampThrow } from '@openteardown/drive/drive/driveVehicle.ts'
import { cutoff } from '../../../aster-a1/src/sim/beams.ts'
import type { LampKind, LampLevels } from '../sim/lamps.ts'

/**
 * What the truck's lamps light on the island by night, and on the truck itself (aster-a1 src/scene/headlampBeam.ts draws it): its own
 * headlamp beams, and a soft cone for each of its other lamps where the model has them (blender/bodyparts.py `lamp_parts`).
 */

const bell = (x: number, width: number) => Math.exp(-0.5 * (x / width) ** 2)
const step = (x: number, width: number) => 1 / (1 + Math.exp((-4 * x) / width))

/**
 * The headlamps stand 1.33 m up, twice as high as the car's: thrown by them, the car's beams burn one spot out 10 m ahead and leave
 * the ground before the bumper black. So less light there and more below it, spread wide, and the main beam in the distance alone.
 */
export const truckHeadlamps: Headlamps = {
  dipped: (h, v) => step(cutoff(h) - v, 0.22) * (1.7 * bell(h + 1.2, 6) * bell(v + 1.3, 1.1) + 0.15 * bell(h, 22) * bell(v + 9, 9)) + 0.006 * bell(h, 20) * bell(v, 9),
  main: (h, v) => 2 * bell(h, 5) * bell(v - 0.2, 1.8) + 0.14 * bell(h, 13) * bell(v, 3.2),
  apart: 0.985,
}

type Colour = readonly [number, number, number]
const WHITE: Colour = [0.95, 0.97, 1], AMBER: Colour = [1, 0.24, 0]

interface Throw extends LampThrow { readonly from: Partial<Record<LampKind, number>>; readonly tint: Colour }
/** `from`: the lamps it stands for, and each one's strength at full (the brake lamps' is 1). */
const lamp = (name: string, from: Throw['from'], tint: Colour, at: LampThrow['at'], aim: LampThrow['aim'],
  cone: number, soft: number, reach: number, near: number): Throw => ({ name, from, tint, at, aim, cone, soft, reach, near, colour: [0, 0, 0] })

const sides = [['L', 1], ['R', -1]] as const
export const truckThrows: readonly Throw[] = [
  // Far and narrow from the bull bar; from the roof wide, over the verges and whatever stands on them.
  lamp('driving', { driving: 800 }, WHITE, [0, 1.43, 4.85], [0, 0.03, 1], 13, 1, 260, 900),
  lamp('roof', { roof: 130 }, WHITE, [0, 3.5, 4.05], [0, -0.09, 1], 40, 0.85, 150, 500),
  // The fog lamps: low, wide and short. The position lamps' glow on the ground shares their place.
  lamp('nose', { fog: 8, position: 0.5 }, WHITE, [0, 1, 4.7], [0, -0.42, 1], 68, 0.6, 30, 14),
  lamp('work', { work: 18 }, WHITE, [0, 3.33, 1.8], [0, -0.8, -1], 64, 0.7, 30, 14),
  lamp('beacon', { beacon: 7 }, AMBER, [0, 3.95, 3.95], [0, -1, 0], 115, 0.4, 32, 16),
  ...sides.flatMap(([s, x]) => [
    lamp(`turnFront${s}`, { [`turn${s}`]: 1.5 }, AMBER, [x * 1.4, 1.25, 4.6], [x, -0.7, 1], 100, 0.6, 11, 1.2),
    lamp(`turnRear${s}`, { [`turn${s}`]: 1.5 }, AMBER, [x * 1.3, 0.86, -4.3], [x, -0.6, -1], 100, 0.6, 11, 1.2),
    lamp(`side${s}`, { [`side${s}`]: 0.14 }, AMBER, [x * 1.45, 1.1, 0.9], [x, -1, 0], 85, 0.7, 6, 0.7),
  ]),
]

/** Sets every throw's colour for these levels; null: all dark. */
export function lightThrows(levels: LampLevels | null) {
  for (const t of truckThrows) {
    let k = 0
    if (levels) for (const kind in t.from) k += t.from[kind as LampKind]! * levels[kind as LampKind]
    for (let i = 0; i < 3; i++) t.colour[i] = t.tint[i] * k
  }
}
