/**
 * Rack-and-pinion steering geometry. Turning the steering wheel turns the pinion, which slides
 * the rack; each tie rod keeps its length, so its knuckle has to swing about the kingpin axis
 * until the steering arm's end is exactly one tie-rod length from the rack's ball joint.
 * Points are in glTF axes (X to the car's left, Y up, Z forward), in metres.
 */

export type V3 = [number, number, number]

export interface Corner {
  kingpinPoint: V3
  /** Unit vector up the kingpin. A positive turn about it points the wheel to the left. */
  kingpinAxis: V3
  /** Where the tie rod meets the steering arm, with the wheels straight. */
  armEnd: V3
  /** The rack's ball joint, with the wheels straight. */
  rackJoint: V3
  tieRodLength: number
}

export interface SteeringGeometry {
  left: Corner
  right: Corner
  pinionRadius: number
  maxTurns: number
  wheelbase: number
  track: number
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

/** Rotates v about a unit axis by angle (Rodrigues). */
export function rotate(v: V3, axis: V3, angle: number): V3 {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  return add(add(scale(v, c), scale(cross(axis, v), s)), scale(axis, dot(axis, v) * (1 - c)))
}

/** Where a point fixed to the knuckle ends up when the knuckle turns by angle. */
export function aboutKingpin(corner: Corner, point: V3, angle: number): V3 {
  return add(corner.kingpinPoint, rotate(sub(point, corner.kingpinPoint), corner.kingpinAxis, angle))
}

/** The rack's sideways shift, in metres, for a steering wheel angle in radians. */
export function rackShift(geometry: SteeringGeometry, wheelAngle: number) {
  // A left turn (positive) winds the rack towards the car's right, which is −X.
  return -geometry.pinionRadius * wheelAngle
}

/** The rack ball joint's position for a rack shift. */
export function rackJoint(corner: Corner, shift: number): V3 {
  return [corner.rackJoint[0] + shift, corner.rackJoint[1], corner.rackJoint[2]]
}

/**
 * The knuckle angle (radians, positive = pointing left) that keeps the tie rod its true length.
 * Newton's method from the previous answer, so the solution follows the nearer branch.
 */
export function solveCorner(corner: Corner, shift: number, guess = 0): number {
  const joint = rackJoint(corner, shift)
  const error = (angle: number) => {
    const d = sub(aboutKingpin(corner, corner.armEnd, angle), joint)
    return dot(d, d) - corner.tieRodLength ** 2
  }
  let angle = guess
  for (let i = 0; i < 30; i++) {
    const f = error(angle)
    const slope = (error(angle + 1e-5) - error(angle - 1e-5)) / 2e-5
    if (Math.abs(slope) < 1e-12) break
    const step = Math.max(-0.2, Math.min(0.2, f / slope))
    angle -= step
    if (Math.abs(step) < 1e-10) break
  }
  return angle
}

export interface SteeringState {
  /** Steering wheel angle, radians, positive = turning left. */
  wheelAngle: number
  rackShift: number
  left: number
  right: number
}

/** Solves both sides for a steering wheel angle, starting from the previous state. */
export function steer(geometry: SteeringGeometry, wheelAngle: number, previous?: SteeringState): SteeringState {
  const shift = rackShift(geometry, wheelAngle)
  return {
    wheelAngle,
    rackShift: shift,
    left: solveCorner(geometry.left, shift, previous?.left ?? 0),
    right: solveCorner(geometry.right, shift, previous?.right ?? 0),
  }
}

/**
 * Diameter of the circle the outer front wheel draws, in metres, from the outer wheel's angle:
 * with Ackermann geometry the front wheels' axes meet on the line of the rear axle.
 */
export function turningCircle(geometry: SteeringGeometry, state: SteeringState) {
  const outer = Math.min(Math.abs(state.left), Math.abs(state.right))
  if (outer < 1e-3) return Infinity
  return (2 * geometry.wheelbase) / Math.sin(outer)
}

/** Reads the geometry the model carries on its Steering_Assembly node. */
export function geometryFrom(extras: Record<string, unknown>): SteeringGeometry {
  const corner = (side: 'L' | 'R'): Corner => ({
    kingpinPoint: extras[`kingpinPoint${side}`] as V3,
    kingpinAxis: extras[`kingpinAxis${side}`] as V3,
    armEnd: extras[`armEnd${side}`] as V3,
    rackJoint: extras[`rackJoint${side}`] as V3,
    tieRodLength: extras[`tieRodLength${side}`] as number,
  })
  return {
    left: corner('L'),
    right: corner('R'),
    pinionRadius: extras.pinionRadius as number,
    maxTurns: extras.maxTurns as number,
    wheelbase: extras.wheelbase as number,
    track: extras.track as number,
  }
}
