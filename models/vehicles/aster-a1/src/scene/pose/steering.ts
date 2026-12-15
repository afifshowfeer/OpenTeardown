import { Object3D, Quaternion, Vector3 } from 'three'
import { aboutKingpin, geometryFrom, rackJoint, type SteeringGeometry, type SteeringState, type V3 } from '../../sim/steering.ts'

/**
 * The steering's moving parts (pulled out of SteerRig so the Steer view and the test drive share it): the wheel,
 * column and shafts turn, the pinion slides the rack, each knuckle and road wheel swings about its kingpin, the tie
 * rods run from the rack's joints to the steering arms, and the drive shafts swing to follow their hubs.
 *
 * `pose` works on top of the parts' current transforms, so call `reset` first each frame. That lets an earlier
 * poser (the driveline spinning the drive shafts) and a later one (the suspension carrying the knuckles) combine.
 */

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
}

const X = new Vector3(1, 0, 0)
const turn = new Quaternion()
const axis = new Vector3()
const v = new Vector3()
const w = new Vector3()

export class SteeringPoser {
  readonly geometry: SteeringGeometry | null
  readonly parts: Rest[] = []

  constructor(root: Object3D) {
    const assembly = root.getObjectByName('Steering_Assembly')
    root.traverse((object) => {
      if (object.userData.steerMotion) {
        this.parts.push({ object, position: object.position.clone(), quaternion: object.quaternion.clone() })
      }
    })
    this.geometry = assembly ? geometryFrom(assembly.userData) : null
  }

  /** Every part back at rest. */
  reset() {
    for (const part of this.parts) {
      part.object.position.copy(part.position)
      part.object.quaternion.copy(part.quaternion)
    }
  }

  setRigged(rigged: boolean) {
    for (const part of this.parts) part.object.userData.rigged = rigged
  }

  /** Poses the parts for a steering state, on top of their current transforms. */
  pose(s: SteeringState) {
    const geometry = this.geometry
    if (!geometry) return
    for (const { object } of this.parts) {
      const data = object.userData
      const corner = data.side === 'R' ? geometry.right : geometry.left
      const knuckle = data.side === 'R' ? s.right : s.left
      switch (data.steerMotion) {
        case 'turn':
          object.quaternion.premultiply(turn.setFromAxisAngle(axis.fromArray(data.axis), s.wheelAngle * data.ratio))
          break
        case 'rack':
          object.position.addScaledVector(axis.fromArray(data.axis), data.metresPerRadian * s.wheelAngle)
          break
        case 'knuckle': {
          // Turn about the kingpin: rotate the node's offset from it, and the node itself.
          turn.setFromAxisAngle(axis.fromArray(corner.kingpinAxis), knuckle)
          const pivot = v.fromArray(corner.kingpinPoint)
          object.position.sub(pivot).applyQuaternion(turn).add(pivot)
          object.quaternion.premultiply(turn)
          break
        }
        case 'tierod': {
          const inner = rackJoint(corner, s.rackShift)
          const outer = aboutKingpin(corner, corner.armEnd, knuckle)
          object.position.fromArray(inner)
          object.quaternion.setFromUnitVectors(X, v.fromArray(outer).sub(object.position).normalize())
          break
        }
        case 'hub': {
          // A drive shaft swings about its inner joint to follow its hub round.
          const hub = aboutKingpin(corner, data.hub as V3, knuckle)
          v.fromArray(data.hub).sub(object.position).normalize()
          w.fromArray(hub).sub(object.position).normalize()
          object.quaternion.premultiply(turn.setFromUnitVectors(v, w))
          break
        }
      }
    }
  }
}
