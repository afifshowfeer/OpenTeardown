/**
 * How the body leans in a corner, for the Suspension view. Going round a bend, the tyres push the car sideways at the road, and its
 * weight, half a metre up, wants to go straight on: the body leans out until the springs, the anti-roll bar and the twist beam push
 * back as hard. The dampers only slow it on the way there. So stiffer springs or bars lean less, and one bar less leans more.
 *
 * The body is one stiff piece that can lean, dip its nose and rise, on four wheels standing on a flat road. Its forces are the
 * view's own (`cornerPose`, `motionRatio`, `RATES`, `barForces`), read once into tables; its weight and where that sits are the test
 * drive's car's (vehicle.ts), which leans as far in the same bend, within a tenth (tests/suspension.test.ts). Illustrative values:
 * the car is fictional.
 */
import {
  barAngle, barForces, CORNERS, cornerPose, damperForce, motionRatio, newCornerPose, RATES, type CornerId, type StrutCorner, type SuspRigData,
} from './suspension.ts'

/** The test drive's car: mass, kg, how high its centre of mass is, m, and the body's moments of inertia, kg·m². */
export const CAR = { mass: 1150, unsprung: 140, height: 0.55, roll: 380, pitch: 1500 }
/** The bend: its radius, m, and the car's speed in it, m/s. */
export const BEND = { radius: 30, speed: 55 / 3.6 }
/** What it takes to go round it at that speed: the sideways acceleration, m/s². */
export const BEND_FORCE = BEND.speed ** 2 / BEND.radius

/** The sideways acceleration at `t` seconds into the scene, m/s²: into the bend, round it and out again. */
export function bendForce(t: number) {
  const share = t < 1 ? 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, t)) : t < 4 ? 1 : t < 5 ? 0.5 + 0.5 * Math.cos(Math.PI * (t - 4)) : 0
  return BEND_FORCE * share
}

/**
 * How the tyres share the push that holds the car to its bend, N (to its right): each as it is loaded, which is about what tyres do that all
 * roll a little sideways by the same angle. So the front ones push more, and the outer ones.
 */
export function sidePush(load: Record<CornerId, number>, force: number) {
  const all = CORNERS.reduce((sum, id) => sum + load[id], 0)
  const push = {} as Record<CornerId, number>
  for (const id of CORNERS) push[id] = (CAR.mass * force * load[id]) / all
  return push
}

const LOW = -0.09, GAP = 0.005, COUNT = 35
const STEP = 0.002 // s

/** One corner's forces against its wheel's travel, every `GAP` metres from `LOW`. */
interface Table {
  /** What the spring adds to the tyre's load, N; the damper's movement for each metre of the wheel's; and how far the bar's end turns, rad. */
  spring: number[]
  damper: number[]
  bar: number[]
}

/** The tables of each model's corners: worked out once, some milliseconds. */
const read = new WeakMap<SuspRigData, Table[]>()

function table(data: SuspRigData, id: CornerId): Table {
  const c = data.corners[id]
  const rate = id[0] === 'F' ? RATES.spring.front : RATES.spring.rear
  const t: Table = { spring: [], damper: [], bar: [] }
  const pose = newCornerPose(), near = newCornerPose()
  for (let k = 0; k < COUNT; k++) {
    const s = LOW + k * GAP
    cornerPose(c, s, pose)
    t.spring.push(rate * (pose.springRest - pose.spring) * motionRatio(c, s))
    t.damper.push((cornerPose(c, s - 0.002, near).damper - cornerPose(c, s + 0.002, near).damper) / 0.004)
    t.bar.push(c.type === 'strut' ? barAngle(data.antiRollBar, c as StrutCorner, pose) : pose.armAngle)
  }
  // Counted so that it grows as the wheel rises, whichever way round the bar lies.
  if (t.bar[COUNT - 1] < t.bar[0]) t.bar = t.bar.map((angle) => -angle)
  return t
}

function at(values: number[], travel: number) {
  const f = Math.min(COUNT - 1.001, Math.max(0, (travel - LOW) / GAP))
  const i = Math.floor(f)
  return values[i] + (values[i + 1] - values[i]) * (f - i)
}

export class LeaningBody {
  /** The anti-roll bar is hooked up. */
  bar: boolean
  /** Each wheel's travel as the body sees it, metres up. */
  readonly travel: Record<CornerId, number> = { FL: 0, FR: 0, RL: 0, RR: 0 }
  /** How far the body leans to its left, radians (positive in a bend to the right). */
  lean = 0
  /** Its rise, m, and its nose's dip, radians; and how fast the three change. */
  private rise = 0
  private dip = 0
  private speed = { rise: 0, lean: 0, dip: 0 }
  private readonly tables: Table[]
  private readonly force: { front: number; rear: number }
  private readonly x: number[]
  private readonly z: number[]

  constructor(data: SuspRigData, bar = true) {
    this.bar = bar
    this.tables = read.get(data) ?? CORNERS.map((id) => table(data, id))
    read.set(data, this.tables)
    this.force = barForces(data)
    this.x = CORNERS.map((id) => data.corners[id].wheel[0])
    // Fore and aft from the body's centre, where the loads at rest put it.
    const { front, rear } = RATES.load
    const [f, r] = [data.corners.FL.wheel[2], data.corners.RL.wheel[2]]
    const centre = (front * f + rear * r) / (front + rear)
    this.z = CORNERS.map((id) => data.corners[id].wheel[2] - centre)
  }

  /** Runs it for `dt` seconds with the car held to its bend by `force`, m/s² (to the right). */
  update(dt: number, force: number) {
    const steps = Math.max(1, Math.ceil(dt / STEP))
    for (let i = 0; i < steps; i++) this.step(dt / steps, force)
    for (let i = 0; i < 4; i++) this.travel[CORNERS[i]] = this.up(i)
  }

  private up(i: number) {
    return this.lean * this.x[i] + this.dip * this.z[i] - this.rise
  }

  private step(h: number, force: number) {
    const v = this.speed
    const t = this.tables
    const turn = (i: number) => at(t[i].bar, this.up(i))
    const front = this.bar ? this.force.front * (turn(0) - turn(1)) : 0
    const rear = this.force.rear * (turn(2) - turn(3))
    let up = 0, back = 0, nose = 0
    for (let i = 0; i < 4; i++) {
      const s = this.up(i)
      const ratio = at(t[i].damper, s)
      const push = at(t[i].spring, s) + damperForce(ratio * (v.lean * this.x[i] + v.dip * this.z[i] - v.rise)) * ratio +
        (i === 0 ? front : i === 1 ? -front : i === 2 ? rear : -rear)
      up += push
      back += push * this.x[i]
      nose += push * this.z[i]
    }
    // The bend's push at the road, against the weight above it. (Leaning moves the weight out a little, and the tyres' feet about as far.)
    const over = CAR.mass * force * CAR.height
    v.rise += (up / (CAR.mass - CAR.unsprung)) * h
    v.lean += ((over - back) / (CAR.roll + CAR.mass * CAR.height ** 2)) * h
    v.dip -= (nose / CAR.pitch) * h
    this.rise += v.rise * h
    this.lean += v.lean * h
    this.dip += v.dip * h
  }
}

const settled = new WeakMap<SuspRigData, { hooked: number; unhooked: number }>()
/** How far the body leans in the bend once it has settled, with the anti-roll bar or without, radians. */
export function steadyLean(data: SuspRigData, bar: boolean) {
  let lean = settled.get(data)
  if (!lean) {
    const [hooked, unhooked] = [true, false].map((b) => {
      const body = new LeaningBody(data, b)
      body.update(4, BEND_FORCE)
      return body.lean
    })
    lean = { hooked, unhooked }
    settled.set(data, lean)
  }
  return bar ? lean.hooked : lean.unhooked
}
