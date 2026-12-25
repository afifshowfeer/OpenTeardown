/**
 * The power steering's oil (task 13 phase 5, *provisional*): a pump on the engine, a box whose piston helps the pitman arm round,
 * a relief valve. What it gives the drive is how fast the handwheel can turn (`turnRate`): a little less at idle, slow and heavy
 * with the engine stopped. The pressure is worked out from the tyres for the Steering view; nothing feels it.
 *
 * - **Pressure:** the front tyres' torque about their kingpins (side force times its trail, and rubbing while they are turned on
 *   the spot, which fades as the truck rolls) comes back through the linkage to the sector; the piston holds it. Up to the
 *   relief valve's pressure the driver feels only the torsion bar.
 * - **Flow:** the oil that fills the piston's cylinder as it moves. The rest goes round through the open valve.
 *
 * No 3D code; nothing allocated in a step.
 */

import { AXLE_Z, CHASSIS, GEOMETRY, STEERING } from '../spec.ts'
import { SteeringLinkage } from './linkage.ts'
import { wheelAngles } from './steering.ts'
import type { Truck } from './truck.ts'
import { TRUCK_TYRE } from './truckTyre.ts'

const H = STEERING.hydraulics
/** The piston's working area, m². */
export const PISTON_AREA = Math.PI * (H.piston ** 2 - H.bore ** 2)

/** The pitman arm's whole swing, rad, and so the piston's travel for a turn of the handwheel, m. */
const SWING = (() => {
  const link = new SteeringLinkage(), angles = new Float64Array(8)
  const at = (sigma: number) => {
    wheelAngles(sigma, angles)
    link.solve(angles, 0, 0, 0, 0)
    return link.pitman
  }
  return Math.abs(at(1) - at(-1))
})()
export const TRAVEL_PER_TURN = (SWING * H.sector) / STEERING.turnsLockToLock

/** The oil the pump sends to the box, l/min. */
export function pumpFlow(rpm: number) {
  return Math.min(H.flowLimit, (H.pump * H.pumpTurns * Math.max(0, rpm)) / 1000)
}
/** The oil a turn of the handwheel a second needs, l/min. */
export const FLOW_PER_TURN_RATE = PISTON_AREA * TRAVEL_PER_TURN * 60000

/** How fast the handwheel can turn, turns a second: by the pump's flow, or by arm. */
export function turnRate(rpm: number, running: boolean) {
  if (!running) return H.byArm
  return Math.max(H.byArm, Math.min(STEERING.maxTurnsPerSecond, pumpFlow(rpm) / FLOW_PER_TURN_RATE))
}

export interface SteeringOil {
  /** Handwheel: turns from the middle, and turns a second. */
  turns: number
  rate: number
  /** Pump flow and what the piston takes of it, l/min. */
  flow: number
  taken: number
  /** The pressure line and the side of the piston that pushes, bar; which side: 1 turning left, −1 right, 0 neither. */
  pressure: number
  side: number
  /** What the front tyres ask at the sector, N·m; the share of it the oil carries, 0 to 1. */
  load: number
  help: number
  /** What the driver's hands put in at the wheel's rim, N (0.23 m radius). */
  hands: number
}

export const newOil = (): SteeringOil => ({ turns: 0, rate: 0, flow: 0, taken: 0, pressure: 0, side: 0, load: 0, help: 0, hands: 0 })

/** The oil now, from the truck and how fast its handwheel turns (turns a second, positive to the left). */
export function steeringOil(t: Truck, rate: number, out: SteeringOil): SteeringOil {
  const ch = t.chassis, e = t.engine
  let side = 0, rub = 0
  const still = 1 / (1 + (Math.abs(ch.forwardSpeed) / 0.8) ** 2)
  for (let i = 0; i < 4; i++) {
    side += ch.fy[i] * TRUCK_TYRE.trail
    rub += 0.8 * ch.load[i] * H.scrub * still
  }
  const turning = Math.min(1, Math.abs(rate) / 0.05)
  const load = Math.abs(side) + rub * turning
  const available = e.running ? PISTON_AREA * (H.relief - H.idle) * 1e5 * H.sector : 0
  const help = Math.min(available, Math.max(0, load - 0.05 * load))
  out.turns = ch.handwheel
  out.rate = rate
  out.flow = e.running ? pumpFlow(e.rpm) : 0
  out.taken = Math.min(out.flow, Math.abs(rate) * FLOW_PER_TURN_RATE)
  out.pressure = e.running ? H.idle + help / (PISTON_AREA * H.sector * 1e5) : 0
  out.side = help > 60 ? (turning > 0.2 ? Math.sign(rate) : Math.sign(ch.handwheel)) : 0
  out.load = load
  out.help = load > 1 ? help / load : 0
  // Through the worm: a turn of the wheel is this much of the sector's.
  out.hands = ((load - help) * (SWING / (2 * Math.PI * STEERING.turnsLockToLock))) / 0.23
  return out
}

const scratch = new Float64Array(8)
/** The turning circle between kerbs, m, at a share of full lock: twice the path of the outer front tyre's outer edge; Infinity straight. */
export function turningCircle(share: number) {
  const r = Math.abs(wheelAngles(share, scratch))
  const front = AXLE_Z[0] - GEOMETRY.bogieZ
  return Number.isFinite(r) && Math.abs(share) > 0.02 ? 2 * (Math.hypot(r + CHASSIS.kingpinX, front) + 0.35) : Infinity
}
