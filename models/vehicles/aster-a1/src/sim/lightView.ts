import type { Look } from '@openteardown/core/views'
import type { LightLook } from './lightStore.ts'

/** The lights view shows the whole car, solid, in its garage. */
export const lightRole = (): 'part' => 'part'

const CAR = ['Body_Structure', 'Headlights', 'Tail_Lights']
/** 'Garage_Wall' is the garage's own (LightGarage.tsx): its middle, seen from just ahead of the car. */
export const LIGHT_LOOKS: Record<LightLook, Look> = {
  all: { label: 'All', frame: CAR, from: [0.8, 0.32, 0.85] },
  front: { label: 'Front', frame: ['Headlights'], from: [0.3, 0.28, 1] },
  rear: { label: 'Rear', frame: ['Tail_Lights', 'Panel_Tailgate'], from: [0.35, 0.22, -1] },
  // From the driver's seat: the stalk, the hazard button and the telltales in the instruments.
  dash: { label: 'Dashboard', frame: ['Int_Cluster'], from: [0.04, 0.27, -1] },
  wall: { label: 'Beam on the wall', frame: ['Garage_Wall'], from: [0, 0.16, -1] },
}
