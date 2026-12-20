import { lazy } from 'react'
import type { WorkingView } from '@openteardown/core/views'
import DriveRig from './scene/DriveRig.tsx'
import DriveControls from './ui/DriveControls.tsx'
import DriveReadouts from './ui/DriveReadouts.tsx'
import { useDrive } from './sim/driveStore.ts'
import { driveRole, LOOKS } from './sim/driveView.ts'
import SteerRig from './scene/SteerRig.tsx'
import SteerControls from './ui/SteerControls.tsx'
import SteerReadouts from './ui/SteerReadouts.tsx'
import { useSteer } from './sim/steerStore.ts'
import { steerRole, STEER_LOOKS } from './sim/steerView.ts'
import SuspRig from './scene/SuspRig.tsx'
import SuspControls from './ui/SuspControls.tsx'
import SuspReadouts from './ui/SuspReadouts.tsx'
import { useSusp } from './sim/suspStore.ts'
import { suspRole, SUSP_LOOKS } from './sim/suspView.ts'
import BrakeRig from './scene/BrakeRig.tsx'
import BrakeControls from './ui/BrakeControls.tsx'
import BrakeReadouts from './ui/BrakeReadouts.tsx'
import { useBrake } from './sim/brakeStore.ts'
import { brakeRole, BRAKE_LOOKS } from './sim/brakeView.ts'
import WiperRig from './scene/WiperRig.tsx'
import WiperControls from './ui/WiperControls.tsx'
import WiperReadouts from './ui/WiperReadouts.tsx'
import { useWipers } from './sim/wiperStore.ts'
import { wiperRole, WIPER_LOOKS } from './sim/wiperView.ts'
import AcRig from './scene/AcRig.tsx'
import AcControls from './ui/AcControls.tsx'
import AcReadouts from './ui/AcReadouts.tsx'
import { useAc } from './sim/acStore.ts'
import { acRole, AC_LOOKS } from './sim/acView.ts'
import CoolRig from './scene/CoolRig.tsx'
import CoolControls from './ui/CoolControls.tsx'
import CoolReadouts from './ui/CoolReadouts.tsx'
import { useCool } from './sim/coolStore.ts'
import { coolRole, COOL_LOOKS } from './sim/coolView.ts'
import LightRig from './scene/LightRig.tsx'
import LightControls from './ui/LightControls.tsx'
import LightReadouts from './ui/LightReadouts.tsx'
import { useLights } from './sim/lightStore.ts'
import { lightRole, LIGHT_LOOKS } from './sim/lightView.ts'
import TestDriveRig from './scene/TestDriveRig.tsx'
import TestDriveControls from './ui/TestDriveControls.tsx'
import TestDriveReadouts from './ui/TestDriveReadouts.tsx'
import { useTestDrive } from './sim/testDriveStore.ts'
import { testDriveRole } from './sim/testDriveView.ts'

/** The car's working views, in toolbar order. */
export const views: WorkingView[] = [
  { id: 'drive', label: 'Drive', leave: 'Leave drive view', store: useDrive, role: driveRole, looks: LOOKS, wide: ['all'],
    Rig: DriveRig, Controls: DriveControls, Readouts: DriveReadouts },
  { id: 'steer', label: 'Steer', leave: 'Leave steering view', store: useSteer, role: steerRole, looks: STEER_LOOKS,
    wide: ['all', 'top'], Rig: SteerRig, Controls: SteerControls, Readouts: SteerReadouts },
  { id: 'suspension', label: 'Suspension', leave: 'Leave suspension view', store: useSusp, role: suspRole,
    looks: SUSP_LOOKS, wide: ['all', 'under'], Rig: SuspRig, Controls: SuspControls, Readouts: SuspReadouts },
  { id: 'brake', label: 'Brake', leave: 'Leave brake view', store: useBrake, role: brakeRole, looks: BRAKE_LOOKS,
    wide: ['all', 'above'], Rig: BrakeRig, Controls: BrakeControls, Readouts: BrakeReadouts },
  { id: 'wipers', label: 'Wipers', leave: 'Leave wipers view', store: useWipers, role: wiperRole, looks: WIPER_LOOKS,
    wide: ['all', 'front'], Rig: WiperRig, Controls: WiperControls, Readouts: WiperReadouts },
  // The garage and its beams are loaded only when the view opens.
  { id: 'lights', label: 'Lights', leave: 'Leave lights view', store: useLights, role: lightRole, looks: LIGHT_LOOKS,
    wide: ['all', 'wall'], Rig: LightRig, Controls: LightControls, Readouts: LightReadouts, World: lazy(() => import('./scene/LightGarage.tsx')) },
  { id: 'climate', label: 'AC & Heater', leave: 'Leave AC & heater view', store: useAc, role: acRole, looks: AC_LOOKS,
    wide: ['all'], Rig: AcRig, Controls: AcControls, Readouts: AcReadouts },
  { id: 'cooling', label: 'Engine Cooling', leave: 'Leave engine cooling view', store: useCool, role: coolRole,
    looks: COOL_LOOKS, wide: ['all'], Rig: CoolRig, Controls: CoolControls, Readouts: CoolReadouts },
  // The island's code is loaded only when the view opens.
  { id: 'testdrive', label: 'Test drive', leave: 'Leave test drive', store: useTestDrive, role: testDriveRole,
    looks: { chase: { label: 'Chase', frame: [], from: [0, 0.3, -1] } }, Rig: TestDriveRig, Controls: TestDriveControls,
    Readouts: TestDriveReadouts, World: lazy(() => import('./scene/World.tsx')), ownsCamera: true, far: 2500, immersive: true },
]
