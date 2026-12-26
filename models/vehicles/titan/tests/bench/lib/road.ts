/**
 * The bench's roads: a vehicle as a point mass on a straight road, with any number of driven wheels whose tyres push it
 * by a simple slip curve. It stands in for the chassis until phase 6 (and the whole truck until phase 7): the driveline
 * under test gets each wheel's outside torque and stiffness exactly as contracts.ts's `WheelLoads` gives them, and the
 * vehicle moves by the sum of the tyres' forces less grade, rolling resistance and air drag.
 *
 * Cases (`RoadCase`): flat, a slope, split grip (each wheel its own grip), and a rolling road (the vehicle held, rollers
 * of a given inertia under the wheels: no grade, no air, no weight on the slope). Weight transfer is not modelled: each
 * wheel keeps its static load (times the slope's cosine). The tyre: Fx = μ·Fz·sin(1.65·atan(12·κ)), peaking near κ = 0.12 and
 * falling to about 55 % of the peak when spinning or locked,
 * κ = (ωr − v) / max(|v|, 0.5); its stiffness for the implicit step is r·dFx/dω, never below zero.
 * Allocates nothing per step.
 */

const G = 9.81
const B = 12
const C = 1.65

export interface RoadCase {
  name: string
  /** Rise over run, positive uphill in the direction of travel. */
  grade: number
  /** Peak grip of each wheel's ground (asphalt 1.0, ice 0.1); a single figure for every wheel if one number. */
  grip: number | number[]
  /** A rolling road: rollers with this mass equivalent, kg, under the wheels; no grade or air. */
  rollers?: number
}

export const flat = (grip = 1): RoadCase => ({ name: 'flat', grade: 0, grip })
export const slope = (grade: number, grip = 1): RoadCase => ({ name: `slope ${Math.round(grade * 100)} %`, grade, grip })
export const splitGrip = (grips: number[]): RoadCase => ({ name: `split grip ${grips.join('/')}`, grade: 0, grip: grips })
export const rollingRoad = (mass: number): RoadCase => ({ name: 'rolling road', grade: 0, grip: 1, rollers: mass })

export interface RoadVehicle {
  /** Mass, kg (or what the rollers stand for on a rolling road). */
  mass: number
  /** Static load on each driven wheel, N, on the flat. */
  wheelLoads: number[]
  /** Tyre's rolling radius, m; its share of the surface's grip; rolling resistance coefficient; Cd·A, m². */
  radius: number
  gripShare?: number
  rolling: number
  cda: number
}

export class PointMassRoad {
  readonly road: RoadCase
  readonly vehicle: RoadVehicle
  /** Road speed, m/s (forwards positive), and distance, m. */
  speed = 0
  distance = 0
  /** Each driven tyre's force this sub-step, N, and its slip. */
  readonly force: Float64Array
  readonly slip: Float64Array
  private readonly mu: Float64Array
  private readonly load: Float64Array
  private readonly theta: number
  private readonly mass: number

  constructor(road: RoadCase, vehicle: RoadVehicle) {
    this.road = road
    this.vehicle = vehicle
    const n = vehicle.wheelLoads.length
    this.force = new Float64Array(n)
    this.slip = new Float64Array(n)
    this.mu = new Float64Array(n)
    this.load = new Float64Array(n)
    this.theta = road.rollers ? 0 : Math.atan(road.grade)
    this.mass = road.rollers ?? vehicle.mass
    for (let i = 0; i < n; i++) {
      const g = Array.isArray(road.grip) ? road.grip[i % road.grip.length] : road.grip
      this.mu[i] = g * (vehicle.gripShare ?? 1)
      this.load[i] = vehicle.wheelLoads[i] * Math.cos(this.theta)
    }
  }

  /** Tyre i's torque on its wheel at spin omega, and its stiffness, into the given arrays (contracts.ts WheelLoads). */
  tyre(i: number, omega: number, torque: Float64Array | number[], stiff: Float64Array | number[], at = i) {
    const r = this.vehicle.radius
    const v = this.speed
    const denom = Math.max(Math.abs(v), 0.5)
    const kappa = (omega * r - v) / denom
    const a = Math.atan(B * kappa)
    const peak = this.mu[i] * this.load[i]
    const fx = peak * Math.sin(C * a)
    const dfdk = (peak * Math.cos(C * a) * C * B) / (1 + B * B * kappa * kappa)
    this.force[i] = fx
    this.slip[i] = kappa
    torque[at] = -r * fx
    stiff[at] = Math.max(0, (r * r * dfdk) / denom)
  }

  /** Moves the vehicle by h with the tyres' last forces. */
  advance(h: number) {
    let push = 0
    for (let i = 0; i < this.force.length; i++) push += this.force[i]
    const v = this.speed
    const W = this.vehicle.mass * G
    const held = !!this.road.rollers
    const grade = held ? 0 : W * Math.sin(this.theta)
    const air = held ? 0 : 0.5 * 1.2 * this.vehicle.cda * v * Math.abs(v)
    // Rolling resistance holds at rest like friction: it cannot push the vehicle backwards.
    const rollCap = this.vehicle.rolling * W * Math.cos(this.theta)
    const net = push - grade - air
    let a: number
    if (Math.abs(v) < 1e-3 && Math.abs(net) <= rollCap) a = -v / h
    else a = (net - rollCap * Math.sign(v || net)) / this.mass
    this.speed = v + a * h
    this.distance += this.speed * h
  }
}
