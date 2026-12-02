import type { Object3D } from 'three'
import type { SuspLook } from './suspStore.ts'

/** What the suspension view shows: the four corners, what they carry, and the wheel arches around them. */
const SHOWN = [
  /^Suspension_Assembly$/, /^F[LR]_SteerPivot$/, /^R[LR]_Wheel$/, /^Rear_Drums$/, /^Steer_TieRods$/, /^Steer_Rack$/,
  /^Trans_DriveShafts$/, /^Body_FrontWheelhouses$/, /^Body_ArchLiners$/,
]

/** See-through, so the wheel can be watched moving up into its arch, and the drum's shoes show. */
const CASINGS = new Set(['Body_FrontWheelhouses', 'Body_ArchLiners', 'Steer_RackHousing'])

export const SUSP_LOOKS: Record<SuspLook, { label: string; frame: string[]; from: [number, number, number] }> = {
  all: { label: 'Everything', frame: ['Suspension_Assembly', 'FL_SteerPivot', 'RL_Wheel', 'RR_Wheel'], from: [0.8, 0.55, 0.7] },
  front: { label: 'Front, head on', frame: ['Susp_FrontDampers', 'Susp_ControlArms', 'FL_SteerPivot', 'FR_SteerPivot'], from: [0, 0.18, 1] },
  rear: { label: 'Rear, from behind', frame: ['Susp_RearBeam', 'Susp_RearShocks', 'RL_Wheel', 'RR_Wheel'], from: [0, 0.25, -1] },
  side: { label: 'Left side', frame: ['Susp_KnuckleL', 'Susp_ControlArmL', 'Susp_TrailingArmL', 'FL_SteerPivot', 'RL_Wheel'], from: [1, 0.15, 0] },
  under: { label: 'From below', frame: ['Suspension_Assembly', 'FL_SteerPivot', 'RL_Wheel'], from: [0.25, -0.9, 0.3] },
}

/** Whether a mesh is part of the suspension view, and whether it is a casing. */
export function suspRole(object: Object3D | null): 'part' | 'casing' | null {
  let role: 'part' | 'casing' | null = null
  for (let node = object; node; node = node.parent) {
    if (CASINGS.has(node.name)) return 'casing'
    if (!role && SHOWN.some((pattern) => pattern.test(node!.name))) role = 'part'
  }
  return role
}

