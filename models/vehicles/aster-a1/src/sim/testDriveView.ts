import type { Object3D } from 'three'
import { driveRole } from './driveView.ts'
import { steerRole } from './steerView.ts'

/**
 * What the test drive shows: the whole car. The body, its panels and bonnet, glass, lights, interior and exhaust
 * are casings, and so are the engine's, gearbox's and steering rack's own casings (as in their bench views): the
 * system cameras turn see-through on (TEST_DRIVE 5.2) so the parts inside can be watched while driving.
 */
const BODY = /^(Body_Structure|Hood$|Panel_|Mirror_|Headlights|Tail_Lights|Interior_Assembly|Exhaust_System)/

export function testDriveRole(object: Object3D | null): 'part' | 'casing' {
  for (let node = object; node; node = node.parent) if (BODY.test(node.name)) return 'casing'
  return driveRole(object) === 'casing' || steerRole(object) === 'casing' ? 'casing' : 'part'
}
