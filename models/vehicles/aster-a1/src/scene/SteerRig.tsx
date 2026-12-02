import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Object3D, Quaternion, Vector3 } from 'three'
import { aboutKingpin, geometryFrom, rackJoint, steer, turningCircle, type SteeringState, type V3 } from '../sim/steering.ts'
import { useSteer } from '../sim/steerStore.ts'

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
}

/** How fast a held arrow key turns the steering wheel, radians per second. */
const KEY_RATE = Math.PI * 1.25
const X = new Vector3(1, 0, 0)
const turn = new Quaternion()
const axis = new Vector3()
const v = new Vector3()
const w = new Vector3()

/**
 * Steers the model while the steering view is open: the wheel, column and shafts turn, the
 * pinion slides the rack, and each knuckle and road wheel swings about its kingpin to the angle
 * that keeps its tie rod the right length.
 */
export default function SteerRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => {
    const assembly = root.getObjectByName('Steering_Assembly')
    const parts: Rest[] = []
    root.traverse((object) => {
      if (object.userData.steerMotion) {
        parts.push({ object, position: object.position.clone(), quaternion: object.quaternion.clone() })
      }
    })
    return { geometry: assembly ? geometryFrom(assembly.userData) : null, parts }
  }, [root])

  const angle = useRef(0)
  const state = useRef<SteeringState | null>(null)
  const published = useRef(0)
  const running = useRef(false)

  useFrame((frame, delta) => {
    const { geometry, parts } = rig
    const steering = useSteer.getState()
    if (!geometry) return
    if (!steering.active) {
      if (running.current) {
        for (const part of parts) {
          part.object.position.copy(part.position)
          part.object.quaternion.copy(part.quaternion)
        }
        angle.current = 0
        state.current = null
      }
      running.current = false
      return
    }
    running.current = true
    const lock = geometry.maxTurns * 2 * Math.PI
    const dt = Math.min(delta, 0.1)
    let target = steering.target
    if (steering.held.left !== steering.held.right) {
      target = Math.max(-lock, Math.min(lock, target + (steering.held.left ? 1 : -1) * KEY_RATE * dt))
      steering.setTarget(target)
    }
    // The wheel follows the target smoothly, as a hand would turn it.
    angle.current += (target - angle.current) * (1 - Math.exp(-12 * dt))
    const s = (state.current = steer(geometry, angle.current, state.current ?? undefined))

    for (const { object, position, quaternion } of parts) {
      const data = object.userData
      const corner = data.side === 'R' ? geometry.right : geometry.left
      const knuckle = data.side === 'R' ? s.right : s.left
      switch (data.steerMotion) {
        case 'turn':
          object.quaternion.multiplyQuaternions(turn.setFromAxisAngle(axis.fromArray(data.axis), s.wheelAngle * data.ratio), quaternion)
          break
        case 'rack':
          object.position.copy(position).addScaledVector(axis.fromArray(data.axis), data.metresPerRadian * s.wheelAngle)
          break
        case 'knuckle': {
          // Turn about the kingpin: rotate the node's offset from it, and the node itself.
          turn.setFromAxisAngle(axis.fromArray(corner.kingpinAxis), knuckle)
          const pivot = v.fromArray(corner.kingpinPoint)
          object.position.copy(position).sub(pivot).applyQuaternion(turn).add(pivot)
          object.quaternion.multiplyQuaternions(turn, quaternion)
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
          v.fromArray(data.hub).sub(position).normalize()
          w.fromArray(hub).sub(position).normalize()
          object.quaternion.multiplyQuaternions(turn.setFromUnitVectors(v, w), quaternion)
          break
        }
      }
    }

    if (frame.clock.elapsedTime - published.current > 0.05) {
      published.current = frame.clock.elapsedTime
      const deg = 180 / Math.PI
      steering.publish({
        wheel: s.wheelAngle * deg,
        rack: s.rackShift * 1000,
        left: s.left * deg,
        right: s.right * deg,
        circle: turningCircle(geometry, s),
        maxDegrees: lock * deg,
      })
    }
  })

  return null
}
