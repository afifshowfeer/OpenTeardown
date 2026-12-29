/**
 * The cab's instruments (TRUCK_REVAMP.md 4.5), worked out from the truck with no 3D, so they can be tested: where each dial's
 * needle stands, which tell-tales are lit, and what the small screen says. scene/cabFaces.ts draws them, scene/truckPose.ts turns
 * the needles.
 */

import { AIR, ENGINE } from '../spec.ts'
import { gearName } from './driveHand.ts'
import type { LampLevels } from './lamps.ts'
import type { Truck } from './truck.ts'

export interface Dial {
  /** What the needle's sweep covers, and the numbers printed (every `step`, shown divided by `per`). */
  from: number
  to: number
  step: number
  per: number
  /** Small marks between two numbers. */
  minor: number
  label: string
  /** Coloured arcs: from, to, tone. */
  bands: [number, number, 'green' | 'blue' | 'red'][]
}

export const DIALS = {
  Rpm: { from: 0, to: 3000, step: 500, per: 100, minor: 5, label: 'rpm × 100', bands: [[ENGINE.greenBand[0], ENGINE.greenBand[1], 'green'], [1700, ENGINE.cutRpm, 'blue'], [2300, 3000, 'red']] },
  Speed: { from: 0, to: 120, step: 20, per: 1, minor: 4, label: 'km/h', bands: [] },
  AirFront: { from: 0, to: 12, step: 4, per: 1, minor: 4, label: 'air 1', bands: [[0, AIR.lowWarning, 'red']] },
  AirRear: { from: 0, to: 12, step: 4, per: 1, minor: 4, label: 'air 2', bands: [[0, AIR.lowWarning, 'red']] },
  Fuel: { from: 0, to: 1, step: 0.5, per: 1, minor: 2, label: 'fuel', bands: [[0, 0.1, 'red']] },
  Temp: { from: 40, to: 120, step: 40, per: 1, minor: 4, label: '°C', bands: [[105, 120, 'red']] },
} as const satisfies Record<string, Dial>
export type DialId = keyof typeof DIALS
export const DIAL_IDS = Object.keys(DIALS) as DialId[]

/** The fuel tanks, l, and how full they are at the start; the coolant when warm and cold, °C (it is not simulated: *provisional*). */
const TANK = 400, FILLED = 0.85, WARM = 84, COLD = 60

export function dialValue(id: DialId, t: Truck): number {
  switch (id) {
    case 'Rpm': return t.rpm
    case 'Speed': return Math.abs(t.speedKmh)
    case 'AirFront': return t.air.frontService
    case 'AirRear': return t.air.rearService
    case 'Fuel': return FILLED - t.engine.fuelUsed / TANK
    case 'Temp': return t.engine.running ? WARM : COLD
  }
}
/** A value's share of its dial's sweep, 0 to 1. */
export const dialShare = (id: DialId, value: number) => {
  const d = DIALS[id]
  return Math.max(0, Math.min(1, (value - d.from) / (d.to - d.from)))
}

/** The tell-tales in the order they stand, left to right, with their symbol (ui/symbolPaths.ts) and colour. */
export const TELL_TALES = [
  { id: 'turnL', symbol: 'arrowL', tone: 'green' }, { id: 'side', symbol: 'side', tone: 'green' }, { id: 'dipped', symbol: 'dipped', tone: 'green' },
  { id: 'main', symbol: 'main', tone: 'blue' }, { id: 'driving', symbol: 'driving', tone: 'blue' }, { id: 'fog', symbol: 'fogFront', tone: 'green' },
  { id: 'rearFog', symbol: 'fogRear', tone: 'amber' }, { id: 'work', symbol: 'work', tone: 'amber' }, { id: 'beacon', symbol: 'beacon', tone: 'amber' },
  { id: 'park', symbol: 'park', tone: 'red' }, { id: 'air', symbol: 'airLow', tone: 'red' }, { id: 'oil', symbol: 'oil', tone: 'red' },
  { id: 'charge', symbol: 'charge', tone: 'red' }, { id: 'abs', symbol: 'abs', tone: 'amber' }, { id: 'locks', symbol: 'locks', tone: 'amber' },
  { id: 'front', symbol: 'frontDrive', tone: 'green' }, { id: 'engineBrake', symbol: 'engineBrake', tone: 'blue' }, { id: 'turnR', symbol: 'arrowR', tone: 'green' },
] as const
export type TellTale = (typeof TELL_TALES)[number]['id']

/** The lit tell-tales, a bit each in TELL_TALES' order. With the key off only the lamps', the hazards' and the parking brake's show. */
export function tellTales(t: Truck, l: LampLevels): number {
  const key = t.drive.key > 0, e = t.engine
  const on: Record<TellTale, boolean> = {
    turnL: l.turnL > 0, turnR: l.turnR > 0, side: l.marker > 0, dipped: l.dipped > 0, main: l.main > 0, driving: l.driving > 0 || l.roof > 0,
    fog: l.fog > 0, rearFog: l.rearFog > 0, work: l.work > 0, beacon: (t.drive.lamps & 32) !== 0,
    park: t.brakes.springLamp, air: key && t.air.lowWarning, oil: key && !e.running, charge: key && !e.running, abs: key && t.brakes.absActive,
    locks: key && t.driveline.lockLamps !== 0, front: key && t.driveline.frontIn, engineBrake: key && e.brakeActive,
  }
  let bits = 0
  for (let i = 0; i < TELL_TALES.length; i++) if (on[TELL_TALES[i].id]) bits |= 1 << i
  return bits
}

/** The small screen's words: the gear in, the range and split chosen, and what is worth knowing. Empty with the key off. */
export function screenLines(t: Truck): { gear: string; chosen: string; note: string; warn: boolean } | null {
  const d = t.drive
  if (d.key <= 0) return null
  const note = t.air.lowWarning ? 'LOW AIR' : !t.engine.running ? 'START' : t.brakes.springLamp ? 'PARKED' : d.engineBrake > 0 ? `BRAKE ${Math.round(d.engineBrake) - 1}`
    : d.handThrottle > 0 ? `${d.handThrottle} RPM` : ''
  return { gear: gearName(t.gearbox.gear), chosen: `${d.range ? 'HIGH' : 'LOW'} ${d.split ? 'OD' : 'D'}`, note, warn: t.air.lowWarning }
}
