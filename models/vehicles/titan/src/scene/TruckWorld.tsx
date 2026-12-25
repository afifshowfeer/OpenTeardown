import World, { type Follow } from '../../../aster-a1/src/scene/World.tsx'
import { currentTruck, useDrive } from '../sim/driveStore.ts'
import { truckLamps } from './truckLamps.ts'

/**
 * The island for the truck's test drive: the world drawing (aster-a1 src/scene/World.tsx) round the truck as a
 * `DriveVehicle` (packages/drive driveVehicle.ts, TRUCK.md phase 5): its place each frame (the store's `place`, changed
 * in place), its headlamps, and where the island's loading goes (the truck's store).
 */
const truckVehicle: Follow = {
  name: 'titan',
  place: useDrive.getState().place,
  lamps: () => truckLamps(currentTruck()),
  setWorld: (w) => useDrive.getState().setWorld(w),
}

export default function TruckWorld() {
  return <World vehicle={truckVehicle} />
}
