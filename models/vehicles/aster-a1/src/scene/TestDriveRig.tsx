import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Mesh, Quaternion, Vector3 } from 'three'
import type { RigProps } from '@openteardown/core/views'
import { BAR, contact } from '../sim/braking.ts'
import { vehicleGeometry } from '../sim/vehicle.ts'
import {
  attachGeometry, bodyLift, CHASE, groundHeight, roadAt, isSystemCamera, jumps, openFromUrl, reportPoseMs, tick, useTestDrive,
} from '../sim/testDriveStore.ts'
import { DrivelinePoser } from './pose/driveline.ts'
import { SteeringPoser } from './pose/steering.ts'
import { SuspensionPoser, type SteeringInput } from './pose/suspension.ts'
import { BrakePoser, type BrakePose } from './pose/brakes.ts'
import { hidesInside, InsideParts, newWorldPlace, setLens, TestDriveCameras, type CameraContext } from './testDriveCameras.ts'
import { CarSound } from './carSound.ts'
import { pollGamepad } from '../ui/gamepad.ts'
import { simFromCompass } from '../sim/testDriveLogic.ts'
import { testDriveRole } from '../sim/testDriveView.ts'
import PictureInPicture from './PictureInPicture.tsx'
import { ForceArrows } from './forceArrows.ts'
import { TYRE } from '../sim/tyre.ts'
import type { CameraMode } from '../sim/testDriveStore.ts'

/**
 * The test drive's rig (TEST_DRIVE 8.1): steps the simulation every frame (through the store's `tick`) and moves
 * the car from its frame. The world is moved under the car (World.tsx, from the store's `car`); here the model's
 * pose takes the body's pitch, roll and bounce, and the bench views' posers (scene/pose/) turn the engine and
 * gearbox, spin each road wheel at its own speed, steer, carry each corner up and down its travel and work the
 * brakes. Then the cameras (testDriveCameras.ts) follow.
 */

/** Cameras that show the force arrows, and those that show the torque path (TEST_DRIVE 6.2). */
const FORCE_CAMERAS = new Set<CameraMode>(['suspension', 'frontLeft', 'frontRight', 'rear', 'antiRollBar', 'steering'])
const TORQUE_CAMERAS = new Set<CameraMode>(['engine', 'gearbox', 'differential'])
/** Full torque for the tint: the engine's (N·m), and a front wheel's in first gear. */
const ENGINE_FULL = 150
const WHEEL_FULL = 900
const torque = { crank: 0, input: 0, wheels: new Float64Array(4), spinning: [false, false, false, false] }

/** Car parts at least this big (bounding radius, m) cast shadows. */
const SHADOW_SIZE = 0.3
const Y = new Vector3(0, 1, 0)
const yaw = new Quaternion()
const body = new Quaternion()
const rear = new Vector3()
const toCamera = new Vector3()

/** A frame of silence, for the sound while the simulation is not ready. */
const SILENT = {
  rpm: 0, engine: 'off' as const, engineTorque: 0, pedals: { throttle: 0 }, speed: 0,
  slip: [0, 0, 0, 0], slipAngle: [0, 0, 0, 0], load: [0, 0, 0, 0], grounded: [0, 0, 0, 0], surface: [0, 0, 0, 0],
}

export default function TestDriveRig({ root, pose }: RigProps) {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const active = useTestDrive((s) => s.active)
  const pip = useTestDrive((s) => s.active && s.pip.on)
  const shadowed = useRef(false)

  const rig = useMemo(() => {
    const extras = (name: string) => root.getObjectByName(name)?.userData as Record<string, unknown> | undefined
    let geometry = null
    try {
      geometry = vehicleGeometry(extras)
    } catch (e) {
      console.error(e)
    }
    const susp = SuspensionPoser.create(root)
    return {
      geometry,
      driveline: new DrivelinePoser(root),
      steering: new SteeringPoser(root),
      susp,
      brakes: new BrakePoser(root),
      cameras: new TestDriveCameras(root),
      wheelAngles: { crank: 0, input: 0, wheel: 0, wheels: null as Float64Array | null },
      brakePose: { pedal: 0, closed: { front: 0, rear: 0 }, wheels: null, handbrake: 0 } as BrakePose,
      steerInput: null as SteeringInput | null,
      heat: { front: 0, rear: 0 },
    }
  }, [root])

  useEffect(() => {
    if (rig.geometry) attachGeometry(rig.geometry)
  }, [rig])

  // Made in an effect (not a memo), so React's mount, unmount, mount in development leaves one set in the scene.
  const arrowsRef = useRef<ForceArrows | null>(null)
  useEffect(() => {
    const a = new ForceArrows(root, pose)
    arrowsRef.current = a
    return () => {
      a.dispose()
      arrowsRef.current = null
    }
  }, [root, pose])
  const tinted = useRef(false)

  // `?testdrive=<spot>` opens the view, once the model is in (see openFromUrl).
  useEffect(() => {
    if (openFromUrl(location.search)?.hideCar) root.visible = false
  }, [root])

  // Everything back at rest the moment the view closes (before another view's rig poses the same parts).
  const running = useRef(false)
  useEffect(() => useTestDrive.subscribe((s, before) => {
    if (s.active || !before.active || !running.current) return
    running.current = false
    rig.steering.reset()
    rig.steering.setRigged(false)
    rig.susp?.restore()
    rig.brakes.restore()
    rig.brakes.setRigged(false)
    rig.driveline.torquePath(null)
    rig.driveline.restore()
    rig.driveline.setRigged(false)
    arrowsRef.current?.update(null)
  }), [rig])

  // The car casts shadows on the island while the view is open: its bigger parts only (body, wheels, glass...),
  // since each caster is drawn again in the shadow pass and the car has some 580 meshes. While a system camera has
  // the body see-through, its ghosted casings cast none (a solid shadow from a glass-like body looks wrong, and
  // darkens the parts it is ghosted to show); they cast again when the view leaves see-through. Only meshes this
  // rig turned on are touched, so closing the view leaves every mesh as it found it.
  const xray = useTestDrive((s) => s.xray)
  const casters = useRef<{ mesh: Mesh; casing: boolean }[]>([])
  useEffect(() => {
    if (!active || shadowed.current) return
    const meshes: { mesh: Mesh; casing: boolean }[] = []
    const scale = new Vector3()
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh || m.castShadow) return
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere()
      m.getWorldScale(scale)
      if (m.geometry.boundingSphere!.radius * Math.max(scale.x, scale.y, scale.z) >= SHADOW_SIZE) {
        meshes.push({ mesh: m, casing: testDriveRole(m) === 'casing' })
      }
    })
    const ghosted = useTestDrive.getState().xray
    meshes.forEach((c) => (c.mesh.castShadow = !(ghosted && c.casing)))
    casters.current = meshes
    shadowed.current = true
    return () => {
      meshes.forEach((c) => (c.mesh.castShadow = false))
      casters.current = []
      shadowed.current = false
    }
  }, [active, root])
  useEffect(() => {
    for (const c of casters.current) if (c.casing) c.mesh.castShadow = !xray
  }, [xray, active])

  useEffect(() => {
    if (active) setLens(camera)
  }, [active, camera])

  // Mouse and touch: dragging turns the camera round the car (from a driving camera, into the orbit camera; a
  // system camera turns a little round its aim); the wheel or a pinch zooms. A finger swiping across turns the
  // camera the way it swipes (the view follows the finger), the reverse of a mouse dragging the car round.
  useEffect(() => {
    if (!active) return
    const el = gl.domElement
    const pointers = new Map<number, { x: number; y: number; touch: boolean }>()
    let pinch = 0
    const turn = (dx: number, dy: number) => {
      const { camera: c, setCamera } = useTestDrive.getState()
      if (isSystemCamera(c.mode)) {
        setCamera({ yaw: Math.max(-1.2, Math.min(1.2, c.yaw - dx * 0.005)), pitch: Math.max(-0.9, Math.min(0.9, c.pitch + dy * 0.005)) })
      } else {
        const from = c.mode === 'orbit' ? c : CHASE
        setCamera({ mode: 'orbit', yaw: from.yaw - dx * 0.006, pitch: Math.max(-0.1, Math.min(1.5, from.pitch + dy * 0.006)), distance: from.distance })
      }
    }
    const zoom = (factor: number) => {
      const { camera: c, setCamera } = useTestDrive.getState()
      if (isSystemCamera(c.mode)) setCamera({ distance: Math.max(0.4, Math.min(2.5, c.distance * factor)) })
      else setCamera({ mode: 'orbit', distance: Math.max(2.5, Math.min(400, (c.mode === 'orbit' ? c.distance : CHASE.distance) * factor)) })
    }
    const spread = () => {
      const [a, b] = [...pointers.values()]
      return Math.hypot(a.x - b.x, a.y - b.y)
    }
    const down = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' })
      if (pointers.size === 2) pinch = spread()
    }
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId)
      if (!p) return
      const dx = e.clientX - p.x
      const dy = e.clientY - p.y
      p.x = e.clientX
      p.y = e.clientY
      if (pointers.size === 1) turn(p.touch ? -dx : dx, dy)
      else if (pointers.size === 2 && pinch > 0) {
        const now = spread()
        zoom(pinch / Math.max(1, now))
        pinch = now
      }
    }
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      pinch = 0
    }
    const wheel = (e: WheelEvent) => zoom(Math.exp(e.deltaY * 0.001))
    el.style.touchAction = 'none'
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: true })
    return () => {
      el.style.touchAction = ''
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
    }
  }, [active, gl])

  // Scene point (x, z) to the ground's height there, relative to the floating origin.
  const groundAt = useMemo(() => (x: number, z: number) => {
    const { car } = useTestDrive.getState()
    const c = Math.cos(car.heading)
    const s = Math.sin(car.heading)
    return groundHeight(car.x - x * c + z * s, car.y + x * s + z * c) - car.z
  }, [])
  const context = useMemo<CameraContext>(
    () => ({ camera, body: root.matrixWorld, heading: 0, speed: 0, dt: 0, groundAt, world: newWorldPlace(groundHeight, roadAt) }),
    [camera, root, groundAt],
  )
  const lastJump = useRef(-1)

  // The parts under the bonnet, left out where the solid body hides them; all shown again when the view closes.
  const inside = useMemo(() => new InsideParts(root), [root])
  useEffect(() => {
    if (!active) inside.set(false)
    return () => inside.set(false)
  }, [active, inside])

  // Sound starts on the first key or pointer press after the view opens (browsers allow audio only after one).
  const sound = useRef<CarSound | null>(null)
  useEffect(() => {
    if (!active || typeof AudioContext === 'undefined') return
    const start = () => {
      if (!sound.current) sound.current = new CarSound()
      sound.current.resume()
    }
    window.addEventListener('keydown', start)
    window.addEventListener('pointerdown', start)
    return () => {
      window.removeEventListener('keydown', start)
      window.removeEventListener('pointerdown', start)
      sound.current?.close()
      sound.current = null
    }
  }, [active])

  useFrame((_, delta) => {
    const state = useTestDrive.getState()
    if (!state.active) return
    const dt = Math.min(delta, 0.1)
    pollGamepad(dt)
    const f = tick(dt)
    if (sound.current) {
      if (f) {
        const silent = !state.sound || state.paused || document.hidden
        // Where the camera listens from: the car's tail points along the model's −Z.
        rear.set(0, 0, -1).applyQuaternion(pose.quaternion)
        toCamera.subVectors(camera.position, pose.position)
        const distance = toCamera.length()
        sound.current.setListener(state.camera.mode === 'bonnet', distance, distance > 0 ? rear.dot(toCamera) / distance : 0)
        sound.current.update(f, state.timeScale, silent)
        if (!silent && !state.replay) {
          for (const e of f.events) {
            if (e.kind === 'solid') sound.current.knock(1)
            else if (e.kind === 'bumpStop' || e.kind === 'underbody') sound.current.knock(0.5)
          }
        }
      } else sound.current.update(SILENT, 1, true)
    }
    if (!running.current) {
      running.current = true
      rig.steering.setRigged(true)
      rig.susp?.setRigged()
      rig.brakes.setRigged(true)
      rig.driveline.setRigged(true)
    }

    if (f) {
      const t0 = performance.now()
      // The body: the world turns by the car's heading, so only pitch, roll and bounce are left on the model.
      yaw.setFromAxisAngle(Y, state.car.heading - Math.PI)
      body.set(f.gltfQuaternion[0], f.gltfQuaternion[1], f.gltfQuaternion[2], f.gltfQuaternion[3])
      pose.quaternion.multiplyQuaternions(yaw, body)
      pose.position.set(0, bodyLift(), 0)

      // Moving parts: steering and suspension work on top of the driveline's spin (see scene/pose/).
      rig.steering.reset()
      rig.susp?.reset()
      const a = rig.wheelAngles
      a.crank = f.engineAngle
      a.input = f.inputAngle
      a.wheel = f.carrierAngle
      a.wheels = f.wheelAngle
      rig.driveline.pose(a, f.gear, dt)
      const { mode } = state.camera
      const inset = state.pip.on ? state.pip.inset.mode : null
      if (TORQUE_CAMERAS.has(mode) || (inset && TORQUE_CAMERAS.has(inset))) {
        torque.crank = f.engineTorque / ENGINE_FULL
        torque.input = f.clutchTorque / ENGINE_FULL
        for (let i = 0; i < 4; i++) {
          torque.wheels[i] = i < 2 ? (f.forceAlong[i] * TYRE.radius) / WHEEL_FULL : 0
          torque.spinning[i] = i < 2 && f.slip[i] > 0.25
        }
        rig.driveline.torquePath(torque)
        tinted.current = true
      } else if (tinted.current) {
        rig.driveline.torquePath(null)
        tinted.current = false
      }
      rig.driveline.glow(null, f.clutchHeat)
      arrowsRef.current?.update(FORCE_CAMERAS.has(mode) || (inset && FORCE_CAMERAS.has(inset)) ? f : null)
      const bp = rig.brakePose
      bp.pedal = f.pedals.brake
      bp.closed.front = contact(f.pressure.front * BAR)
      // The handbrake's cables spread the rear shoes as the wheel cylinders do.
      bp.closed.rear = Math.max(contact(f.pressure.rear * BAR), f.pedals.handbrake)
      bp.handbrake = f.pedals.handbrake
      rig.brakes.pose(bp)
      rig.heat.front = Math.max(f.brakeTemp[0], f.brakeTemp[1])
      rig.heat.rear = Math.max(f.brakeTemp[2], f.brakeTemp[3])
      const absOn = f.abs.front !== 'off' || f.abs.rear !== 'off'
      rig.brakes.glow(rig.heat, absOn ? 0.45 + 0.35 * Math.sin(f.time * 30) : 0)
      rig.steering.pose(f.steering)
      if (rig.susp && rig.steering.geometry) {
        const si = (rig.steerInput ??= { geometry: rig.steering.geometry, state: f.steering })
        si.state = f.steering
        rig.susp.poseTravel(f.travel, si)
      }
      reportPoseMs(performance.now() - t0)
    } else {
      pose.position.set(0, 0, 0)
      pose.quaternion.identity()
      arrowsRef.current?.update(null)
    }
    pose.updateMatrixWorld()

    // A jump (a spot, the yard, recovery) puts the chase camera back behind the car.
    if (jumps() !== lastJump.current) rig.cameras.snap()
    lastJump.current = jumps()
    context.heading = state.car.heading
    context.speed = f ? f.speed : 0
    const wp = context.world
    wp.x = state.car.x
    wp.y = state.car.y
    wp.originZ = state.car.z
    wp.z = state.car.z + bodyLift()
    wp.heading = simFromCompass(state.car.heading)
    wp.vx = f ? f.velocity[0] : 0
    wp.vy = f ? f.velocity[1] : 0
    context.dt = dt
    rig.cameras.update(state.camera, context)
    inside.set(hidesInside(state.camera.mode, state.xray))
  })

  return pip ? <PictureInPicture root={root} main={context} inside={inside} /> : null
}
