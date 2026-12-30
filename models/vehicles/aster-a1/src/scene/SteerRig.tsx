import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { frameStep } from '@openteardown/core/frame-step'
import type { Object3D } from 'three'
import { steer, turningCircle, type SteeringState } from '../sim/steering.ts'
import { useSteer } from '../sim/steerStore.ts'
import { SteeringPoser } from './pose/steering.ts'

/** How fast a held arrow key turns the steering wheel, radians per second. */
const KEY_RATE = Math.PI * 1.25

/**
 * Steers the model while the steering view is open: the wheel, column and shafts turn, the
 * pinion slides the rack, and each knuckle and road wheel swings about its kingpin to the angle
 * that keeps its tie rod the right length.
 */
export default function SteerRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => new SteeringPoser(root), [root])

  const angle = useRef(0)
  const state = useRef<SteeringState | null>(null)
  const published = useRef(0)
  const running = useRef(false)

  useFrame((frame, delta) => {
    const { geometry } = rig
    const steering = useSteer.getState()
    if (!geometry) return
    if (!steering.active) {
      if (running.current) {
        rig.reset()
        angle.current = 0
        state.current = null
      }
      running.current = false
      return
    }
    running.current = true
    const lock = geometry.maxTurns * 2 * Math.PI
    const dt = frameStep(delta)
    let target = steering.target
    if (steering.held.left !== steering.held.right) {
      target = Math.max(-lock, Math.min(lock, target + (steering.held.left ? 1 : -1) * KEY_RATE * dt))
      steering.setTarget(target)
    }
    // The wheel follows the target smoothly, as a hand would turn it.
    angle.current += (target - angle.current) * (1 - Math.exp(-12 * dt))
    const s = (state.current = steer(geometry, angle.current, state.current ?? undefined))

    rig.reset()
    rig.pose(s)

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
