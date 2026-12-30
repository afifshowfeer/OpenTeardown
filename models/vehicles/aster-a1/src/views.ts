import { createElement, lazy } from 'react'
import { Icon, type IconName } from '@openteardown/core/controls'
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

const icon = (name: IconName) => createElement(Icon, { name })

/**
 * The car's working views, in toolbar order (2026-12-23): the test drive first, the car's main event; then what makes
 * it go (engine and gears, cooling), what steers, carries and stops it (steering, suspension, brakes), and its body's
 * systems (lights, wipers, climate). The order runs from the bonnet back to the cabin, as a driver meets them.
 */
export const views: WorkingView[] = [
  // The island's code is loaded only when the view opens. `far`: the sea is drawn out to where the air has hidden it
  // (worldSky.ts SEA_REACH); at 2.5 km it ended in a line below the sky, seen from the summit (perf revamp phase 5).
  { id: 'testdrive', label: 'Test drive', leave: 'Leave test drive', icon: icon('road'), featured: true,
    blurb: 'drive it round an island, in full screen', store: useTestDrive, role: testDriveRole,
    looks: { chase: { label: 'Chase', frame: [], from: [0, 0.3, -1] } }, Rig: TestDriveRig, Controls: TestDriveControls,
    Readouts: TestDriveReadouts, World: lazy(() => import('./scene/World.tsx')), ownsCamera: true, ownsModel: true, far: 20_000, immersive: true },
  { id: 'drive', label: 'Engine & gears', short: 'Engine', leave: 'Leave engine view', icon: icon('engine'), group: 'go',
    blurb: 'start the engine, work the clutch and gears, and follow the power to the wheels',
    store: useDrive, role: driveRole, looks: LOOKS, wide: ['all'], Rig: DriveRig, Controls: DriveControls, Readouts: DriveReadouts },
  { id: 'cooling', label: 'Cooling system', short: 'Cooling', leave: 'Leave cooling view', icon: icon('cooling'), group: 'go',
    blurb: 'coolant through pump, thermostat, radiator and heater', store: useCool, role: coolRole,
    looks: COOL_LOOKS, wide: ['all'], Rig: CoolRig, Controls: CoolControls, Readouts: CoolReadouts },
  { id: 'steer', label: 'Steering', leave: 'Leave steering view', icon: icon('wheel'), group: 'chassis',
    blurb: 'the wheel, column, rack and pinion turning the front wheels', store: useSteer, role: steerRole, looks: STEER_LOOKS,
    wide: ['all', 'top'], Rig: SteerRig, Controls: SteerControls, Readouts: SteerReadouts },
  { id: 'suspension', label: 'Suspension', leave: 'Leave suspension view', icon: icon('suspension'), group: 'chassis',
    blurb: 'springs and dampers over bumps', store: useSusp, role: suspRole,
    looks: SUSP_LOOKS, wide: ['all', 'under'], Rig: SuspRig, Controls: SuspControls, Readouts: SuspReadouts },
  { id: 'brake', label: 'Brakes', leave: 'Leave brakes view', icon: icon('brakes'), group: 'chassis',
    blurb: 'pedal to wheels: servo, master cylinder, ABS, calipers and drums', store: useBrake, role: brakeRole, looks: BRAKE_LOOKS,
    wide: ['all', 'above'], Rig: BrakeRig, Controls: BrakeControls, Readouts: BrakeReadouts },
  // The garage and its beams are loaded only when the view opens.
  { id: 'lights', label: 'Lights', leave: 'Leave lights view', icon: icon('lights'), group: 'body',
    blurb: 'every lamp, its wiring and fuses, in a dark garage', store: useLights, role: lightRole, looks: LIGHT_LOOKS,
    wide: ['all', 'wall'], Rig: LightRig, Controls: LightControls, Readouts: LightReadouts, World: lazy(() => import('./scene/LightGarage.tsx')) },
  { id: 'wipers', label: 'Wipers', leave: 'Leave wipers view', icon: icon('wipers'), group: 'body',
    blurb: 'the motor and linkage that sweep the windscreen', store: useWipers, role: wiperRole, looks: WIPER_LOOKS,
    wide: ['all', 'front'], Rig: WiperRig, Controls: WiperControls, Readouts: WiperReadouts },
  { id: 'climate', label: 'Climate (AC and heater)', short: 'Climate', leave: 'Leave climate view', icon: icon('climate'), group: 'body',
    blurb: 'cold air and warm, from the compressor and condenser to the blend door', store: useAc, role: acRole, looks: AC_LOOKS,
    wide: ['all'], Rig: AcRig, Controls: AcControls, Readouts: AcReadouts },
]
