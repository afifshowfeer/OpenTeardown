import { createElement, lazy } from 'react'
import type { WorkingView } from '@openteardown/core/views'
import { Icon, type IconName } from '@openteardown/core/controls'
import TruckRig from './scene/TruckRig.tsx'
import DriveControls from './ui/DriveControls.tsx'
import DriveReadouts from './ui/DriveReadouts.tsx'
import { useDrive } from './sim/driveStore.ts'
import { driveRole } from './scene/driveRole.ts'

const icon = (name: IconName) => createElement(Icon, { name })

/**
 * The truck's working views (TRUCK.md phase 9): its test drive on the island, in full screen. The island is the car's World
 * through its one seam (scene/TruckWorld.tsx), loaded only when the view opens. The bench views (engine, gearbox, axles)
 * may follow; the test drive's system cameras show them working meanwhile.
 */
export const views: WorkingView[] = [
  { id: 'testdrive', label: 'Test drive', leave: 'Leave test drive', icon: icon('road'), featured: true,
    blurb: 'drive it round the island, in full screen', store: useDrive, role: driveRole,
    looks: { chase: { label: 'Chase', frame: [], from: [0, 0.3, -1] } }, Rig: TruckRig, Controls: DriveControls,
    Readouts: DriveReadouts, World: lazy(() => import('./scene/TruckWorld.tsx')), ownsCamera: true, far: 2500, immersive: true },
]
