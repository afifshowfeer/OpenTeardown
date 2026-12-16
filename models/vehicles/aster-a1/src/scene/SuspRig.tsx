import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Object3D, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'
import {
  apply, CORNERS, cornerPose, damperForce, loads, motionRatio, RATES, scenarioTravel, SCENARIO_LENGTH,
  type CornerId, type CornerPose, type StrutCorner, type SuspRigData, type TrailingCorner, type V3,
} from '../sim/suspension.ts'
import { useSusp, type CornerReadout, type SuspReadout } from '../sim/suspStore.ts'
import { SuspensionPoser } from './pose/suspension.ts'

const v = (p: V3) => new Vector3(...p)
const WHEELBASE = 2.55

/**
 * Moves each wheel up and down while the suspension view is open, and everything it drags with it:
 * the knuckle, strut body, hub and brake ride on the wheel; the control arm and trailing arm swing about
 * their bushes; springs and dampers shorten and lengthen between their seats and top mounts; drive shafts
 * and tie rods swing to follow; the anti-roll bar and twist beam twist. See docs/SUSPENSION_RIG.md.
 */
export default function SuspRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => SuspensionPoser.create(root), [root])

  const travel = useRef<Record<CornerId, number>>({ FL: 0, FR: 0, RL: 0, RR: 0 })
  const damper = useRef<Record<CornerId, number | null>>({ FL: null, FR: null, RL: null, RR: null })
  const speed = useRef<Record<CornerId, number>>({ FL: 0, FR: 0, RL: 0, RR: 0 })
  const clock = useRef({ time: 0, runs: -1 })
  const published = useRef(0)
  const running = useRef(false)
  const { camera, gl, size } = useThree()
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null

  // Dragging a wheel up and down. Listens on the canvas's parent in the capture phase, so it can stop
  // the camera controls from also taking the drag.
  useEffect(() => {
    const host = gl.domElement.parentElement
    if (!rig || !host) return
    const raycaster = new Raycaster()
    let drag: { id: CornerId; y: number; start: number; perPixel: number; pointer: number } | null = null
    const down = (event: PointerEvent) => {
      const state = useSusp.getState()
      if (!state.active || event.button !== 0) return
      const box = gl.domElement.getBoundingClientRect()
      const ndc = new Vector2(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1)
      raycaster.setFromCamera(ndc, camera)
      let best: { id: CornerId; distance: number } | null = null
      for (const { id, objects } of rig.grabbable) {
        const hit = raycaster.intersectObjects(objects, true).find((h) => h.object.visible)
        if (hit && (!best || hit.distance < best.distance)) best = { id, distance: hit.distance }
      }
      if (!best) return
      const lens = camera as PerspectiveCamera
      const perPixel = (2 * best.distance * Math.tan(((lens.fov / 2) * Math.PI) / 180)) / box.height
      drag = { id: best.id, y: event.clientY, start: state.target[best.id], perPixel, pointer: event.pointerId }
      if (controls) controls.enabled = false
      state.setPick(best.id)
      state.setDragging(best.id)
      event.stopPropagation()
    }
    const move = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointer) return
      const { bump, rebound } = rig.data.travel
      const travel = Math.max(-rebound, Math.min(bump, drag.start + (drag.y - event.clientY) * drag.perPixel))
      useSusp.getState().setTravel(travel, [drag.id])
    }
    const up = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointer) return
      drag = null
      if (controls) controls.enabled = true
      useSusp.getState().setDragging(null)
    }
    host.addEventListener('pointerdown', down, { capture: true })
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      host.removeEventListener('pointerdown', down, { capture: true })
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (drag && controls) controls.enabled = true
    }
  }, [rig, gl, camera, controls, size.height])

  useFrame((_, delta) => {
    if (!rig) return
    const state = useSusp.getState()
    const { data } = rig
    if (!state.active) {
      if (running.current) {
        rig.restore()
        travel.current = { FL: 0, FR: 0, RL: 0, RR: 0 }
        damper.current = { FL: null, FR: null, RL: null, RR: null }
      }
      running.current = false
      return
    }
    if (!running.current) rig.setRigged() // the explode animation leaves these alone
    running.current = true
    const dt = Math.min(delta, 0.1)
    const simDt = dt / state.slowMotion

    // Where each wheel should be: a scenario's road, or the slider, keys and dragging.
    let goal = state.target
    if (state.scenario) {
      if (clock.current.runs !== state.runs) clock.current = { time: 0, runs: state.runs }
      clock.current.time += simDt
      if (clock.current.time > SCENARIO_LENGTH[state.scenario]) state.stop()
      else goal = scenarioTravel(state.scenario, clock.current.time, WHEELBASE)
    }
    const { bump, rebound } = data.travel
    const k = state.scenario ? 1 : 1 - Math.exp(-(state.dragging ? 30 : 9) * dt)
    const poses = {} as Record<CornerId, CornerPose>
    for (const id of CORNERS) {
      const target = Math.max(-rebound, Math.min(bump, goal[id]))
      travel.current[id] += (target - travel.current[id]) * k
      poses[id] = cornerPose(data.corners[id], travel.current[id])
      const length = poses[id].damper
      const before = damper.current[id]
      // Closing speed of the damper, smoothed a little so the readout is steady.
      const now = before === null || simDt === 0 ? 0 : (before - length) / simDt
      speed.current[id] += (now - speed.current[id]) * Math.min(1, dt * 20)
      damper.current[id] = length
    }

    rig.reset()
    const { arbL, arbR } = rig.pose(poses)

    if (state.readout === null || performance.now() - published.current > 60) {
      published.current = performance.now()
      state.publish(readout(data, poses, { arbL, arbR }, speed.current, state.scenario))
    }
  })

  return null
}

function readout(data: SuspRigData, poses: Record<CornerId, CornerPose>, arb: { arbL: number; arbR: number },
  speed: Record<CornerId, number>, scenario: SuspReadout['scenario']): SuspReadout {
  const l = loads(data, poses, arb)
  const corners = {} as Record<CornerId, CornerReadout>
  for (const id of CORNERS) {
    const pose = poses[id]
    const front = id[0] === 'F'
    const springLoad = l.spring[id]
    const barLoad = l.bar[id]
    corners[id] = {
      travel: pose.travel,
      spring: pose.springRest - pose.spring,
      damper: pose.damperRest - pose.damper,
      damperSpeed: speed[id],
      damperForce: damperForce(speed[id]),
      camber: pose.camber,
      scrub: pose.scrub,
      motionRatio: motionRatio(data.corners[id], pose.travel),
      load: (front ? RATES.load.front : RATES.load.rear) + springLoad + barLoad,
      springLoad,
      barLoad,
      bumpStop: pose.travel >= data.travel.bump - 1e-3 || pose.travel <= -data.travel.rebound + 1e-3,
      arm: pose.armAngle,
    }
  }
  const xy = (p: Vector3): [number, number] => [p.x, p.y]
  const zy = (p: Vector3): [number, number] => [p.z, p.y]
  const front = (id: 'FL' | 'FR') => {
    const c = data.corners[id] as StrutCorner
    const pose = poses[id]
    return { arm: xy(v(c.armPoint)), ball: xy(apply(pose.carried, v(c.ballJoint))), top: xy(v(c.strutTop)), wheel: xy(pose.wheel) }
  }
  const rear = (id: 'RL' | 'RR') => {
    const c = data.corners[id] as TrailingCorner
    const pose = poses[id]
    return {
      pivot: zy(v(c.pivot)), wheel: zy(pose.wheel), seat: zy(apply(pose.carried, v(c.spring.seat))), springTop: zy(v(c.spring.top)),
      eye: zy(apply(pose.carried, v(c.shock.eye))), shockTop: zy(v(c.shock.top)),
    }
  }
  return {
    corners,
    frontTwist: (l.frontTwist * 180) / Math.PI,
    rearTwist: (l.rearTwist * 180) / Math.PI,
    bump: data.travel.bump,
    rebound: data.travel.rebound,
    scenario,
    front: { FL: front('FL'), FR: front('FR') },
    rear: { RL: rear('RL'), RR: rear('RR') },
  }
}
