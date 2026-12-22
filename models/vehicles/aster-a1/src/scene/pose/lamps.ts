import { Color, Mesh, type MeshStandardMaterial, type Object3D } from 'three'
import { CIRCUITS, type Circuit, type LampOutput, type Side } from '../../sim/lights.ts'

/**
 * The lamps' faces (docs/CAR_REVAMP.md 8.4): each circuit is one material in the model, and its name is how its lamps
 * are found. The explorer gives every mesh a copy of its material, so a circuit is a list of them. The test drive's
 * cheap copy of the car follows these materials (carProxy.ts).
 */

/** Each circuit's light and how strongly its faces shine. The app's tone mapping washes a strong red or amber out to pink and cream. */
export const LAMP_LOOK: Record<Circuit, { colour: Color; strength: number }> = {
  LitBladeL: { colour: new Color(0.9, 0.95, 1), strength: 9 },
  LitBladeR: { colour: new Color(0.9, 0.95, 1), strength: 9 },
  LitTurnL: { colour: new Color(1, 0.2, 0), strength: 1.5 },
  LitTurnR: { colour: new Color(1, 0.2, 0), strength: 1.5 },
  LitDipped: { colour: new Color(0.95, 0.97, 1), strength: 9 },
  LitMain: { colour: new Color(0.95, 0.97, 1), strength: 9 },
  LitTail: { colour: new Color(1, 0, 0.004), strength: 1 },
  LitBrake: { colour: new Color(1, 0, 0.004), strength: 4 },
  LitBrakeHigh: { colour: new Color(1, 0, 0.004), strength: 4 },
  LitReverse: { colour: new Color(0.96, 0.98, 1), strength: 9 },
  LitFog: { colour: new Color(1, 0, 0.004), strength: 3 },
  LitPlate: { colour: new Color(1, 0.86, 0.66), strength: 4 },
  LitCabin: { colour: new Color(1, 0.86, 0.66), strength: 4 },
}
export const AMBER = LAMP_LOOK.LitTurnL

/** What a lamp shows now: its colour and strength, the blades' amber included. */
export const lampLook = (c: Circuit, out: LampOutput) =>
  (c === 'LitBladeL' && out.amberL) || (c === 'LitBladeR' && out.amberR) ? AMBER : LAMP_LOOK[c]

/**
 * Faces coloured for the model's own glow (the home view's parked car): what they are when dark, or an unlit lamp would
 * look lit in the sun.
 */
const UNLIT: Partial<Record<Circuit, Color>> = {
  LitBladeL: new Color(0.1, 0.11, 0.12),
  LitBladeR: new Color(0.1, 0.11, 0.12),
  LitTail: new Color(0.07, 0.001, 0.003),
}

interface Lamp {
  circuit: Circuit
  /** The node its mesh is, by which a single failed lamp is known. */
  node: string
  mesh: Mesh
  material: MeshStandardMaterial
  /** Its glow in the model, put back when the view closes. */
  emissive: Color
  intensity: number
  colour: Color
}

const named = (name: string): Circuit | undefined => CIRCUITS.find((c) => c === name)

/** The part of the car a mesh belongs to: a node with several materials comes as a group with a mesh for each. */
const PARTS = /^(Headlight|TailLight|Mirror)_[LR]$|^Panel_\w+_Skin$/
const partOf = (o: Object3D | null): string => (!o ? '' : PARTS.test(o.name) ? o.name : partOf(o.parent))

/** The rear indicator lamp on the failed side; the one in the mirror and the blade on that side still work. */
export const isDead = (l: { circuit: Circuit; node: string }, failed: Side | null) =>
  failed !== null && l.circuit === (failed === 'left' ? 'LitTurnL' : 'LitTurnR') && l.node.startsWith('TailLight')

export class LampPoser {
  readonly lamps: Lamp[] = []

  constructor(root: Object3D) {
    root.traverse((o) => {
      if (!(o instanceof Mesh)) return
      const material = o.material as MeshStandardMaterial
      const circuit = named(material.name)
      if (circuit) {
        this.lamps.push({ circuit, node: partOf(o), mesh: o, material, emissive: material.emissive.clone(), intensity: material.emissiveIntensity,
          colour: material.color.clone() })
      }
    })
  }

  /** Each lamp's material with its circuit, for the test drive's copy of the car: a circuit shares one colour there. */
  get glowing(): [MeshStandardMaterial, string][] {
    return this.lamps.map((l) => [l.material, l.circuit])
  }

  /**
   * Lights each circuit. `drawing`: the flat drawing style is on. `failed`: the side whose rear indicator lamp is dead. `boost`: how
   * much stronger they shine for a darker exposure, to look as bright as by day.
   */
  pose(out: LampOutput, drawing = false, failed: Side | null = null, boost = 1) {
    for (const l of this.lamps) {
      const level = isDead(l, failed) ? 0 : out[l.circuit]
      const { colour, strength } = lampLook(l.circuit, out)
      if (drawing) {
        // Paper where a lamp is dark, as the drawing style has it, and flat colour where it is lit.
        if (level) l.material.emissive.copy(colour)
        else l.material.emissive.setRGB(1, 1, 1)
        l.material.emissiveIntensity = level ? 0.5 + 0.5 * level : 0.72
      } else {
        l.material.emissive.copy(colour)
        l.material.emissiveIntensity = strength * level * boost
        // A coloured lamp's own plastic is pale: lit, it must not mirror the day's white light as well.
        l.material.color.copy(UNLIT[l.circuit] ?? l.colour).multiplyScalar(level && colour.b < 0.5 ? 0.15 : 1)
      }
    }
  }

  /** Back to the model's own glow. */
  restore() {
    for (const l of this.lamps) {
      l.material.emissive.copy(l.emissive)
      l.material.emissiveIntensity = l.intensity
      l.material.color.copy(l.colour)
    }
  }
}
