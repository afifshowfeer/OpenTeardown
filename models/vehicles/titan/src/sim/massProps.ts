/**
 * Mass, centre of mass and inertia summed from parts (task 10's mass-from-parts method), for the Titan's sprung body,
 * its ballast and the whole truck. Each part is a uniform box. Truck frame: X left, Y up, Z forward (spec.ts).
 *
 * Inertia is about the centre of mass, along the truck's axes: roll about Z, pitch about X, yaw about Y. The off-axis
 * terms are kept (`xy`, `xz`, `yz`, products of inertia) so the chassis can tell whether they matter.
 * Runs once when a truck is built: it allocates, so it is not for the physics step.
 */

import { AXLE_Z, BALLAST, GEOMETRY, GUARDS, MASS, PARTS, type Part } from '../spec.ts'

export interface MassProps {
  mass: number
  /** Centre of mass, truck frame, m. */
  cg: [number, number, number]
  /** About the centre of mass, kg·m²: roll (Z), pitch (X), yaw (Y), and the products of inertia. */
  roll: number
  pitch: number
  yaw: number
  xy: number
  xz: number
  yz: number
}

/** Sums boxes into one body. */
export function sumParts(parts: readonly Part[]): MassProps {
  let m = 0
  let sx = 0, sy = 0, sz = 0
  for (const p of parts) {
    m += p.mass
    sx += p.mass * p.pos[0]
    sy += p.mass * p.pos[1]
    sz += p.mass * p.pos[2]
  }
  const cx = sx / m, cy = sy / m, cz = sz / m
  let ixx = 0, iyy = 0, izz = 0, ixy = 0, ixz = 0, iyz = 0
  for (const p of parts) {
    const [a, b, c] = p.size
    const x = p.pos[0] - cx, y = p.pos[1] - cy, z = p.pos[2] - cz
    // A box's own inertia, then the parallel axis.
    ixx += (p.mass * (b * b + c * c)) / 12 + p.mass * (y * y + z * z)
    iyy += (p.mass * (a * a + c * c)) / 12 + p.mass * (x * x + z * z)
    izz += (p.mass * (a * a + b * b)) / 12 + p.mass * (x * x + y * y)
    ixy += p.mass * x * y
    ixz += p.mass * x * z
    iyz += p.mass * y * z
  }
  return { mass: m, cg: [cx, cy, cz], pitch: ixx, yaw: iyy, roll: izz, xy: ixy, xz: ixz, yz: iyz }
}

/** The ballast block for a setting (0 none, 1 half, 2 full) as a part, or null. */
export function ballastPart(setting: number): Part | null {
  const mass = BALLAST.mass[setting] ?? 0
  if (mass <= 0) return null
  const height = mass / BALLAST.density / (BALLAST.width * BALLAST.length)
  return {
    name: 'ballast',
    mass,
    pos: [0, GEOMETRY.frameTop + BALLAST.bed + height / 2, BALLAST.z],
    size: [BALLAST.width, height, BALLAST.length],
  }
}

/** Everything the frame carries: the parts table, the guards when fitted (as standard), the ballast when set. */
export function sprungParts(ballast = 0, guards = true): readonly Part[] {
  const b = ballastPart(ballast)
  return [...PARTS, ...(guards ? GUARDS : []), ...(b ? [b] : [])]
}

/** The sprung body, summed. */
export function sprungProps(ballast = 0, guards = true): MassProps {
  return sumParts(sprungParts(ballast, guards))
}

/** The four axles as parts (unsprung), for the whole truck's sums. Their own inertia is not needed there. */
export function axleParts(): Part[] {
  return AXLE_Z.map((z, i) => ({
    name: `axle ${i + 1}`,
    mass: i < 2 ? MASS.unsprung.front : MASS.unsprung.rear,
    pos: [0, MASS.unsprungHeight, z] as const,
    size: [GEOMETRY.track, 0.3, 0.3] as const,
  }))
}

/** The whole truck: sprung parts, ballast and the axles. */
export function wholeProps(ballast = 0, guards = true): MassProps {
  return sumParts([...sprungParts(ballast, guards), ...axleParts()])
}
