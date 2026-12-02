import type { Object3D } from 'three'
import type { Pedals } from './drivetrain.ts'
import { useDrive, type Look } from './driveStore.ts'

/** How far held keys have pushed each pedal; the drive rig ramps these every frame. */
export const keyPedals: Pedals = { throttle: 0, clutch: 0, brake: 0 }

/** Where the pedals are right now: the further of the pointer and the keys. */
export function currentPedals(): Pedals {
  const pointer = useDrive.getState().pointer
  return {
    throttle: Math.max(pointer.throttle, keyPedals.throttle),
    clutch: Math.max(pointer.clutch, keyPedals.clutch),
    brake: Math.max(pointer.brake, keyPedals.brake),
  }
}

/** What the drive view shows: the powertrain from engine to front wheels. */
const SHOWN = [/^Fuel_Assembly$/, /^Eng_(?!Mounts)/, /^Clutch_/, /^Trans_(?!ShiftCables)/, /^Bay_Alternator/, /^FL_/, /^FR_(Wheel|BrakeUnit)/]

/** Casings drawn see-through, so the moving parts inside can be watched. */
const CASINGS = new Set([
  'Eng_Block', 'Eng_CylinderHead', 'Eng_CamCover', 'Eng_HeadGasket', 'Eng_OilPan', 'Eng_MainCaps',
  'Eng_TimingCover', 'Eng_Intake', 'Eng_Exhaust', 'Eng_WaterPumpBody', 'Eng_Thermostat', 'Eng_Starter',
  'Fuel_TankShell', 'Trans_BellHousing', 'Trans_GearCase', 'Trans_ShiftTower', 'Bay_AlternatorBody', 'FL_BrakeCaliper',
])

/** What each camera choice in the drive view frames, and the direction it looks from (glTF axes). */
export const LOOKS: Record<Look, { label: string; frame: string[]; from: [number, number, number] }> = {
  all: { label: 'Everything', frame: ['Engine_Assembly', 'Clutch_Assembly', 'Trans_Assembly', 'FL_WheelAssembly', 'FR_Wheel'], from: [0.32, 0.42, 1] },
  engine: { label: 'Engine', frame: ['Engine_Assembly'], from: [-0.35, 0.5, 1] },
  clutch: { label: 'Clutch', frame: ['Clutch_Assembly'], from: [0.9, 0.45, 0.75] },
  // From above and ahead, so both gear shafts, the sleeves and the forks show.
  gearbox: { label: 'Gearbox', frame: ['Trans_InputShaft', 'Trans_OutputShaft', 'Trans_Synchros', 'Trans_SelectorForks'], from: [0.15, 1, 0.55] },
  wheel: { label: 'Wheel', frame: ['FL_WheelAssembly', 'Trans_DriveShaftL'], from: [1, 0.35, 0.8] },
  // From the left and above, the whole run from the tank under the rear seat to the fuel rail.
  fuel: { label: 'Fuel', frame: ['Fuel_Assembly', 'Eng_FuelRail'], from: [1, 0.7, 0.15] },
}

/** Whether a mesh is part of the drive view, and whether it is a casing. */
export function driveRole(object: Object3D | null): 'part' | 'casing' | null {
  let role: 'part' | 'casing' | null = null
  for (let node = object; node; node = node.parent) {
    if (CASINGS.has(node.name)) return 'casing'
    if (!role && SHOWN.some((pattern) => pattern.test(node!.name))) role = 'part'
  }
  return role
}
