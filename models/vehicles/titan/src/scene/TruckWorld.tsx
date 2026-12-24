import World, { type Follow } from '../../../aster-a1/src/scene/World.tsx'
import { useDrive } from '../sim/driveStore.ts'
import { currentTruck } from '../sim/driveStore.ts'
import { truckLamps } from './truckLamps.ts'

/**
 * The island for the truck's test drive: the car's World (aster-a1 src/scene/World.tsx) through its one seam (TRUCK.md
 * phase 9, section 8), told to follow the truck: its place each frame (the store's `place`, changed in place), its
 * headlamps, and where the island's loading goes (the truck's store).
 */
const follow: Follow = {
  place: useDrive.getState().place,
  lamps: () => truckLamps(currentTruck()),
  setWorld: (w) => useDrive.getState().setWorld(w),
}

export default function TruckWorld() {
  return <World follow={follow} />
}
