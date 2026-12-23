import { Color, Mesh, Quaternion, Vector3, type MeshStandardMaterial, type Object3D } from 'three'
import { TELLTALES, type CabinOutput, type Telltale } from '../../sim/lights.ts'

/**
 * What moves and lights inside the car with the lamps' switches (docs/CAR_REVAMP.md 8.1 and 8.2, phase 9): the indicator stalk
 * tips 6° up for right and down for left, the hazard button sinks 2 mm while pressed in, and the telltales in the instruments
 * light. The stalk and button carry their motion in the model (`cabinMotion`, `axis`, and `maxAngle` or `travel`); each
 * telltale is a material named `Telltale` and its symbol. The screens (`Screen`, `ScreenInk`) keep the glow the model gives
 * them, made stronger for a darker exposure as the lamps are, so they light the cabin by night. The test drive's cheap copy of
 * the car leaves them all at rest and dark: no camera outside can tell.
 */

/** Each symbol's colour when lit, as the regulation has them: green arrows and dipped beam, blue main, amber fog, red brake. */
export const TELLTALE_LOOK: Record<Telltale, { colour: Color; strength: number }> = {
  TurnL: { colour: new Color(0.1, 1, 0.18), strength: 2.4 },
  TurnR: { colour: new Color(0.1, 1, 0.18), strength: 2.4 },
  Dipped: { colour: new Color(0.1, 1, 0.18), strength: 2.4 },
  Main: { colour: new Color(0.08, 0.3, 1), strength: 3 },
  Fog: { colour: new Color(1, 0.42, 0), strength: 2.4 },
  Handbrake: { colour: new Color(1, 0.04, 0.02), strength: 2.6 },
}

interface Moving {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
}

interface Symbol {
  telltale: Telltale
  material: MeshStandardMaterial
  emissive: Color
  intensity: number
}

/** The screens' materials: they glow as built, by night too. */
const SCREENS = new Set(['Screen', 'ScreenInk'])

const turn = new Quaternion()
const axis = new Vector3()

export class CabinPoser {
  readonly moving: Moving[] = []
  readonly symbols: Symbol[] = []
  readonly screens: { material: MeshStandardMaterial; intensity: number }[] = []

  constructor(root: Object3D) {
    root.traverse((o) => {
      if (o.userData.cabinMotion) this.moving.push({ object: o, position: o.position.clone(), quaternion: o.quaternion.clone() })
      if (!(o instanceof Mesh)) return
      const material = o.material as MeshStandardMaterial
      const telltale = TELLTALES.find((t) => material.name === `Telltale${t}`)
      if (telltale) this.symbols.push({ telltale, material, emissive: material.emissive.clone(), intensity: material.emissiveIntensity })
      if (SCREENS.has(material.name)) this.screens.push({ material, intensity: material.emissiveIntensity })
    })
  }

  /** `drawing`: the flat drawing style is on. `boost`: how much stronger they shine for a darker exposure. */
  pose(state: CabinOutput, drawing = false, boost = 1) {
    for (const { object, position, quaternion } of this.moving) {
      const data = object.userData
      if (data.cabinMotion === 'indicator') {
        const tip = state.indicator === 'right' ? 1 : state.indicator === 'left' ? -1 : 0
        object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), tip * data.maxAngle), quaternion)
      } else if (data.cabinMotion === 'press') {
        object.position.copy(position).addScaledVector(axis.fromArray(data.axis), state.hazards ? data.travel : 0)
      }
    }
    for (const s of this.symbols) {
      const level = state.telltales[s.telltale]
      const { colour, strength } = TELLTALE_LOOK[s.telltale]
      if (drawing) {
        if (level) s.material.emissive.copy(colour)
        else s.material.emissive.setRGB(1, 1, 1)
        s.material.emissiveIntensity = level ? 0.8 : 0.72
      } else {
        s.material.emissive.copy(colour)
        s.material.emissiveIntensity = strength * level * boost
      }
    }
    for (const s of this.screens) s.material.emissiveIntensity = s.intensity * (drawing ? 1 : boost)
  }

  /** Back at rest and dark, as the model has them. */
  restore() {
    for (const { object, position, quaternion } of this.moving) {
      object.position.copy(position)
      object.quaternion.copy(quaternion)
    }
    for (const s of this.symbols) {
      s.material.emissive.copy(s.emissive)
      s.material.emissiveIntensity = s.intensity
    }
    for (const s of this.screens) s.material.emissiveIntensity = s.intensity
  }
}
