import { createElement, lazy } from 'react'
import type { WorkingView } from '@openteardown/core/views'
import { Icon, type IconName } from '@openteardown/core/controls'
import TruckRig from './scene/TruckRig.tsx'
import DriveControls from './ui/DriveControls.tsx'
import DriveReadouts from './ui/DriveReadouts.tsx'
import { useDrive } from './sim/driveStore.ts'
import { driveRole } from './scene/driveRole.ts'
import { AirRig } from './scene/AirRig.tsx'
import { DrivelineRig, EngineRig, GearboxRig, SuspensionRig } from './scene/BenchRig.tsx'
import { SteeringRig } from './scene/SteeringRig.tsx'
import { airRole, AIR_LOOKS, drivelineRole, DRIVELINE_LOOKS, engineRole, ENGINE_LOOKS, gearboxRole, GEARBOX_LOOKS, lightsRole, LIGHTS_LOOKS, steeringRole, STEERING_LOOKS, suspensionRole, SUSPENSION_LOOKS } from './scene/benchRoles.ts'
import { AirControls, DrivelineControls, GearboxControls, SuspensionControls } from './ui/BenchControls.tsx'
import { AirReadouts, DrivelineReadouts, GearboxReadouts, SuspensionReadouts } from './ui/BenchReadouts.tsx'
import { EngineControls, EngineReadouts } from './ui/EngineControls.tsx'
import { SteeringControls, SteeringReadouts } from './ui/SteeringControls.tsx'
import { airView, drivelineView, engineView, gearboxView, lightsView, steeringView, suspensionView } from './sim/viewStores.ts'
import { LightsRig } from './scene/LightsRig.tsx'
import { LightsControls, LightsReadouts } from './ui/LightsControls.tsx'
import './views.css'

const icon = (name: IconName) => createElement(Icon, { name })

/**
 * The truck's working views, in toolbar order: its test drive on the island, in full screen (TRUCK.md phase 9; the island is
 * the car's World through its one seam, scene/TruckWorld.tsx, loaded only when the view opens; `far` is that world's, whose sea
 * reaches as far: aster-a1 worldSky.ts SEA_REACH); then the bench views of
 * phase 11 and task 13, each the whole truck simulated as on the island with only its part drawn: the engine with everything
 * it turns, the gearbox on its stand, the driveline on rollers, the steering, the suspension over a ramp, the air and brakes.
 */
export const views: WorkingView[] = [
  { id: 'testdrive', label: 'Test drive', leave: 'Leave test drive', icon: icon('road'), featured: true,
    blurb: 'drive it round the island, in full screen', store: useDrive, role: driveRole,
    looks: { chase: { label: 'Chase', frame: [], from: [0, 0.3, -1] } }, Rig: TruckRig, Controls: DriveControls,
    Readouts: DriveReadouts, World: lazy(() => import('./scene/TruckWorld.tsx')), ownsCamera: true, far: 20_000, immersive: true },
  { id: 'engine', label: 'Engine', leave: 'Leave engine view', icon: icon('engine'), group: 'go',
    blurb: 'from the pistons to the hubs on rollers: the parts that carry the torque light up', store: engineView.useStore,
    role: engineRole, looks: ENGINE_LOOKS, wide: ['all'], Rig: EngineRig, Controls: EngineControls, Readouts: EngineReadouts },
  { id: 'gearbox', label: 'Gearbox', leave: 'Leave gearbox view', icon: icon('parts'), group: 'go',
    blurb: 'the 18-speed cut open on its stand: clutch, lever, range and splitter, with the match meter', store: gearboxView.useStore,
    role: gearboxRole, looks: GEARBOX_LOOKS, wide: ['all'], Rig: GearboxRig, Controls: GearboxControls, Readouts: GearboxReadouts },
  { id: 'driveline', label: 'Driveline', leave: 'Leave driveline view', icon: icon('centre'), group: 'go',
    blurb: 'on rollers with a grip for each wheel: where the torque goes, lock by lock', store: drivelineView.useStore,
    role: drivelineRole, looks: DRIVELINE_LOOKS, wide: ['all'], Rig: DrivelineRig, Controls: DrivelineControls, Readouts: DrivelineReadouts },
  { id: 'steering', label: 'Steering', leave: 'Leave steering view', icon: icon('wheel'), group: 'chassis',
    blurb: 'the handwheel, power steering box, links and four steered wheels, with the oil pressure', store: steeringView.useStore,
    role: steeringRole, looks: STEERING_LOOKS, wide: ['all'], Rig: SteeringRig, Controls: SteeringControls, Readouts: SteeringReadouts },
  { id: 'suspension', label: 'Suspension', leave: 'Leave suspension view', icon: icon('suspension'), group: 'chassis',
    blurb: 'over a ramp and a twist ramp: axles, beams and springs', store: suspensionView.useStore,
    role: suspensionRole, looks: SUSPENSION_LOOKS, wide: ['all'], Rig: SuspensionRig, Controls: SuspensionControls, Readouts: SuspensionReadouts },
  { id: 'air', label: 'Air and brakes', short: 'Air', leave: 'Leave air and brakes view', icon: icon('brakes'), group: 'chassis',
    blurb: 'from the compressor to the shoes: every pipe lit by its own pressure, with leaks to try', store: airView.useStore,
    role: airRole, looks: AIR_LOOKS, wide: ['all'], Rig: AirRig, Controls: AirControls, Readouts: AirReadouts },
  { id: 'lights', label: 'Lights', leave: 'Leave lights view', icon: icon('lights'), group: 'body',
    blurb: 'every lamp on its own switch, in a dark yard with a wall to throw the beams on', store: lightsView.useStore,
    role: lightsRole, looks: LIGHTS_LOOKS, wide: ['all', 'wall'], Rig: LightsRig, Controls: LightsControls, Readouts: LightsReadouts,
    World: lazy(() => import('./scene/LightsYard.tsx')) },
]
