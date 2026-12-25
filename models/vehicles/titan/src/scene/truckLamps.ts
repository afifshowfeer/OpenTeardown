import type { Follow } from '../../../aster-a1/src/scene/World.tsx'
import { LAMP } from '../sim/driveHand.ts'
import type { Truck } from '../sim/truck.ts'

/**
 * The truck's lamps in the shape the car's headlamp beam reads (aster-a1 src/sim/lights.ts `LampOutput`), for the island's
 * night light through World's seam. Only the beams and the rear lamps matter to it. One object, changed in place.
 */
/** The lamp record the world's beam reads, as its `DriveVehicle` takes it (the car's own files are not imported for it). */
type LampOutput = ReturnType<Follow['lamps']>

const out = {
  LitBladeL: 0, LitBladeR: 0, LitTurnL: 0, LitTurnR: 0, LitDipped: 0, LitMain: 0, LitTail: 0, LitBrake: 0, LitBrakeHigh: 0,
  LitReverse: 0, LitFog: 0, LitPlate: 0, LitCabin: 0, amberL: false, amberR: false,
} as LampOutput

export function truckLamps(t: Truck | null): LampOutput {
  const l = t ? t.drive.lamps : 0
  out.LitDipped = l & (LAMP.dipped | LAMP.main) ? 1 : 0
  out.LitMain = l & LAMP.main ? 1 : 0
  out.LitTail = l & (LAMP.dipped | LAMP.main) ? 1 : 0
  out.LitBrake = t && t.drive.brake > 0.05 ? 1 : 0
  out.LitReverse = t && t.gearbox.gear < 0 ? 1 : 0
  return out
}
