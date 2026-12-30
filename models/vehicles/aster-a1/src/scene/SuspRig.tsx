import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { hitsBatched } from '@openteardown/core/batches'
import { frameStep } from '@openteardown/core/frame-step'
import { Matrix4, Object3D, PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'
import {
  apply, CORNERS, cornerPose, damperForce, loads, motionRatio, RATES, scenarioTravel, SCENARIO_LENGTH,
  type CornerId, type CornerPose, type Loads, type StrutCorner, type SuspRigData, type TrailingCorner, type V3,
} from '../sim/suspension.ts'
import { bendForce, LeaningBody, sidePush, steadyLean } from '../sim/cornering.ts'
import { useSusp, type CornerReadout, type SuspReadout } from '../sim/suspStore.ts'
import { ForceArrows } from './forceArrows.ts'
import { SuspensionPoser } from './pose/suspension.ts'

const v = (p: V3) => new Vector3(...p)
const WHEELBASE = 2.55
const DEG = 180 / Math.PI
/** Nothing at any of the four tyres: they stand straight and do not slide here. */
const NONE = new Float64Array(4)

const spot = new Vector3()
/** The anti-roll bar with its left drop link unhooked: all of it swings with the right arm, and nothing twists it. */
function swing({ bar, meshes }: SuspensionPoser['arb'], angle: number) {
  const axis = v(bar.point)
  const about = new Matrix4().makeTranslation(axis)
    .multiply(new Matrix4().makeRotationAxis(v(bar.axis).normalize(), angle))
    .multiply(new Matrix4().makeTranslation(axis.negate()))
  for (const { mesh, rest, world, inverse } of meshes) {
    const move = inverse.clone().multiply(about).multiply(world)
    const positions = mesh.geometry.getAttribute('position')
    for (let i = 0; i < rest.length; i += 3) spot.fromArray(rest, i).applyMatrix4(move).toArray(positions.array, i)
    positions.needsUpdate = true
  }
}

/**
 * Moves each wheel up and down while the suspension view is open, and everything it drags with it:
 * the knuckle, strut body, hub and brake ride on the wheel; the control arm and trailing arm swing about
 * their bushes; springs and dampers shorten and lengthen between their seats and top mounts; drive shafts
 * and tie rods swing to follow; the anti-roll bar and twist beam twist. In the corner the body leans on
 * all that (cornering.ts), and the wheels move as the body sees them. Arrows at the tyres show what the
 * road carries and, in the corner, how it pushes. See docs/SUSPENSION_RIG.md.
 */
export default function SuspRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => SuspensionPoser.create(root), [root])

  const travel = useRef<Record<CornerId, number>>({ FL: 0, FR: 0, RL: 0, RR: 0 })
  const damper = useRef<Record<CornerId, number | null>>({ FL: null, FR: null, RL: null, RR: null })
  const speed = useRef<Record<CornerId, number>>({ FL: 0, FR: 0, RL: 0, RR: 0 })
  const clock = useRef({ time: 0, runs: -1 })
  const body = useRef<LeaningBody | null>(null)
  const published = useRef(0)
  const running = useRef(false)
  // Made in an effect (not a memo), so React's mount, unmount, mount in development leaves one set of arrows.
  const arrowsIn = useMemo(() => new Object3D(), [])
  const arrows = useRef<ForceArrows | null>(null)
  const tyres = useRef({ load: NONE.slice(), forceAcross: NONE.slice(), wheelSteer: NONE, forceAlong: NONE, slip: NONE, slipAngle: NONE })
  useEffect(() => {
    const made = arrows.current = new ForceArrows(root, arrowsIn)
    return () => {
      made.dispose()
      arrows.current = null
    }
  }, [root, arrowsIn])
  const { camera, gl, size } = useThree()
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null

  // Dragging a wheel up and down. Listens on the canvas's parent in the capture phase, so it can stop
  // the camera controls from also taking the drag.
  useEffect(() => {
    const host = gl.domElement.parentElement
    if (!rig || !host) return
    const raycaster = new Raycaster()
    hitsBatched(raycaster)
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
        arrows.current?.update(null)
        rig.restore()
        travel.current = { FL: 0, FR: 0, RL: 0, RR: 0 }
        damper.current = { FL: null, FR: null, RL: null, RR: null }
      }
      running.current = false
      return
    }
    if (!running.current) rig.setRigged() // the explode animation leaves these alone
    running.current = true
    const dt = frameStep(delta)
    const simDt = dt / state.slowMotion

    // Where each wheel should be: a scenario's road, or the slider, keys and dragging.
    let goal = state.target
    if (state.scenario) {
      if (clock.current.runs !== state.runs) {
        clock.current = { time: 0, runs: state.runs }
        body.current = null
      }
      clock.current.time += simDt
      const time = clock.current.time
      if (time > SCENARIO_LENGTH[state.scenario]) state.stop()
      else if (state.scenario === 'corner') {
        body.current ??= new LeaningBody(data)
        body.current.bar = state.bar
        body.current.update(simDt, bendForce(time))
        goal = body.current.travel
      } else goal = scenarioTravel(state.scenario, time, WHEELBASE)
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
    let { arbL, arbR } = rig.pose(poses)
    if (!state.bar) {
      swing(rig.arb, arbR)
      arbL = arbR
    }

    const l = loads(data, poses, { arbL, arbR })
    const load = {} as Record<CornerId, number>
    for (const id of CORNERS) load[id] = (id[0] === 'F' ? RATES.load.front : RATES.load.rear) + l.spring[id] + l.bar[id]
    const push = sidePush(load, state.scenario === 'corner' ? bendForce(clock.current.time) : 0)
    const f = tyres.current
    for (let i = 0; i < 4; i++) {
      f.load[i] = load[CORNERS[i]]
      f.forceAcross[i] = -push[CORNERS[i]]
    }
    arrows.current?.update(state.forces ? f : null)

    if (state.readout === null || performance.now() - published.current > 60) {
      published.current = performance.now()
      const corner = state.scenario === 'corner' && body.current ? {
        force: bendForce(clock.current.time) / 9.81, lean: body.current.lean * DEG,
        withBar: steadyLean(data, true) * DEG, without: steadyLean(data, false) * DEG,
      } : null
      state.publish({ ...readout(data, poses, l, load, push, speed.current, state.scenario), bar: state.bar, corner })
    }
  })

  return <primitive object={arrowsIn} />
}

function readout(data: SuspRigData, poses: Record<CornerId, CornerPose>, l: Loads, load: Record<CornerId, number>, push: Record<CornerId, number>,
  speed: Record<CornerId, number>, scenario: SuspReadout['scenario']): Omit<SuspReadout, 'bar' | 'corner'> {
  const corners = {} as Record<CornerId, CornerReadout>
  for (const id of CORNERS) {
    const pose = poses[id]
    corners[id] = {
      travel: pose.travel,
      spring: pose.springRest - pose.spring,
      damper: pose.damperRest - pose.damper,
      damperSpeed: speed[id],
      damperForce: damperForce(speed[id]),
      camber: pose.camber,
      scrub: pose.scrub,
      motionRatio: motionRatio(data.corners[id], pose.travel),
      load: load[id],
      springLoad: l.spring[id],
      barLoad: l.bar[id],
      push: push[id],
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
