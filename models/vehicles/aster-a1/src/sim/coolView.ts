import { Color, type Object3D } from 'three'
import type { CoolLook } from './coolStore.ts'

/** What the cooling view shows: the engine's water jacket, pump and thermostat, the hoses, the radiator
 * and its fans, the expansion tank and the heater core, with the belt that drives the pump. */
const SHOWN = [
  /^Eng_Block$/, /^Eng_CylinderHead$/, /^Eng_CamCover$/, /^Eng_OilPan$/, /^Eng_WaterPump$/, /^Eng_Thermostat$/,
  /^Eng_ThermostatValve$/, /^Eng_CrankPulley$/, /^Eng_AccessoryBelt$/, /^Bay_AlternatorPulley$/, /^AC_Pulley$/,
  /^Bay_Radiator$/, /^Bay_CoolingFans$/, /^Bay_CoolantHoses$/, /^Bay_HeaterHoses$/, /^Bay_CoolantReservoir$/,
  /^AC_Condenser$/, /^AC_HVACCase$/, /^AC_HeaterCore$/, /^AC_BlendDoor$/, /^Int_Dashboard$/,
]

/** See-through, so the coolant can be followed inside. */
const CASINGS = new Set([
  'Eng_Block', 'Eng_CylinderHead', 'Eng_CamCover', 'Eng_OilPan', 'Eng_WaterPumpBody', 'Eng_Thermostat', 'Bay_Radiator',
  'Bay_CoolantHoses', 'Bay_HeaterHoses', 'Bay_CoolantReservoir', 'AC_Condenser', 'AC_HVACCase', 'AC_HeaterCore',
  'Int_Dashboard',
])

export const COOL_LOOKS: Record<CoolLook, { label: string; frame: string[]; from: [number, number, number] }> = {
  all: { label: 'Everything', frame: ['Bay_Radiator', 'Eng_Block', 'AC_HeaterCore', 'Eng_Thermostat'], from: [1, 0.8, 0.45] },
  engine: { label: 'Pump and thermostat', frame: ['Eng_Block', 'Eng_CylinderHead', 'Eng_WaterPump', 'Eng_Thermostat'], from: [-0.35, 0.55, 1] },
  radiator: { label: 'Radiator and fans', frame: ['Bay_Radiator', 'Bay_CoolingFans'], from: [0.55, 0.45, -1] },
  heater: { label: 'Heater core', frame: ['AC_HeaterCore', 'AC_BlendDoor'], from: [0.6, 0.45, -0.9] },
}

export function coolRole(object: Object3D | null): 'part' | 'casing' | null {
  let role: 'part' | 'casing' | null = null
  for (let node = object; node; node = node.parent) {
    if (CASINGS.has(node.name)) return 'casing'
    if (!role && SHOWN.some((pattern) => pattern.test(node!.name))) role = 'part'
  }
  return role
}

/** Coolant colours: blue cold, through green and yellow as it warms, orange at working temperature, red hot. */
const STOPS: [number, Color][] = [
  [10, new Color('#2f6bff')], [40, new Color('#39c6ff')], [65, new Color('#7ee08a')], [82, new Color('#ffd23d')],
  [95, new Color('#ff8a1f')], [110, new Color('#ff2a1a')],
]

export function coolantColour(celsius: number, out = new Color()) {
  if (celsius <= STOPS[0][0]) return out.copy(STOPS[0][1])
  for (let i = 1; i < STOPS.length; i++) {
    const [t, c] = STOPS[i]
    if (celsius <= t) return out.copy(STOPS[i - 1][1]).lerp(c, (celsius - STOPS[i - 1][0]) / (t - STOPS[i - 1][0]))
  }
  return out.copy(STOPS[STOPS.length - 1][1])
}

/** The colour scale as CSS, for the legend. */
export const COOLANT_LEGEND = STOPS.map(([t, c]) => ({ t, css: c.getStyle() }))
