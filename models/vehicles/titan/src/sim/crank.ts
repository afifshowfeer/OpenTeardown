/**
 * The V6's crank, rods, pistons and firing (task 13 phase 2): one table, worked out from spec.ts ENGINE and ENGINE_LAYOUT, that
 * the drawing, the readouts and (from phase 10) the sound all read. engine.ts turns the crank; nothing here is felt.
 *
 * - **Angles** are the crank's, from cylinder 1 at the top of its firing stroke, growing as it turns: clockwise seen from the
 *   front, about −Z, the engine's top going to the truck's left (+X). A four-stroke cycle is two turns, 4π.
 * - **Two rods share each of the three throws**, so the banks' pistons on a throw reach their tops 90° apart, and the engine
 *   fires in pairs: 90° then 150°, three times a cycle (1-4-2-5-3-6).
 *
 * Truck frame: X left, Y up, Z forward, m. No 3D code; nothing here allocates once made.
 */

import { ENGINE, ENGINE_LAYOUT } from '../spec.ts'

/** A four-stroke cycle: two turns of the crank, rad. */
export const CYCLE = 4 * Math.PI
const DEG = Math.PI / 180
/** Half the stroke: from the crank's centre to a throw's. */
export const CRANK_RADIUS = ENGINE.stroke / 2

export interface Cylinder {
  /** 1 to 6: 1 to 3 on the right bank, 4 to 6 on the left, each from the front. */
  number: number
  /** −1 the right bank, 1 the left; and its cylinders' lean from straight up, rad (positive to the left). */
  bank: -1 | 1
  lean: number
  /** Which of the three throws its rod is on, 0 to 2. */
  throw: number
  /** Where it stands along the truck, m. */
  z: number
  /** The crank's angle at the top of its firing stroke, rad, 0 up to 4π. */
  fires: number
}

/** Where each throw stands with the crank at 0, rad, clockwise from straight up seen from the front. */
export const THROWS = ENGINE.throws.map((a) => a * DEG)

export const CYLINDERS: readonly Cylinder[] = (() => {
  const each = ENGINE.cylinders / 2
  const list = Array.from({ length: ENGINE.cylinders }, (_, i): Cylinder => {
    const bank = i < each ? -1 : 1, k = i % each
    return {
      number: i + 1, bank, lean: (bank * ENGINE.bankAngle * DEG) / 2, throw: k, fires: 0,
      z: ENGINE_LAYOUT.backZ + ENGINE_LAYOUT.firstZ + (each - 1 - k) * ENGINE_LAYOUT.pitch + (bank > 0 ? ENGINE_LAYOUT.bankOffset : 0),
    }
  })
  // Each piston is at its top every turn, when its throw points along its bank: it fires at the next of those in the order.
  let last = -1e-6
  for (const n of ENGINE.firingOrder) {
    const c = list[n - 1]
    const top = c.lean - THROWS[c.throw]
    c.fires = top + 2 * Math.PI * Math.ceil((last - top) / (2 * Math.PI) - 1e-9)
    if (Math.abs(c.fires) < 1e-9) c.fires = 0
    last = c.fires + 1e-6
  }
  return list
})()

/** How far cylinder `c` is into its cycle, rad, 0 (the top of its firing stroke) up to 4π. */
export function phaseOf(c: Cylinder, crank: number) {
  const p = crank - c.fires
  return p - CYCLE * Math.floor(p / CYCLE)
}

/** A throw's pin for a crank angle: its X and its height over the crank's centre line. */
export const pinX = (k: number, crank: number) => CRANK_RADIUS * Math.sin(THROWS[k] + crank)
export const pinY = (k: number, crank: number) => CRANK_RADIUS * Math.cos(THROWS[k] + crank)

/** How far a cylinder's piston pin is from the crank's centre line, along its bank, m: `CRANK_RADIUS` + the rod at its top. */
export function pistonPin(c: Cylinder, crank: number) {
  const a = THROWS[c.throw] + crank - c.lean, s = CRANK_RADIUS * Math.sin(a)
  return CRANK_RADIUS * Math.cos(a) + Math.sqrt(ENGINE.rod * ENGINE.rod - s * s)
}

/** How far a rod leans from its cylinder's line, rad (positive to the crank pin's left of it, seen as the crank turns). */
export function rodLean(c: Cylinder, crank: number) {
  return Math.asin((CRANK_RADIUS * Math.sin(THROWS[c.throw] + crank - c.lean)) / ENGINE.rod)
}
