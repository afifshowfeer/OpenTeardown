import { Color, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import type { Gear } from '../../sim/drivetrain.ts'

/**
 * The driveline's moving parts, from the engine to the road wheels (pulled out of DriveRig so the Drive view and
 * the test drive share it): parts with `motion` follow the crank, the gearbox input shaft or the 'wheel' shaft;
 * pistons, rods, valves and valve springs follow the crank angle; sleeves, forks and the reverse idler slide to
 * the selected gear, and the gear carrying the drive is lit. Each call sets the parts from their rest pose.
 */

interface Part {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
  /** How far a synchroniser sleeve, fork or reverse idler has slid from neutral. */
  slide: number
  /** Meshes lit up when this part carries the drive in the selected gear. */
  glow: MeshStandardMaterial[]
  /** For a 'wheel' shaft part: the road wheel it turns with (0 FL, 1 FR, 2 RL, 3 RR), or −1 for the carrier side. */
  corner: number
  /** The shaft it turns with ('crank' for pistons, rods and valves), and every material under it (torque path). */
  shaft: 'crank' | 'input' | 'wheel' | null
  paint: MeshStandardMaterial[]
}

/**
 * The torque path (TEST_DRIVE 6.2): how much of its full torque each shaft carries, 0 to 1 (`wheels` per corner, the
 * carrier side takes the larger front one), and which road wheels spin (κ over 0.25).
 */
export interface TorquePath {
  crank: number
  input: number
  wheels: ArrayLike<number>
  spinning: ArrayLike<boolean>
}
const TORQUE = new Color('#ffd23a')
const SPIN = new Color('#3d8bff')

/** Shaft angles, radians. `wheels`, when given, turns each road wheel (and its drive shaft) at its own angle. */
export interface DrivelineAngles {
  crank: number
  input: number
  wheel: number
  wheels?: ArrayLike<number> | null
}

const X = new Vector3(1, 0, 0)
const turn = new Quaternion()
const axis = new Vector3()
const HOT = new Color('#ff3a0a')
const SLIP = new Color('#ff9a1f')
const ENGAGED = new Color('#2fd36a')
/** Sleeves and forks slide at this speed, m/s: a shift takes about half a second to watch. */
const SLIDE_SPEED = 0.012
const DEG = Math.PI / 180

/** Wrist pin height above the crank axis, for a pin angle in degrees (see docs/ENGINE_RIG.md). */
function wristHeight(a: number, crank: number, rod: number) {
  const s = Math.sin(a * DEG) * crank
  return crank * Math.cos(a * DEG) + Math.sqrt(rod * rod - s * s)
}

function valveLift(theta: number, data: Record<string, number>) {
  const d = ((((theta - data.peakDeg) / 2 + 180) % 360) + 360) % 360 - 180
  return Math.abs(d) < data.halfDurationDeg ? (data.lift * (1 + Math.cos((Math.PI * d) / data.halfDurationDeg))) / 2 : 0
}

export function meshesUnder(root: Object3D, names: string[]) {
  const found: { mesh: Mesh; material: MeshStandardMaterial }[] = []
  for (const name of names) {
    root.getObjectByName(name)?.traverse((o) => {
      if (o instanceof Mesh) found.push({ mesh: o, material: o.material as MeshStandardMaterial })
    })
  }
  return found
}

/** Which road wheel a 'wheel' shaft part turns with, by its name; −1 for the differential side. */
export function wheelCorner(name: string) {
  if (/^FL_/.test(name) || name === 'Trans_DriveShaftL') return 0
  if (/^FR_/.test(name) || name === 'Trans_DriveShaftR') return 1
  if (/^RL_/.test(name) || /^Drum_.*L$/.test(name)) return 2
  if (/^RR_/.test(name) || /^Drum_.*R$/.test(name)) return 3
  return -1
}

export class DrivelinePoser {
  readonly parts: Part[] = []
  readonly brakes: { mesh: Mesh; material: MeshStandardMaterial }[]
  readonly clutch: { mesh: Mesh; material: MeshStandardMaterial }[]
  /** Whether last frame's sleeves had finished locking the selected gear. */
  private locked = false

  constructor(root: Object3D) {
    root.traverse((object) => {
      const data = object.userData
      if (!data.motion && !data.slideGears) return
      const glow: MeshStandardMaterial[] = []
      if (data.gear !== undefined || data.slideGears) {
        object.traverse((o) => o instanceof Mesh && glow.push(o.material as MeshStandardMaterial))
      }
      this.parts.push({
        object,
        position: object.position.clone(),
        quaternion: object.quaternion.clone(),
        scale: object.scale.clone(),
        slide: 0,
        glow,
        corner: data.shaft === 'wheel' ? wheelCorner(object.name) : -1,
        shaft: data.shaft ?? (data.motion ? 'crank' : null),
        paint: [],
      })
    })
    for (const part of this.parts) {
      part.object.traverse((o) => o instanceof Mesh && part.paint.push(o.material as MeshStandardMaterial))
    }
    this.brakes = meshesUnder(root, ['FL_BrakeDisc', 'FR_Disc'])
    this.clutch = meshesUnder(root, ['Clutch_Disc'])
  }

  /** Puts every part back at rest, unlit. */
  restore() {
    for (const part of this.parts) {
      part.object.position.copy(part.position)
      part.object.quaternion.copy(part.quaternion)
      part.object.scale.copy(part.scale)
      part.slide = 0
      for (const material of part.glow) material.emissive.setRGB(0, 0, 0)
    }
    for (const { material } of this.brakes) material.emissive.setRGB(0, 0, 0)
    for (const { material } of this.clutch) material.emissive.setRGB(0, 0, 0)
  }

  /**
   * Tints each moving part by the torque its shaft carries (yellow, brighter with more), a spinning road wheel's
   * parts blue; null takes the tint off (the selected gear lights again at the next `pose`). Call after `pose` and
   * before `glow`, so the slipping clutch's orange shows over it.
   */
  torquePath(t: TorquePath | null) {
    for (const part of this.parts) {
      if (!part.shaft) continue
      let k = 0
      let spin = false
      if (t) {
        if (part.shaft === 'crank') k = t.crank
        else if (part.shaft === 'input') k = t.input
        else if (part.corner >= 0) {
          k = t.wheels[part.corner] ?? 0
          spin = !!t.spinning[part.corner]
        } else k = Math.max(t.wheels[0] ?? 0, t.wheels[1] ?? 0)
      }
      for (const material of part.paint) {
        if (spin) material.emissive.copy(SPIN).multiplyScalar(0.7)
        else material.emissive.copy(TORQUE).multiplyScalar(0.12 + 0.6 * Math.min(1, Math.abs(k)))
        if (!t) material.emissive.setRGB(0, 0, 0)
        material.emissiveIntensity = 1
      }
    }
  }

  /** Marks the parts as moved by a view, so the explorer's explode animation leaves them alone. */
  setRigged(rigged: boolean) {
    for (const part of this.parts) part.object.userData.rigged = rigged
  }

  /** Poses every part for these shaft angles and the lever's gear; `dt` (s) moves the sleeves towards it. */
  pose(a: DrivelineAngles, gear: Gear, dt: number) {
    const theta = a.crank / DEG
    // The gear lever's choice, as the numbers the model uses: 1 to 5, -1 for reverse.
    const selected = gear === 'N' ? null : gear === 'R' ? -1 : gear
    let settled = selected !== null
    for (const part of this.parts) {
      const { object, position, quaternion } = part
      const data = object.userData
      if (data.slideGears) {
        const at = (data.slideGears as number[]).indexOf(selected ?? 0)
        const target = at >= 0 ? data.slideOffsets[at] : 0
        const step = SLIDE_SPEED * dt
        part.slide = Math.abs(target - part.slide) <= step ? target : part.slide + Math.sign(target - part.slide) * step
        object.position.copy(position).addScaledVector(axis.fromArray(data.slideAxis), part.slide)
        // Lit once the sleeve has fully locked its gear.
        if (at >= 0 && part.slide !== target) settled = false
        const lit = at >= 0 && part.slide === target
        for (const material of part.glow) material.emissive.copy(ENGAGED).multiplyScalar(lit ? 0.55 : 0)
      } else if (data.gear !== undefined) {
        const lit = this.locked && data.gear === selected
        for (const material of part.glow) material.emissive.copy(ENGAGED).multiplyScalar(lit ? 0.55 : 0)
      }
      switch (data.motion) {
        case 'rotate': {
          const shaft = data.shaft as 'crank' | 'input' | 'wheel'
          const angle = (shaft === 'wheel' && a.wheels && part.corner >= 0 ? a.wheels[part.corner] : a[shaft]) * data.ratio
          axis.fromArray(data.axis)
          object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis, angle), quaternion)
          break
        }
        case 'piston':
        case 'conrod': {
          const rise = wristHeight(data.phaseDeg + theta, data.throw, data.rod) - wristHeight(data.phaseDeg, data.throw, data.rod)
          object.position.set(position.x, position.y + rise, position.z)
          if (data.motion === 'conrod') {
            const beta = -Math.asin((data.throw * Math.sin((data.phaseDeg + theta) * DEG)) / data.rod)
            object.quaternion.setFromAxisAngle(X, beta)
          }
          break
        }
        case 'valve': {
          const move = valveLift(theta, data) - valveLift(0, data)
          object.position.copy(position).addScaledVector(axis.fromArray(data.axis), move)
          break
        }
        case 'spring':
          object.scale.y = (data.length - valveLift(theta, data)) / data.length
          break
      }
    }
    this.locked = settled
  }

  /**
   * Hot brake discs glow; a slipping clutch disc glows orange with the heat it is making (both 0 to 1). Pass null
   * for the discs when another poser lights them.
   */
  glow(brakeHeat: number | null, clutchHeat: number) {
    if (brakeHeat !== null) {
      for (const { material } of this.brakes) {
        material.emissive.copy(HOT).multiplyScalar(brakeHeat * 1.6)
        material.emissiveIntensity = 1
      }
    }
    for (const { material } of this.clutch) {
      material.emissive.copy(SLIP).multiplyScalar(clutchHeat * 1.4)
      material.emissiveIntensity = 1
    }
  }
}
