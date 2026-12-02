import type { Object3D } from 'three'
import type { SteerLook } from './steerStore.ts'

/** What the steering view shows: steering wheel to road wheels, with the front suspension for context. */
const SHOWN = [
  /^Int_Steering/, /^Steer_/, /^Susp_Knuckle/, /^Susp_Front/, /^Susp_ControlArms/, /^Susp_Bushes/,
  /^FL_/, /^FR_(Wheel|BrakeUnit|SteerPivot)/, /^Trans_DriveShaft/,
]

/** Casings drawn see-through so the rack, pinion and column shaft show. */
const CASINGS = new Set(['Steer_RackHousing', 'Steer_ColumnTube'])

export const STEER_LOOKS: Record<SteerLook, { label: string; frame: string[]; from: [number, number, number] }> = {
  all: { label: 'Everything', frame: ['Steering_Assembly', 'FL_SteerPivot', 'FR_SteerPivot', 'Int_Steering'], from: [0.55, 0.7, 1] },
  top: { label: 'From above', frame: ['Steering_Assembly', 'FL_SteerPivot', 'FR_SteerPivot'], from: [0, 1, -0.08] }, // just behind straight down, so the front is at the top
  rack: { label: 'Rack and pinion', frame: ['Steer_Rack'], from: [-0.25, 0.65, 1] },
  wheel: { label: 'Left wheel', frame: ['FL_SteerPivot', 'Susp_KnuckleL', 'Steer_TieRodL'], from: [1, 0.6, 0.45] },
  driver: { label: 'Driver', frame: ['Int_Steering', 'Steer_Column', 'Steer_IntermediateShaft'], from: [0.35, 0.55, -1] },
}

/** Whether a mesh is part of the steering view, and whether it is a casing. */
export function steerRole(object: Object3D | null): 'part' | 'casing' | null {
  let role: 'part' | 'casing' | null = null
  for (let node = object; node; node = node.parent) {
    if (CASINGS.has(node.name)) return 'casing'
    if (!role && SHOWN.some((pattern) => pattern.test(node!.name))) role = 'part'
  }
  return role
}
