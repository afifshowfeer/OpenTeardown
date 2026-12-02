import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { BufferAttribute, Matrix4, Mesh, Object3D, PerspectiveCamera, Quaternion, Raycaster, Vector2, Vector3 } from 'three'
import {
  apply, barAngle, CORNERS, cornerPose, damperForce, loads, motionRatio, RATES, scenarioTravel, SCENARIO_LENGTH, twistAt,
  type Bar, type CornerId, type CornerPose, type Rigid, type StrutCorner, type SuspRigData, type TrailingCorner, type V3,
} from '../sim/suspension.ts'
import { useSusp, type CornerReadout, type SuspReadout } from '../sim/suspStore.ts'

interface Rest {
  object: Object3D
  position: Vector3
  quaternion: Quaternion
  scale: Vector3
  /** World matrix at rest, and its parent's inverse, so a move in world space can be set locally. */
  world: Matrix4
  parentInverse: Matrix4
}

interface Twisting {
  bar: Bar
  meshes: { mesh: Mesh; rest: Float32Array; world: Matrix4; inverse: Matrix4 }[]
}

const v = (p: V3) => new Vector3(...p)
const m = new Matrix4()
const n = new Matrix4()
const q = new Quaternion()
const p = new Vector3()
const WHEELBASE = 2.55

/** A rotation by q about `pivot`, as a matrix. */
function turnAbout(pivot: Vector3, rotation: Quaternion, to = pivot) {
  return new Matrix4().makeTranslation(to.x, to.y, to.z)
    .multiply(new Matrix4().makeRotationFromQuaternion(rotation))
    .multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z))
}
const rigidMatrix = (r: Rigid) => turnAbout(r.from, r.rotation, r.to)
const aim = (from: Vector3, to: Vector3) => new Quaternion().setFromUnitVectors(from.clone().normalize(), to.clone().normalize())

/**
 * Moves each wheel up and down while the suspension view is open, and everything it drags with it:
 * the knuckle, strut body, hub and brake ride on the wheel; the control arm and trailing arm swing about
 * their bushes; springs and dampers shorten and lengthen between their seats and top mounts; drive shafts
 * and tie rods swing to follow; the anti-roll bar and twist beam twist. See docs/SUSPENSION_RIG.md.
 */
export default function SuspRig({ root }: { root: Object3D }) {
  const rig = useMemo(() => {
    const json = root.getObjectByName('Suspension_Assembly')?.userData.suspRig as string | undefined
    if (!json) return null
    const data = JSON.parse(json) as SuspRigData
    root.updateMatrixWorld(true)
    const rests = new Map<string, Rest>()
    const rest = (name: string) => {
      const object = root.getObjectByName(name)
      if (!object) return null
      if (!rests.has(name)) {
        rests.set(name, {
          object,
          position: object.position.clone(),
          quaternion: object.quaternion.clone(),
          scale: object.scale.clone(),
          world: object.matrixWorld.clone(),
          parentInverse: object.parent ? object.parent.matrixWorld.clone().invert() : new Matrix4(),
        })
      }
      return rests.get(name)!
    }
    for (const id of CORNERS) {
      const c = data.corners[id]
      const names = [...c.carried, c.spring.node]
      if (c.type === 'strut') names.push(c.arm, c.rod.node, c.shaft.node, c.tieRod.node)
      else names.push(c.shock.body, c.shock.rod)
      names.forEach(rest)
    }
    const twisting = (bar: Bar): Twisting => {
      const meshes: Twisting['meshes'] = []
      root.getObjectByName(bar.node)?.traverse((object) => {
        if (!(object instanceof Mesh)) return
        object.geometry = object.geometry.clone() // never bend the cached model
        const positions = object.geometry.getAttribute('position') as BufferAttribute
        meshes.push({ mesh: object, rest: Float32Array.from(positions.array as ArrayLike<number>), world: object.matrixWorld.clone(), inverse: object.matrixWorld.clone().invert() })
      })
      return { bar, meshes }
    }
    // Pickable: what a hand would grab to push a wheel up.
    const grabbable = CORNERS.map((id) => ({ id, objects: data.corners[id].carried.map((name) => root.getObjectByName(name)).filter((o): o is Object3D => !!o) }))
    return { data, rests, arb: twisting(data.antiRollBar), beam: twisting(data.twistBeam), grabbable }
  }, [root])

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
    const { data, rests } = rig
    if (!state.active) {
      if (running.current) {
        for (const r of rests.values()) {
          r.object.position.copy(r.position)
          r.object.quaternion.copy(r.quaternion)
          r.object.scale.copy(r.scale)
          r.object.userData.rigged = false
        }
        for (const twist of [rig.arb, rig.beam]) {
          for (const { mesh, rest } of twist.meshes) {
            const positions = mesh.geometry.getAttribute('position') as BufferAttribute
            ;(positions.array as Float32Array).set(rest)
            positions.needsUpdate = true
          }
        }
        travel.current = { FL: 0, FR: 0, RL: 0, RR: 0 }
        damper.current = { FL: null, FR: null, RL: null, RR: null }
      }
      running.current = false
      return
    }
    if (!running.current) for (const r of rests.values()) r.object.userData.rigged = true // the explode animation leaves these alone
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

    const setWorld = (name: string, move: Matrix4) => {
      const r = rests.get(name)
      if (!r) return
      n.multiplyMatrices(r.parentInverse, m.multiplyMatrices(move, r.world))
      n.decompose(r.object.position, r.object.quaternion, r.object.scale)
    }
    let arbL = 0
    let arbR = 0
    for (const id of CORNERS) {
      const c = data.corners[id]
      const pose = poses[id]
      const carried = rigidMatrix(pose.carried)
      for (const name of c.carried) setWorld(name, carried)
      // Spring: from its fixed top to its seat, which rides on the wheel's side: turned to follow, and squashed.
      const top = v(c.spring.top)
      const seat0 = v(c.spring.seat).sub(top)
      const seat = apply(pose.carried, v(c.spring.seat)).sub(top)
      const squash = new Matrix4().makeScale(1, seat.length() / seat0.length(), 1)
      setWorld(c.spring.node, new Matrix4().makeTranslation(top.x, top.y, top.z)
        .multiply(new Matrix4().makeRotationFromQuaternion(aim(seat0, seat))).multiply(squash)
        .multiply(new Matrix4().makeTranslation(-top.x, -top.y, -top.z)))
      if (c.type === 'strut') {
        setWorld(c.arm, turnAbout(v(c.armPoint), pose.armRotation))
        // The piston rod hangs from the top mount and keeps pointing down the strut body.
        const rodTop = v(c.rod.top)
        setWorld(c.rod.node, turnAbout(rodTop, aim(v(c.rod.end).sub(rodTop), apply(pose.carried, v(c.rod.end)).sub(rodTop))))
        // Drive shaft and tie rod swing about their inner joints to follow the hub and the steering arm.
        for (const [name, point] of [[c.shaft.node, c.shaft.hub], [c.tieRod.node, c.tieRod.outer]] as const) {
          const r = rests.get(name)
          if (!r) continue
          const inner = p.setFromMatrixPosition(r.world).clone()
          setWorld(name, turnAbout(inner, aim(v(point).sub(inner), apply(pose.carried, v(point)).sub(inner))))
        }
        const angle = barAngle(data.antiRollBar, c as StrutCorner, pose)
        if (id === 'FL') arbL = angle
        else arbR = angle
      } else {
        // The shock's body hangs from the eye on the arm and points at its top mount; the rod turns with it.
        const eye0 = v(c.shock.eye)
        const eye = apply(pose.carried, eye0)
        const shockTop = v(c.shock.top)
        const turn = aim(shockTop.clone().sub(eye0), shockTop.clone().sub(eye))
        setWorld(c.shock.body, turnAbout(eye0, turn, eye))
        setWorld(c.shock.rod, turnAbout(shockTop, turn))
      }
    }
    twist(rig.arb, arbL, arbR)
    twist(rig.beam, poses.RL.armAngle, poses.RR.armAngle)

    if (state.readout === null || performance.now() - published.current > 60) {
      published.current = performance.now()
      state.publish(readout(data, poses, { arbL, arbR }, speed.current, state.scenario))
    }
  })

  return null
}

/** Turns each vertex of a bar about its axis by the twist at that point along the bar. */
function twist({ bar, meshes }: Twisting, left: number, right: number) {
  const axis = v(bar.axis).normalize()
  const point = v(bar.point)
  for (const { mesh, rest, world, inverse } of meshes) {
    const positions = mesh.geometry.getAttribute('position') as BufferAttribute
    const array = positions.array as Float32Array
    for (let i = 0; i < rest.length; i += 3) {
      p.set(rest[i], rest[i + 1], rest[i + 2]).applyMatrix4(world)
      q.setFromAxisAngle(axis, twistAt(bar, p.x, left, right))
      p.sub(point).applyQuaternion(q).add(point).applyMatrix4(inverse)
      array[i] = p.x
      array[i + 1] = p.y
      array[i + 2] = p.z
    }
    positions.needsUpdate = true
    mesh.geometry.computeBoundingSphere()
  }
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
