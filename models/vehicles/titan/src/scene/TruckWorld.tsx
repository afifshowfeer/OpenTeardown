import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import World, { type Follow } from '../../../aster-a1/src/scene/World.tsx'
import { carBody } from '../../../aster-a1/src/scene/headlampBeam.ts'
import { dusk } from '../../../aster-a1/src/scene/worldNight.ts'
import { useTestDrive } from '../../../aster-a1/src/sim/testDriveStore.ts'
import { currentTruck, useDrive } from '../sim/driveStore.ts'
import { truckLamps } from './truckLamps.ts'
import { truckBody, truckNight, truckShown } from './truckNight.ts'
import { truckHeadlamps, truckThrows } from './truckThrows.ts'
import { TruckShadow } from './truckShadow.ts'

/**
 * The island for the truck's test drive: the world drawing (aster-a1 src/scene/World.tsx) round the truck as a
 * `DriveVehicle` (packages/drive driveVehicle.ts, TRUCK.md phase 5): its place each frame (the store's `place`, changed
 * in place), its headlamps with their own height and place, and where the island's loading goes (the truck's store).
 */
const truckVehicle: Follow = {
  name: 'titan',
  place: useDrive.getState().place,
  lamps: () => truckLamps(currentTruck(), truckNight.dark),
  lampsAt: { nose: { y: 1.33, z: 4.55 }, tail: { y: 0.84, z: -4.15 } },
  headlamps: truckHeadlamps,
  throws: truckThrows,
  setWorld: (w) => useDrive.getState().setWorld(w),
}

export default function TruckWorld() {
  // The island's own night switch follows the truck's setting, and goes back to day when the drive closes.
  const night = useDrive((s) => s.night)
  useEffect(() => useTestDrive.setState({ night }), [night])
  useEffect(() => () => {
    useTestDrive.setState({ night: false })
    truckNight.dark = false
    truckNight.amount = 0
    truckNight.boost = 1
  }, [])
  useFrame(() => {
    carBody.copy(truckBody)
    truckNight.dark = dusk.amount > 0.4
    truckNight.amount = dusk.amount
    truckNight.boost = dusk.lamps
  }, -600)
  // The truck's shadow, once the truck is posed (TruckRig's frame, -500). Made anew with the model (its insides come with a camera).
  const shadow = useRef<TruckShadow | null>(null)
  const drop = () => {
    shadow.current?.dispose()
    shadow.current = null
  }
  useEffect(() => drop, [])
  useFrame(() => {
    const { root, pose } = truckShown
    if (shadow.current && shadow.current.root !== root) drop()
    if (root && pose) shadow.current ??= new TruckShadow(root, pose)
    shadow.current?.update(useDrive.getState().xray)
  }, -450)
  return <World vehicle={truckVehicle} />
}
