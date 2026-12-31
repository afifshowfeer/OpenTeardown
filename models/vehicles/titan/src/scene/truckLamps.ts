import type { Follow } from '../../../aster-a1/src/scene/World.tsx'
import { newLevels, truckLevels } from '../sim/lamps.ts'
import { lightThrows } from './truckThrows.ts'
import type { Truck } from '../sim/truck.ts'

/**
 * The truck's lamps in the shape the car's headlamp beam reads (aster-a1 src/sim/lights.ts `LampOutput`), for the island's
 * night light through World's seam. Only the beams and the rear lamps matter to it: the other lamps' light goes by truckThrows.ts, set here too. One object, changed in place.
 */
/** The lamp record the world's beam reads, as its `DriveVehicle` takes it (the car's own files are not imported for it). */
type LampOutput = ReturnType<Follow['lamps']>

const out = {
  LitBladeL: 0, LitBladeR: 0, LitTurnL: 0, LitTurnR: 0, LitDipped: 0, LitMain: 0, LitTail: 0, LitBrake: 0, LitBrakeHigh: 0,
  LitReverse: 0, LitFog: 0, LitPlate: 0, LitCabin: 0, amberL: false, amberR: false,
} as LampOutput

const levels = newLevels()

export function truckLamps(t: Truck | null, dark: boolean): LampOutput {
  if (!t) {
    lightThrows(null)
    return Object.assign(out, { LitDipped: 0, LitMain: 0, LitTail: 0, LitBrake: 0, LitBrakeHigh: 0, LitReverse: 0, LitFog: 0, LitPlate: 0 })
  }
  const l = truckLevels(t, dark, levels)
  lightThrows(l)
  out.LitDipped = l.dipped
  out.LitMain = l.main
  out.LitTail = l.tail
  out.LitBrake = out.LitBrakeHigh = l.brake
  out.LitReverse = l.reverse
  out.LitFog = l.rearFog
  out.LitPlate = l.plate
  return out
}
