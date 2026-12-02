import { Color, type Object3D } from 'three'
import type { AcLook } from './acStore.ts'

/** What the climate view shows: the A/C loop, the belt that drives it, the heater core and the hoses that
 * bring it hot coolant from the engine, and the radiator, engine and dashboard for reference. */
const SHOWN = [
  /^AC_Assembly$/, /^Eng_CrankPulley$/, /^Eng_AccessoryBelt$/, /^Eng_WaterPumpPulley$/, /^Bay_AlternatorPulley$/,
  /^Bay_Radiator$/, /^Eng_Block$/, /^Eng_OilPan$/, /^Int_Dashboard$/, /^Bay_HeaterHoses$/, /^Eng_Thermostat$/,
]

/** See-through, so the pistons, the refrigerant, the coolant and the air can be followed inside. */
const CASINGS = new Set([
  'AC_CompressorBody', 'AC_Condenser', 'AC_Evaporator', 'AC_HVACCase', 'AC_Lines', 'Bay_Radiator', 'Eng_Block',
  'Eng_OilPan', 'Int_Dashboard', 'AC_HeaterCore', 'Bay_HeaterHoses', 'Eng_Thermostat',
])

export const AC_LOOKS: Record<AcLook, { label: string; frame: string[]; from: [number, number, number] }> = {
  all: { label: 'Everything', frame: ['AC_Assembly'], from: [0.65, 0.7, 0.75] },
  compressor: { label: 'Compressor and belt', frame: ['AC_Compressor', 'Eng_CrankPulley'], from: [-1, 0.35, 0.55] },
  front: { label: 'Condenser', frame: ['AC_Condenser', 'AC_ReceiverDrier'], from: [0.25, 0.45, 1] },
  cabin: { label: 'Behind the dashboard', frame: ['AC_HVACBox', 'AC_ExpansionValve'], from: [0.55, 0.5, -0.9] },
  heater: { label: 'Heater and blend door', frame: ['AC_HeaterCore', 'AC_BlendDoor', 'AC_Evaporator'], from: [1, 0.35, -0.35] },
}

export function acRole(object: Object3D | null): 'part' | 'casing' | null {
  let role: 'part' | 'casing' | null = null
  for (let node = object; node; node = node.parent) {
    if (CASINGS.has(node.name)) return 'casing'
    if (!role && SHOWN.some((pattern) => pattern.test(node!.name))) role = 'part'
  }
  return role
}

/** Temperature colours: blue when cold, through grey at room temperature, to red when hot. */
const STOPS: [number, Color][] = [
  [-5, new Color('#2f6bff')], [8, new Color('#39c6ff')], [24, new Color('#c9d3e0')], [45, new Color('#ffab3d')], [80, new Color('#ff2a1a')],
]

export function temperatureColour(celsius: number, out = new Color()) {
  if (celsius <= STOPS[0][0]) return out.copy(STOPS[0][1])
  for (let i = 1; i < STOPS.length; i++) {
    const [t, c] = STOPS[i]
    if (celsius <= t) return out.copy(STOPS[i - 1][1]).lerp(c, (celsius - STOPS[i - 1][0]) / (t - STOPS[i - 1][0]))
  }
  return out.copy(STOPS[STOPS.length - 1][1])
}
