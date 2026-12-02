import { Quaternion, Vector3 } from 'three'

/**
 * Suspension kinematics: where every part of a corner sits when its wheel has been pushed up (bump) or
 * let down (rebound) relative to the body. glTF axes: X to the car's left, Y up, Z forward; metres.
 * See docs/SUSPENSION_RIG.md.
 */

export type V3 = [number, number, number]
export type CornerId = 'FL' | 'FR' | 'RL' | 'RR'
export const CORNERS: CornerId[] = ['FL', 'FR', 'RL', 'RR']

/** MacPherson strut: knuckle and strut body held at the bottom by the control arm's ball joint, and
 * kept pointing at the top mount by the piston rod sliding in the strut. */
export interface StrutCorner {
  type: 'strut'
  wheel: V3
  armPoint: V3
  armAxis: V3
  ballJoint: V3
  strutTop: V3
  carried: string[]
  arm: string
  spring: { node: string; top: V3; seat: V3 }
  rod: { node: string; top: V3; end: V3 }
  shaft: { node: string; hub: V3 }
  tieRod: { node: string; inner: V3; outer: V3 }
  /** Where the anti-roll bar's drop link meets the control arm. */
  link: V3
}

/** Trailing arm of a twist beam: the arm, wheel and brake swing about the arm's front bush. */
export interface TrailingCorner {
  type: 'trailing'
  wheel: V3
  pivot: V3
  axis: V3
  carried: string[]
  spring: { node: string; top: V3; seat: V3 }
  shock: { body: string; rod: string; eye: V3; top: V3 }
}

/** A bar that twists along its length: the anti-roll bar, and the twist beam's cross member. */
export interface Bar {
  node: string
  point: V3
  axis: V3
  /** Beyond ±straight (along X) the bar turns with that side; in between, the twist is shared out. */
  straight: number
}

export interface SuspRigData {
  travel: { bump: number; rebound: number }
  corners: Record<CornerId, StrutCorner | TrailingCorner>
  antiRollBar: Bar
  twistBeam: Bar
}

/** A rigid move: p' = to + rotation (p - from). */
export interface Rigid {
  from: Vector3
  to: Vector3
  rotation: Quaternion
}

export interface CornerPose {
  travel: number
  /** How the wheel, hub, brake and knuckle (or trailing arm) have moved. */
  carried: Rigid
  /** The control arm's (or trailing arm's) angle about its bushes, radians. */
  armAngle: number
  armRotation: Quaternion
  /** Spring length from its seat to its top, and at rest. */
  spring: number
  springRest: number
  /** Damper length, eye to top mount (rear) or body top to top mount (front); shorter in bump. */
  damper: number
  damperRest: number
  /** Camber in degrees, positive when the top of the wheel leans out. */
  camber: number
  /** How far the tyre's centre has moved outwards, metres. */
  scrub: number
  wheel: Vector3
}

/** Illustrative rates for this fictional car. */
export const RATES = {
  /** Spring rates, N/m, front and rear. */
  spring: { front: 30_000, rear: 24_000 },
  /** Damper coefficients, N·s/m: rebound is stiffer than bump, so the wheel follows the road but the body settles quickly. */
  damper: { bump: 1_400, rebound: 3_800 },
  /** Anti-roll bar and twist beam, N·m per radian of twist. */
  antiRollBar: 900,
  twistBeam: 700,
  /** Static load on each tyre, N: the engine is at the front. */
  load: { front: 3_450, rear: 2_550 },
}

const v = (p: V3) => new Vector3(...p)
const about = (axis: V3, angle: number) => new Quaternion().setFromAxisAngle(v(axis).normalize(), angle)

/** Turns p about the line through `point` along `axis`. */
export function turnAbout(p: Vector3, point: V3, axis: V3, angle: number) {
  const centre = v(point)
  return p.clone().sub(centre).applyQuaternion(about(axis, angle)).add(centre)
}

export function apply(rigid: Rigid, p: Vector3) {
  return p.clone().sub(rigid.from).applyQuaternion(rigid.rotation).add(rigid.to)
}

/** Finds x in [lo, hi] where f(x) = 0, for f that changes sign once there. */
export function solve(f: (x: number) => number, lo: number, hi: number) {
  let flo = f(lo)
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    const fm = f(mid)
    if ((fm < 0) === (flo < 0)) {
      lo = mid
      flo = fm
    } else hi = mid
  }
  return (lo + hi) / 2
}

/** The strut corner when its arm has turned by `angle`. */
function strutAt(c: StrutCorner, angle: number) {
  const armRotation = about(c.armAxis, angle)
  const b0 = v(c.ballJoint)
  const ball = b0.clone().sub(v(c.armPoint)).applyQuaternion(armRotation).add(v(c.armPoint))
  const top = v(c.strutTop)
  const rotation = new Quaternion().setFromUnitVectors(top.clone().sub(b0).normalize(), top.clone().sub(ball).normalize())
  const carried: Rigid = { from: b0, to: ball, rotation }
  return { armRotation, carried, wheel: apply(carried, v(c.wheel)) }
}

function trailingAt(c: TrailingCorner, angle: number) {
  const rotation = about(c.axis, angle)
  const pivot = v(c.pivot)
  const carried: Rigid = { from: pivot, to: pivot, rotation }
  return { armRotation: rotation, carried, wheel: apply(carried, v(c.wheel)) }
}

/** Where everything at one corner sits with the wheel `travel` metres up (negative: down). */
export function cornerPose(c: StrutCorner | TrailingCorner, travel: number): CornerPose {
  const at = (angle: number) => (c.type === 'strut' ? strutAt(c, angle) : trailingAt(c, angle))
  const restY = c.wheel[1]
  const armAngle = solve((angle) => at(angle).wheel.y - restY - travel, -0.8, 0.8)
  const { armRotation, carried, wheel } = at(armAngle)
  const outward = Math.sign(c.wheel[0])
  // The wheel's own vertical axis, turned with the knuckle.
  const up = new Vector3(0, 1, 0).applyQuaternion(carried.rotation)
  const camber = (Math.atan2(outward * up.x, up.y) * 180) / Math.PI
  const seatRest = v(c.spring.seat)
  const springTop = v(c.spring.top)
  const seat = apply(carried, seatRest)
  let damper: number
  let damperRest: number
  if (c.type === 'strut') {
    damperRest = v(c.rod.end).distanceTo(v(c.rod.top))
    damper = apply(carried, v(c.rod.end)).distanceTo(v(c.rod.top))
  } else {
    damperRest = v(c.shock.eye).distanceTo(v(c.shock.top))
    damper = apply(carried, v(c.shock.eye)).distanceTo(v(c.shock.top))
  }
  return {
    travel,
    carried,
    armAngle,
    armRotation,
    spring: seat.distanceTo(springTop),
    springRest: seatRest.distanceTo(springTop),
    damper,
    damperRest,
    camber,
    scrub: outward * (wheel.x - c.wheel[0]),
    wheel,
  }
}

/** The angle the anti-roll bar's end turns through to follow its drop link down to the control arm. */
export function barAngle(bar: Bar, c: StrutCorner, pose: CornerPose) {
  const link = v(c.link)
  const target = link.clone().sub(v(c.armPoint)).applyQuaternion(pose.armRotation).add(v(c.armPoint)).y
  return solve((angle) => turnAbout(link, bar.point, bar.axis, angle).y - target, -0.8, 0.8)
}

/** How far a point on a twisting bar turns: each end with its own side, the straight middle in between. */
export function twistAt(bar: Bar, x: number, left: number, right: number) {
  if (x >= bar.straight) return left
  if (x <= -bar.straight) return right
  return right + ((x + bar.straight) / (2 * bar.straight)) * (left - right)
}

/** Motion ratio: how far the spring compresses for each metre the wheel goes up. */
export function motionRatio(c: StrutCorner | TrailingCorner, travel: number) {
  const h = 0.002
  return (cornerPose(c, travel - h).spring - cornerPose(c, travel + h).spring) / (2 * h)
}

export interface Loads {
  /** Change in the load on each tyre from its spring, newtons. */
  spring: Record<CornerId, number>
  /** Load moved by the anti-roll bar or twist beam: onto the higher wheel, off the lower one. */
  bar: Record<CornerId, number>
  frontTwist: number
  rearTwist: number
}

/**
 * The loads the springs and bars add to each tyre. The bar torque acts through its lever (link to bar
 * axis, or wheel to arm bush) as an up force on one wheel and an equal down force on the other.
 */
export function loads(data: SuspRigData, poses: Record<CornerId, CornerPose>, angles: { arbL: number; arbR: number }): Loads {
  const spring = {} as Record<CornerId, number>
  for (const id of CORNERS) {
    const c = data.corners[id]
    const rate = id[0] === 'F' ? RATES.spring.front : RATES.spring.rear
    spring[id] = rate * (poses[id].springRest - poses[id].spring) * motionRatio(c, poses[id].travel)
  }
  const frontTwist = angles.arbL - angles.arbR
  const rearTwist = poses.RL.armAngle - poses.RR.armAngle
  const fl = data.corners.FL as StrutCorner
  const arbLever = Math.hypot(fl.link[1] - data.antiRollBar.point[1], fl.link[2] - data.antiRollBar.point[2])
  const leverRatio = (fl.link[0] - fl.armPoint[0]) / (fl.wheel[0] - fl.armPoint[0])
  const rl = data.corners.RL as TrailingCorner
  const beamLever = Math.hypot(rl.wheel[1] - rl.pivot[1], rl.wheel[2] - rl.pivot[2])
  // Signs from the geometry: the bar pushes the higher wheel back down.
  const sign = (a: number, b: number) => Math.sign(a - b) || 0
  const front = (Math.abs(RATES.antiRollBar * frontTwist) / arbLever) * leverRatio
  const rear = Math.abs(RATES.twistBeam * rearTwist) / beamLever
  const fs = sign(poses.FL.travel, poses.FR.travel)
  const rs = sign(poses.RL.travel, poses.RR.travel)
  return {
    spring,
    bar: { FL: fs * front, FR: -fs * front, RL: rs * rear, RR: -rs * rear },
    frontTwist,
    rearTwist,
  }
}

/** Damper force, newtons, for a closing speed in m/s (positive in bump). */
export function damperForce(speed: number) {
  return speed >= 0 ? RATES.damper.bump * speed : RATES.damper.rebound * speed
}

/** Road shapes for the scenarios: how far each wheel is pushed up at a time, metres. */
export type Scenario = 'hump' | 'pothole' | 'corner' | 'rough'
export const SCENARIO_LENGTH: Record<Scenario, number> = { hump: 3.2, pothole: 3.2, corner: 6, rough: 8 }

const hump = (t: number, width: number) => (t > 0 && t < width ? 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / width) : 0)

/**
 * Wheel travel for a scenario at time t, seconds. The car crosses a speed hump or a pothole at 10 km/h,
 * front wheels first, the rear `wheelbase` later; or leans in a corner; or drives on a rough road.
 */
export function scenarioTravel(kind: Scenario, t: number, wheelbase: number): Record<CornerId, number> {
  const speed = 10 / 3.6
  const lag = wheelbase / speed
  const width = 0.9 / speed
  switch (kind) {
    case 'hump': {
      const f = 0.05 * hump(t - 0.3, width)
      const r = 0.05 * hump(t - 0.3 - lag, width)
      return { FL: f, FR: f, RL: r, RR: r }
    }
    case 'pothole': {
      const f = -0.06 * hump(t - 0.3, width * 0.7)
      const r = -0.06 * hump(t - 0.3 - lag, width * 0.7)
      return { FL: f, FR: 0, RL: r, RR: 0 }
    }
    case 'corner': {
      // Turning right: the body leans to the left, so the left wheels rise towards it.
      const lean = t < 1 ? 0.5 - 0.5 * Math.cos(Math.PI * t) : t < 4 ? 1 : t < 5 ? 0.5 + 0.5 * Math.cos(Math.PI * (t - 4)) : 0
      return { FL: 0.04 * lean, FR: -0.035 * lean, RL: 0.032 * lean, RR: -0.028 * lean }
    }
    case 'rough': {
      const road = (x: number, side: number) =>
        0.018 * Math.sin(2.1 * x + side) + 0.012 * Math.sin(5.3 * x + 2 * side) + 0.008 * Math.sin(11.7 * x + 3 * side)
      const fade = Math.min(1, t, Math.max(0, 8 - t))
      const x = speed * 1.8 * t
      const xr = x - wheelbase
      return { FL: fade * road(x, 0), FR: fade * road(x, 1.3), RL: fade * road(xr, 0), RR: fade * road(xr, 1.3) }
    }
  }
}
