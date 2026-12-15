import { Color, Mesh, MeshStandardMaterial, Object3D, Quaternion, Vector3 } from 'three'
import type { Axle } from '../../sim/braking.ts'

/**
 * The brakes' moving parts (pulled out of BrakeRig so the Brake view and the test drive share it): the pedal turns
 * about its pivot and drives the pushrod, servo and master cylinder pistons; the fluid chambers shorten; pads and
 * shoes close onto the disc and drum; the road wheels, discs and drums turn with their axle. Discs and drums glow
 * as they heat, and the ABS module lights while it works. Each call sets the parts from their rest pose.
 */

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
  /** Road wheels, discs and drums: which axle's speed turns them. */
  axle?: Axle
}

const X = new Vector3(1, 0, 0)
const turn = new Quaternion()
const axis = new Vector3()
const v = new Vector3()
const w = new Vector3()
const c = new Vector3()
const t = new Vector3()
const HOT = new Color('#ff3a0a')
const ABS_ON = new Color('#3aa0ff')

export const wheelAxle = (name: string): Axle | undefined =>
  /^(RL_|RR_|Drum_)/.test(name) ? 'rear' : /^(FL_|FR_)/.test(name) ? 'front' : undefined

export interface BrakePose {
  /** Pedal, 0 (up) to 1 (floored). */
  pedal: number
  /** How far the pads and shoes have closed on each axle, 0 to 1. */
  closed: Record<Axle, number>
  /** Each axle's wheel angle, radians; null leaves the wheels to another poser. */
  wheels: Record<Axle, number> | null
  /** Handbrake lever, 0 (down) to 1 (pulled fully up); left down when not given. */
  handbrake?: number
}

export class BrakePoser {
  readonly parts: Rest[] = []
  readonly chambers: MeshStandardMaterial[]
  readonly discs: Record<Axle, MeshStandardMaterial[]>
  readonly abs: MeshStandardMaterial[]
  readonly pipesJson: string | undefined
  readonly pedalAngle: number

  constructor(root: Object3D) {
    root.traverse((object) => {
      const data = object.userData
      const axle = data.motion === 'rotate' && data.shaft === 'wheel' ? wheelAxle(object.name) : undefined
      if (!data.brakeMotion && !axle) return
      this.parts.push({ object, position: object.position.clone(), quaternion: object.quaternion.clone(), scale: object.scale.clone(), axle })
    })
    const glow = (names: string[]) => names.flatMap((name) => {
      const found: MeshStandardMaterial[] = []
      root.getObjectByName(name)?.traverse((o) => o instanceof Mesh && found.push(o.material as MeshStandardMaterial))
      return found
    })
    this.chambers = this.parts.filter((p) => p.object.userData.brakeMotion === 'chamber').flatMap((p) => glow([p.object.name]))
    this.discs = { front: glow(['FL_BrakeDisc', 'FR_Disc']), rear: glow(['Drum_L', 'Drum_R']) }
    this.abs = glow(['ABS_Module'])
    this.pipesJson = root.getObjectByName('Brake_Lines')?.userData.brakePipes as string | undefined
    this.pedalAngle = (root.getObjectByName('Brake_PedalArm')?.userData.maxAngle as number | undefined) ?? 0
  }

  /** Everything back at rest and unlit. `wheels: false` leaves the road wheels to another poser. */
  restore(wheels = true) {
    for (const part of this.parts) {
      if (part.axle && !wheels) continue
      part.object.position.copy(part.position)
      part.object.quaternion.copy(part.quaternion)
      part.object.scale.copy(part.scale)
    }
    for (const material of [...this.discs.front, ...this.discs.rear, ...this.abs]) material.emissive.setRGB(0, 0, 0)
  }

  setRigged(rigged: boolean) {
    for (const part of this.parts) if (!part.axle) part.object.userData.rigged = rigged
  }

  /** Poses the parts; returns the pushrod's travel, m. */
  pose({ pedal, closed, wheels, handbrake = 0 }: BrakePose) {
    let travel = 0 // pushrod travel, metres
    for (const part of this.parts) {
      const { object, quaternion } = part
      const data = object.userData
      if (part.axle) {
        if (wheels) object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), wheels[part.axle] * data.ratio), quaternion)
        continue
      }
      switch (data.brakeMotion) {
        case 'pedal':
          object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), pedal * data.maxAngle), quaternion)
          break
        case 'handbrake':
          object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), handbrake * data.maxAngle), quaternion)
          break
        case 'pushrod': {
          // The clevis swings round with the pedal; the rod's front end stays on the servo's axis.
          turn.setFromAxisAngle(axis.fromArray(data.axis), pedal * this.pedalAngle)
          const rest = v.fromArray(data.clevis)
          const clevis = c.copy(rest).sub(w.fromArray(data.pivot)).applyQuaternion(turn).add(w)
          const towards = t.fromArray(data.towards)
          travel = w.copy(towards).sub(rest).normalize().dot(rest.sub(clevis).negate())
          object.position.copy(clevis)
          object.quaternion.setFromUnitVectors(X, towards.sub(clevis).normalize())
          break
        }
      }
    }
    // Pistons follow the pushrod (after the loop, so the travel is this frame's).
    for (const { object, position, scale } of this.parts) {
      const data = object.userData
      if (data.brakeMotion === 'piston') {
        object.position.copy(position).addScaledVector(axis.fromArray(data.axis), travel * data.ratio)
      } else if (data.brakeMotion === 'chamber') {
        object.position.copy(position).addScaledVector(axis.fromArray(data.axis), travel * data.front)
        object.scale.set(scale.x, scale.y, scale.z * Math.max(0.05, (data.length - travel * (data.rear - data.front)) / data.length))
      } else if (data.brakeMotion === 'clamp') {
        const axle: Axle = wheelAxle(object.name) ?? 'front'
        object.position.copy(position).addScaledVector(axis.fromArray(data.axis), data.travel * closed[axle])
      }
    }
    return travel
  }

  /** Discs and drums glow from 250 °C, fully at 600 °C; the ABS module pulses (0 to 1) while it works. */
  glow(heat: Record<Axle, number>, absPulse: number) {
    for (const name of ['front', 'rear'] as Axle[]) {
      const glow = Math.max(0, (heat[name] - 250) / 350)
      for (const material of this.discs[name]) {
        material.emissive.copy(HOT).multiplyScalar(Math.min(1, glow) * 1.6)
        material.emissiveIntensity = 1
      }
    }
    for (const material of this.abs) {
      material.emissive.copy(ABS_ON).multiplyScalar(absPulse)
      material.emissiveIntensity = 1
    }
  }
}
