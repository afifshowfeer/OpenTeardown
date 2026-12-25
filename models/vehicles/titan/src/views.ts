import { createElement, lazy } from 'react'
import type { WorkingView } from '@openteardown/core/views'
import { Icon, type IconName } from '@openteardown/core/controls'
import TruckRig from './scene/TruckRig.tsx'
import DriveControls from './ui/DriveControls.tsx'
import DriveReadouts from './ui/DriveReadouts.tsx'
import { useDrive } from './sim/driveStore.ts'
import { driveRole } from './scene/driveRole.ts'
import { AirRig, DrivelineRig, GearboxRig, SuspensionRig } from './scene/BenchRig.tsx'
import { airRole, AIR_LOOKS, drivelineRole, DRIVELINE_LOOKS, gearboxRole, GEARBOX_LOOKS, suspensionRole, SUSPENSION_LOOKS } from './scene/benchRoles.ts'
import { AirControls, DrivelineControls, GearboxControls, SuspensionControls } from './ui/BenchControls.tsx'
import { AirReadouts, DrivelineReadouts, GearboxReadouts, SuspensionReadouts } from './ui/BenchReadouts.tsx'
import { airView, drivelineView, gearboxView, suspensionView } from './sim/viewStores.ts'
import './views.css'

const icon = (name: IconName) => createElement(Icon, { name })

/**
 * The truck's working views, in toolbar order: its test drive on the island, in full screen (TRUCK.md phase 9; the island is
 * the car's World through its one seam, scene/TruckWorld.tsx, loaded only when the view opens); then the bench views of
 * phase 11, each the whole truck simulated as on the island with only its part drawn: the gearbox on its stand, the
 * driveline on rollers, the air and brakes, the suspension over a ramp.
 */
export const views: WorkingView[] = [
  { id: 'testdrive', label: 'Test drive', leave: 'Leave test drive', icon: icon('road'), featured: true,
    blurb: 'drive it round the island, in full screen', store: useDrive, role: driveRole,
    looks: { chase: { label: 'Chase', frame: [], from: [0, 0.3, -1] } }, Rig: TruckRig, Controls: DriveControls,
    Readouts: DriveReadouts, World: lazy(() => import('./scene/TruckWorld.tsx')), ownsCamera: true, far: 2500, immersive: true },
  { id: 'gearbox', label: 'Gearbox', leave: 'Leave gearbox view', icon: icon('engine'), group: 'go',
    blurb: 'the 18-speed cut open on its stand: clutch, lever, range and splitter, with the match meter', store: gearboxView.useStore,
    role: gearboxRole, looks: GEARBOX_LOOKS, wide: ['all'], Rig: GearboxRig, Controls: GearboxControls, Readouts: GearboxReadouts },
  { id: 'driveline', label: 'Driveline', leave: 'Leave driveline view', icon: icon('centre'), group: 'go',
    blurb: 'on rollers with a grip for each wheel: where the torque goes, lock by lock', store: drivelineView.useStore,
    role: drivelineRole, looks: DRIVELINE_LOOKS, wide: ['all'], Rig: DrivelineRig, Controls: DrivelineControls, Readouts: DrivelineReadouts },
  { id: 'air', label: 'Air and brakes', short: 'Air', leave: 'Leave air and brakes view', icon: icon('brakes'), group: 'chassis',
    blurb: 'compressor, tanks, chambers and spring brakes, pressures live', store: airView.useStore,
    role: airRole, looks: AIR_LOOKS, wide: ['all'], Rig: AirRig, Controls: AirControls, Readouts: AirReadouts },
  { id: 'suspension', label: 'Suspension', leave: 'Leave suspension view', icon: icon('suspension'), group: 'chassis',
    blurb: 'over a ramp and a twist ramp: axles, beams and springs', store: suspensionView.useStore,
    role: suspensionRole, looks: SUSPENSION_LOOKS, wide: ['all'], Rig: SuspensionRig, Controls: SuspensionControls, Readouts: SuspensionReadouts },
]
