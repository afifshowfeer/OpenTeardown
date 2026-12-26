/**
 * The V6's valve gear (task 13 phase 3): how far each valve is open for a crank angle, from spec.ts VALVE_GEAR. The camshaft's
 * lobes in the model are ground from the same figures (blender/powertrain.py `lift`), so a follower sits on its lobe. Drawn and
 * read out only: engine.ts makes the torque. No 3D code, nothing allocated.
 */

import { VALVE_GEAR } from '../spec.ts'
import { phaseOf, type Cylinder } from './crank.ts'

const DEG = Math.PI / 180

export interface LiftEvent { opens: number; closes: number; lift: number }

/** The lift of one opening, m, `phase` crank degrees after the top of the firing stroke. */
export function eventLift(e: LiftEvent, phase: number) {
  const turned = (((phase - e.opens) % 720) + 720) % 720
  const u = turned / (e.closes - e.opens)
  if (u >= 1) return 0
  const s = Math.sin(Math.PI * u)
  return e.lift * s * s
}

/** A cylinder's valves' lift from the camshaft, m. */
export function camLift(c: Cylinder, kind: 'exhaust' | 'intake', crank: number) {
  return eventLift(VALVE_GEAR[kind], phaseOf(c, crank) / DEG)
}

/** Does the engine brake work this cylinder's exhaust valves? Stage 1 is the exhaust flap alone; stage 2 adds the right bank's
 *  compression release, stage 3 the left's as well (*provisional*: any three would do). */
export const brakesCylinder = (c: Cylinder, stage: number) => stage >= (c.number <= 3 ? 2 : 3)

/** The valves' own lift, m: the camshaft's, or the compression release's where that opens them further (its piston sits at the
 *  bridge, so the rocker and pushrod do not follow it). */
export function valveLift(c: Cylinder, kind: 'exhaust' | 'intake', crank: number, brakeStage = 0) {
  const cam = camLift(c, kind, crank)
  if (kind === 'intake' || !brakesCylinder(c, brakeStage)) return cam
  return Math.max(cam, eventLift(VALVE_GEAR.brake, phaseOf(c, crank) / DEG))
}

/** The four strokes by crank degrees after the top of the firing stroke. */
export const STROKES = ['power', 'exhaust', 'intake', 'compression'] as const
export const strokeOf = (c: Cylinder, crank: number) => STROKES[Math.floor(phaseOf(c, crank) / Math.PI) & 3]
