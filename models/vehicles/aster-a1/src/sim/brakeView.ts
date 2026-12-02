import { Color, type Object3D } from 'three'
import type { BrakeLook } from './brakeStore.ts'

/** What the brake view shows: pedal to wheels, with the servo and master cylinder from the engine bay. */
const SHOWN = [/^Brake_Assembly$/, /^Bay_BrakeFluid$/, /^FL_WheelAssembly$/, /^FR_Wheel$/, /^RL_Wheel$/, /^RR_Wheel$/]

/** Drawn see-through so the pistons, pads, shoes and fluid inside show. */
const CASINGS = new Set([
  'Bay_BrakeFluid', 'Brake_Lines', 'FL_BrakeCaliper', 'FR_Caliper', 'FL_Tyre',
  'Drum_L', 'Drum_R', 'Drum_BackingL', 'Drum_BackingR',
])

export const BRAKE_LOOKS: Record<BrakeLook, { label: string; frame: string[]; from: [number, number, number] }> = {
  all: { label: 'Everything', frame: ['Brake_Assembly', 'FL_WheelAssembly', 'RL_Wheel'], from: [0.75, 0.7, 0.55] },
  above: { label: 'From above', frame: ['Brake_Assembly', 'FL_WheelAssembly', 'RL_Wheel', 'RR_Wheel'], from: [0, 1, -0.05] },
  pedal: { label: 'Pedal and master cylinder', frame: ['Brake_PedalBox', 'Bay_BrakeFluid', 'ABS_Module'], from: [0.9, 0.55, -0.35] },
  // From inboard and behind, where the caliper sits, so the piston and both pads show.
  front: { label: 'Front brake', frame: ['FL_BrakeCaliper', 'FL_BrakeDisc'], from: [-0.75, 0.45, -0.6] },
  rear: { label: 'Rear drum', frame: ['Drum_L', 'Drum_BackingL'], from: [-0.9, 0.35, 0.3] },
}

/** Whether a mesh is part of the brake view, and whether it is a casing. */
export function brakeRole(object: Object3D | null): 'part' | 'casing' | null {
  let role: 'part' | 'casing' | null = null
  for (let node = object; node; node = node.parent) {
    if (CASINGS.has(node.name)) return 'casing'
    if (!role && SHOWN.some((pattern) => pattern.test(node!.name))) role = 'part'
  }
  return role
}

/** Fluid colour: amber at rest, through orange to red at full pressure. */
export const FLUID_REST = new Color('#c98a1c')
const MID = new Color('#ff7a1a')
const HIGH = new Color('#ff1e1e')

export function pressureColour(bar: number, out = new Color()) {
  const t = Math.min(1, Math.max(0, bar / 100))
  return t < 0.3 ? out.copy(FLUID_REST).lerp(MID, t / 0.3) : out.copy(MID).lerp(HIGH, (t - 0.3) / 0.7)
}
