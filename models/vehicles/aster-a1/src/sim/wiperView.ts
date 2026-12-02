import type { Object3D } from 'three'
import type { WiperLook } from './wiperStore.ts'

/** What the wipers view shows: the wipers, the glass they clean and the hood for reference. */
const SHOWN = [/^Wiper_Assembly$/, /^Panel_Windscreen$/, /^Hood$/]

/** See-through, so the worm and wheel inside the gearbox and the linkage under the hood show. */
const CASINGS = new Set(['Wiper_Gearbox', 'Hood'])

export const WIPER_LOOKS: Record<WiperLook, { label: string; frame: string[]; from: [number, number, number] }> = {
  all: { label: 'Everything', frame: ['Wiper_Assembly', 'Panel_Windscreen'], from: [0.25, 0.75, 1] },
  front: { label: 'Through the glass', frame: ['Panel_Windscreen', 'Wiper_Assembly'], from: [0, 0.3, -1] },
  linkage: { label: 'Linkage', frame: ['Wiper_Linkage', 'Wiper_MotorUnit'], from: [0.2, 0.9, 0.55] },
  motor: { label: 'Motor and gears', frame: ['Wiper_MotorUnit'], from: [0.35, 0.6, 1] },
}

/** Whether a mesh is part of the wipers view, and whether it is a casing. */
export function wiperRole(object: Object3D | null): 'part' | 'casing' | null {
  let role: 'part' | 'casing' | null = null
  for (let node = object; node; node = node.parent) {
    if (CASINGS.has(node.name)) return 'casing'
    if (!role && SHOWN.some((pattern) => pattern.test(node!.name))) role = 'part'
  }
  return role
}
