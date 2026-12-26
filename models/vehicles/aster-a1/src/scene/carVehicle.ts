/**
 * The car as the island's drawing sees it (packages/drive driveVehicle.ts, TRUCK.md phase 5): where it is drawn (the
 * test drive's `car`, read each frame), its lamps and its store's word for the island's loading. World.tsx draws round
 * this one when no other vehicle is given; the truck's is titan src/scene/TruckWorld.tsx.
 */

import type { DriveVehicle } from '@openteardown/drive/drive/driveVehicle.ts'
import type { LampOutput } from '../sim/lights.ts'
import { lampOutput, useTestDrive } from '../sim/testDriveStore.ts'

export const carVehicle: DriveVehicle<LampOutput> = {
  name: 'aster-a1',
  get place() { return useTestDrive.getState().car },
  lamps: () => lampOutput(),
  setWorld: (w) => useTestDrive.getState().setWorld(w),
}
