import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Mesh, Quaternion, Vector3, type Material, type Object3D } from 'three'
import { frameStep } from '@openteardown/core/frame-step'
import { useStore } from '@openteardown/core/store'
import type { RigProps } from '@openteardown/core/views'
import { BAR, contact } from '../sim/braking.ts'
import { vehicleGeometry } from '../sim/vehicle.ts'
import { Buzz } from '../sim/feel.ts'
import { buzzOnce, engineBeat, stopEngineBeat } from '@openteardown/drive/ui/haptics.ts'
import { useTouchPrefs } from '../ui/touchPrefs.ts'
import {
  attachGeometry, bodyLift, cabinOutput, CHASE, groundHeight, roadAt, isSystemCamera, jumps, lampOutput, openFromUrl, reportPoseMs, testDrive, tick, useTestDrive,
} from '../sim/testDriveStore.ts'
import { DrivelinePoser } from './pose/driveline.ts'
import { SteeringPoser } from './pose/steering.ts'
import { SuspensionPoser, type SteeringInput } from './pose/suspension.ts'
import { BrakePoser, type BrakePose } from './pose/brakes.ts'
import { CabinPoser } from './pose/cabin.ts'
import { LampPoser } from './pose/lamps.ts'
import { LampGlare, seeGlare } from './lampGlare.ts'
import { carBody } from './headlampBeam.ts'
import { dusk } from './worldNight.ts'
import { CarProxy, seeNeither, seeProxy } from './carProxy.ts'
import { currentGraphics, useGraphicsPrefs } from './graphics.ts'
import { rungNow } from './quality.ts'
import { forgetCabin, placeCabin } from './cabinCut.ts'
import { AT_REST, KEY_OUT, showCluster, type ClusterReading } from './clusterFace.ts'
import { showInfo } from './infoFace.ts'
import { driverLook, hidesInside, InsideParts, isOutside, newWorldPlace, setLens, TestDriveCameras, type CameraContext } from './testDriveCameras.ts'
import { CarSound } from './carSound.ts'
import { worldEffects } from './worldEffects.ts'
import { pollGamepad } from '../ui/gamepad.ts'
import { simFromCompass } from '../sim/testDriveLogic.ts'
import { testDriveRole } from '../sim/testDriveView.ts'
import PictureInPicture, { PIP, pipBox } from './PictureInPicture.tsx'
import { ForceArrows } from './forceArrows.ts'
import { TYRE } from '../sim/tyre.ts'
import { noteProblem, shown } from '@openteardown/drive/ui/loadWatch.ts'
import type { CameraMode, CameraState } from '../sim/testDriveStore.ts'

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

/**
 * Parts inside the shell (cabin, engine bay under the bonnet, fuel system, steering rack, inner body structure):
 * with the body solid their shadow falls inside the shell's own, so they cast none (2026-12-16: 63 of the 109
 * casters changed no pixel in the chase, trackside and orbit cameras at five places; phone performance). The bonnet
 * itself and the outer panels, wheels, suspension, brakes and exhaust still cast. The trim cards on the doors' and the
 * tailgate's insides (phase 8) are inside the shell too, though they open with their door.
 */
const ENCLOSED_SHADOWS = new Set([
  'Interior_Assembly', 'AC_Assembly', 'Fuel_Assembly', 'EngineBay_Assembly', 'Steer_Rack', 'Steer_IntermediateShaft',
  'Steer_Column', 'Body_Bulkhead', 'Body_FrontCrash', 'Body_FrontEnd', 'Body_FrontWheelhouses', 'Body_ArchLiners', 'Body_Rear',
  'Panel_DoorFL_Card', 'Panel_DoorFR_Card', 'Panel_DoorRL_Card', 'Panel_DoorRR_Card', 'Panel_Tailgate_Card',
])
const OPEN_SHADOWS = new Set(['Hood'])

/** Whether a mesh sits inside one of the ENCLOSED_SHADOWS assemblies (and not in the bonnet). */
function enclosedShadow(mesh: Object3D, root: Object3D) {
  for (let o: Object3D | null = mesh; o && o !== root; o = o.parent) {
    if (OPEN_SHADOWS.has(o.name)) return false
    if (ENCLOSED_SHADOWS.has(o.name)) return true
  }
  return false
}

/** The cabin and the trim on the doors' insides, seen from outside only through the glass. */
const CABIN = new Set(['Interior_Assembly', 'Panel_DoorFL_Card', 'Panel_DoorFR_Card', 'Panel_DoorRL_Card', 'Panel_DoorRR_Card', 'Panel_Tailgate_Card'])
function isCabin(mesh: Object3D, root: Object3D) {
  for (let o: Object3D | null = mesh; o && o !== root; o = o.parent) if (CABIN.has(o.name)) return true
  return false
}

/** A caster's shadow: a casing casts unless see-through; an enclosed part only when the shell is see-through. */
/** The cameras in the cabin, where the engine is heard through the bulkhead and the relay ticks close by. */
const inCabin = (mode: CameraMode) => mode === 'bonnet' || mode === 'driver'
const casts = (c: { casing: boolean; enclosed: boolean }, seeThrough: boolean) => (seeThrough ? !c.casing : !c.enclosed)

const Y = new Vector3(0, 1, 0)
const yaw = new Quaternion()
/** The fuel gauge: the tank (l) and petrol's density (g/l); it starts three quarters full (clusterFace.ts AT_REST). */
const TANK_L = 42
const PETROL_G_PER_L = 745
const body = new Quaternion()
const rear = new Vector3()
const toCamera = new Vector3()
/** The camera's right, and the car's. */
const ear = new Vector3()
const carRight = new Vector3()

/** A finger passing over the car must not swap the copy for the real parts (a mouse resting on a part lights it). */
const noHover = typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches

/** For checking the copy against the real parts: `&real` in a scripted address, or `__realParts` set by a script. */
const debug = globalThis as { __realParts?: boolean }
if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('real')) debug.__realParts = true

/** A frame of silence, for the sound while the simulation is not ready. */
const SILENT = {
  rpm: 0, inputRpm: 0, gear: 'N' as const, engine: 'off' as const, engineTorque: 0, pedals: { throttle: 0 }, speed: 0,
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
    const driveline = new DrivelinePoser(root)
    const steering = new SteeringPoser(root)
    const brakes = new BrakePoser(root)
    const lamps = new LampPoser(root)
    const cabin = new CabinPoser(root)
    const inside = new InsideParts(root)
    // The cheap copy for the cameras outside the car (carProxy.ts). Read now, while every part is at rest and plain.
    const proxy = new CarProxy({
      root,
      moving: new Set([...driveline.parts, ...steering.parts, ...brakes.parts, ...(susp?.rests.values() ?? [])].map((p) => p.object)),
      live: new Set(susp ? [...susp.arb.meshes, ...susp.beam.meshes].map((m) => m.mesh) : []),
      // Parts that glow together share a colour: one per axle's brakes, one for the ABS unit, one per circuit of lamps.
      glowing: new Map<Material, string>([
        ...brakes.discs.front.map((m) => [m, 'front brakes'] as const), ...brakes.discs.rear.map((m) => [m, 'rear brakes'] as const),
        ...brakes.abs.map((m) => [m, 'abs'] as const), ...lamps.glowing,
      ]),
      inside: (mesh) => inside.has(mesh),
      cabin: (mesh) => isCabin(mesh, root),
    })
    return {
      geometry,
      driveline,
      steering,
      susp,
      brakes,
      lamps,
      cabin,
      inside,
      proxy,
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

  // The cabin is placed each frame while driving; nothing is cut once the view closes, and the instruments show the car
  // at rest again. They are painted once with the key out while the loading cover is up: the browser makes what it needs for such faint
  // lines and letters when they are first asked for, and stopped the picture for 0.4 s as the driver's seat was opened.
  const painted = useRef(false)
  useEffect(() => {
    if (!active) return
    painted.current = true
    showCluster(KEY_OUT, 0, true)
    showInfo(KEY_OUT, 0, true)
    return () => {
      forgetCabin()
      showCluster(AT_REST, 0, true)
      showInfo(AT_REST, 0, true)
    }
  }, [active])
  const odometer = useRef(AT_REST.odometer)
  const reading = useRef<ClusterReading>({ ...AT_REST })

  // Made in an effect (not a memo), so React's mount, unmount, mount in development leaves one set in the scene.
  const arrowsRef = useRef<ForceArrows | null>(null)
  const glareRef = useRef<LampGlare | null>(null)
  useEffect(() => {
    const a = new ForceArrows(root, pose)
    const g = new LampGlare(rig.lamps, root, pose)
    arrowsRef.current = a
    glareRef.current = g
    return () => {
      a.dispose()
      g.dispose()
      arrowsRef.current = null
      glareRef.current = null
    }
  }, [root, pose, rig])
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
    rig.lamps.restore()
    rig.cabin.restore()
    glareRef.current?.hide()
    arrowsRef.current?.update(null)
  }), [rig])

  // The car casts shadows on the island while the view is open: its bigger parts only (body, wheels, glass...),
  // since each caster is drawn again in the shadow pass and the car has some 580 meshes. While a system camera has
  // the body see-through, its ghosted casings cast none (a solid shadow from a glass-like body looks wrong, and
  // darkens the parts it is ghosted to show); they cast again when the view leaves see-through. Only meshes this
  // rig turned on are touched, so closing the view leaves every mesh as it found it. Parts the shell encloses
  // (`ENCLOSED_SHADOWS`) cast only while it is see-through: otherwise their shadow lies inside the shell's.
  const xray = useTestDrive((s) => s.xray)
  const casters = useRef<{ mesh: Mesh; casing: boolean; enclosed: boolean }[]>([])
  useEffect(() => {
    if (!active || shadowed.current) return
    const meshes: { mesh: Mesh; casing: boolean; enclosed: boolean }[] = []
    const scale = new Vector3()
    root.updateMatrixWorld(true)
    root.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh || m.castShadow) return
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere()
      m.getWorldScale(scale)
      if (m.geometry.boundingSphere!.radius * Math.max(scale.x, scale.y, scale.z) >= SHADOW_SIZE) {
        meshes.push({ mesh: m, casing: testDriveRole(m) === 'casing', enclosed: enclosedShadow(m, root) })
      }
    })
    const ghosted = useTestDrive.getState().xray
    meshes.forEach((c) => (c.mesh.castShadow = casts(c, ghosted)))
    casters.current = meshes
    shadowed.current = true
    // The copy casts what the solid car casts; the real parts then cast nothing (see the frame callback).
    rig.proxy.build(pose, new Set(meshes.filter((c) => casts(c, false) && !rig.inside.has(c.mesh)).map((c) => c.mesh)),
      currentGraphics().half, rungNow().car)
    rig.proxy.layer(true)
    copyCasts.current = false
    // A level further down thins the car as well.
    const follow = useGraphicsPrefs.subscribe(() => rig.proxy.thinTo(rungNow().car))
    return () => {
      follow()
      meshes.forEach((c) => (c.mesh.castShadow = false))
      casters.current = []
      shadowed.current = false
      rig.proxy.dispose()
      seeNeither(camera)
      seeGlare(camera, false)
    }
  }, [active, root, rig, pose, camera])
  const copyCasts = useRef(false)
  useEffect(() => {
    for (const c of casters.current) c.mesh.castShadow = !copyCasts.current && casts(c, xray)
  }, [xray, active])
  // The pointer is tested against the real parts, whose matrices sleep while only the copy is drawn.
  useEffect(() => {
    if (!active || noHover) return
    const wake = () => rig.proxy.wake()
    window.addEventListener('pointermove', wake, true)
    return () => window.removeEventListener('pointermove', wake, true)
  }, [active, rig])

  useEffect(() => {
    if (active) setLens(camera)
  }, [active, camera])

  // Mouse and touch: dragging turns the camera, the wheel or a pinch zooms, a double tap puts it back.
  // - A drag that starts in the corner window (picture in picture) moves the corner's camera instead.
  // - A system camera turns right round its aim point (and up and down), and zooms in and out.
  // - From the driver's seat a drag turns the driver's head round the cabin (within a seated driver's reach), and stays
  //   turned while driving on (2026-12-23: switching to the orbit camera lost the cabin); a double tap looks ahead.
  // - From another driving camera a drag looks round the car (the orbit camera), and it stays there while driving on,
  //   following the car round bends (2026-12-16: gliding back to the chase camera by itself was uncomfortable); a
  //   double tap goes back to the camera it came from.
  // A finger swiping across turns the camera the way it swipes (the view follows the finger), the reverse of a mouse
  // dragging the car round.
  useEffect(() => {
    if (!active) return
    const el = gl.domElement
    type Target = 'main' | 'pip'
    const pointers = new Map<number, { x: number; y: number; touch: boolean; target: Target; downAt: number; moved: number }>()
    let pinch = 0
    // The driving camera a look round started from, and when the camera was last touched.
    let lookFrom: CameraMode | null = null
    let lastTap = { at: 0, x: 0, y: 0 }
    const get = (t: Target) => (t === 'pip' ? useTestDrive.getState().pip.inset : useTestDrive.getState().camera)
    const put = (t: Target, c: Partial<CameraState>) =>
      t === 'pip' ? useTestDrive.getState().setPipCamera(c) : useTestDrive.getState().setCamera(c)
    const inPip = (x: number, y: number) => {
      if (!useTestDrive.getState().pip.on) return false
      const box = el.getBoundingClientRect()
      const at = pipBox()
      const w = box.width * at.width
      const h = w / PIP.aspect
      const left = box.right - at.right - w
      const top = box.top + at.top
      return x >= left && x <= left + w && y >= top && y <= top + h
    }
    const turn = (t: Target, dx: number, dy: number, touch: boolean) => {
      const c = get(t)
      // A mouse turns the head the way it moves; a finger drags the view, as dx already is for a finger.
      if (c.mode === 'driver') put(t, driverLook(c, -dx * 0.005, (touch ? dy : -dy) * 0.005))
      else if (isSystemCamera(c.mode)) {
        put(t, { yaw: c.yaw - dx * 0.006, pitch: Math.max(-1.3, Math.min(1.3, c.pitch + dy * 0.005)) })
      } else {
        if (t === 'main' && c.mode !== 'orbit') lookFrom = c.mode
        const from = c.mode === 'orbit' ? c : CHASE
        put(t, { mode: 'orbit', yaw: from.yaw - dx * 0.006, pitch: Math.max(-0.1, Math.min(1.5, from.pitch + dy * 0.006)), distance: from.distance })
      }
    }
    const zoom = (t: Target, factor: number) => {
      const c = get(t)
      if (isSystemCamera(c.mode)) put(t, { distance: Math.max(0.35, Math.min(3, c.distance * factor)) })
      else if (c.mode !== 'driver') {
        if (t === 'main' && c.mode !== 'orbit') lookFrom = c.mode
        put(t, { mode: 'orbit', distance: Math.max(2.5, Math.min(400, (c.mode === 'orbit' ? c.distance : CHASE.distance) * factor)) })
      }
    }
    const reset = (t: Target) => {
      const c = get(t)
      if (isSystemCamera(c.mode) || c.mode === 'driver') put(t, { yaw: 0, pitch: 0, distance: 1 })
      else if (t === 'main' && lookFrom) {
        useTestDrive.getState().pickCamera(lookFrom)
        lookFrom = null
      } else if (c.mode === 'orbit') put(t, { yaw: CHASE.yaw, pitch: CHASE.pitch, distance: CHASE.distance })
    }
    const spread = () => {
      const [a, b] = [...pointers.values()]
      return Math.hypot(a.x - b.x, a.y - b.y)
    }
    const down = (e: PointerEvent) => {
      const first = pointers.values().next().value
      const target: Target = first ? first.target : inPip(e.clientX, e.clientY) ? 'pip' : 'main'
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch', target, downAt: performance.now(), moved: 0 })
      if (pointers.size === 2) pinch = spread()
    }
    const move = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId)
      if (!p) return
      const dx = e.clientX - p.x
      const dy = e.clientY - p.y
      p.x = e.clientX
      p.y = e.clientY
      p.moved += Math.abs(dx) + Math.abs(dy)
      if (pointers.size === 1) turn(p.target, p.touch ? -dx : dx, dy, p.touch)
      else if (pointers.size === 2 && pinch > 0) {
        const now = spread()
        zoom(p.target, pinch / Math.max(1, now))
        pinch = now
      }
    }
    const up = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId)
      pointers.delete(e.pointerId)
      pinch = 0
      if (!p) return
      const now = performance.now()
      // A tap: a second one soon after, near the first, resets that window's camera.
      if (p.moved < 12 && now - p.downAt < 300 && pointers.size === 0) {
        if (now - lastTap.at < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
          reset(p.target)
          lastTap.at = 0
        } else lastTap = { at: now, x: e.clientX, y: e.clientY }
      }
    }
    const wheel = (e: WheelEvent) => zoom(inPip(e.clientX, e.clientY) ? 'pip' : 'main', Math.exp(e.deltaY * 0.001))
    // A camera picked from the list (or a key) ends the look round: a double tap then has nothing to go back to.
    const stopWatching = useTestDrive.subscribe((s) => {
      if (s.camera.mode !== 'orbit') lookFrom = null
    })
    el.style.touchAction = 'none'
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: true })
    return () => {
      stopWatching()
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
  const copy = useMemo(() => ({ allowed: false }), [])
  const buzz = useMemo(() => new Buzz(), [])
  useEffect(() => {
    if (!active) stopEngineBeat()
    return stopEngineBeat
  }, [active])

  // The parts under the bonnet, left out where the solid body hides them; all shown again when the view closes.
  const inside = rig.inside
  useEffect(() => {
    if (!active) inside.set(false)
    return () => inside.set(false)
  }, [active, inside])

  // Sound is made as the view opens (suspended, so the engine's worklet loads meanwhile) and starts on the first key,
  // touch or click (browsers allow audio only after one). The listeners capture, so a control that stops its press
  // from bubbling (the pedals, the wheel) still starts it; iOS Safari unlocks audio on touchend and click.
  const sound = useRef<CarSound | null>(null)
  /** Cones and props knocked over so far, already heard. */
  const heard = useRef(0)
  const relay = useRef(false)
  useEffect(() => {
    if (!active || typeof AudioContext === 'undefined') return
    let made: CarSound | null = null
    try {
      made = new CarSound()
    } catch (e) {
      console.warn('No sound: the browser refused an audio context.', e)
      return
    }
    sound.current = made
    const presses = ['keydown', 'pointerdown', 'touchend', 'click'] as const
    // Kept all the time: iOS suspends audio again after a call or another app, and only a press resumes it.
    const start = () => made.resume()
    presses.forEach((p) => window.addEventListener(p, start, true))
    // A view opened by a tap may already be allowed to play (asking before any press only makes the browser warn).
    if ((navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive ?? true) made.resume()
    return () => {
      presses.forEach((p) => window.removeEventListener(p, start, true))
      made.close()
      sound.current = null
    }
  }, [active])

  useFrame((_, delta) => {
    const state = useTestDrive.getState()
    if (!state.active) return
    if (painted.current && state.world.state === 'ready') {
      painted.current = false
      showCluster(AT_REST, 0, true)
      showInfo(AT_REST, 0, true)
    }
    const dt = frameStep(delta)
    pollGamepad(dt)
    const f = tick(dt)
    // Dust, stones, splashes and tracks from the frame shown (live or replayed); tracks and dirt only while driving.
    const effects = f ? worldEffects.now : null
    if (f && effects) effects.update(f, !state.replay)
    // The sound never stops the frame: a throw here once left the island's warm-up and the drawing undone for good.
    if (sound.current) try {
      if (f) {
        const silent = !state.sound || state.paused || document.hidden
        // Where the camera listens from: the car's tail points along the model's −Z, its right-hand side along −X.
        rear.set(0, 0, -1).applyQuaternion(pose.quaternion)
        ear.setFromMatrixColumn(camera.matrixWorld, 0)
        const across = rear.dot(ear), facing = carRight.set(-1, 0, 0).applyQuaternion(pose.quaternion).dot(ear)
        toCamera.subVectors(camera.position, pose.position)
        const distance = toCamera.length()
        sound.current.setListener(inCabin(state.camera.mode), distance, distance > 0 ? rear.dot(toCamera) / distance : 0, across, facing)
        sound.current.update(f, state.timeScale, silent)
        if (effects) sound.current.ground(effects.sim.out, Math.abs(f.speed), state.timeScale, silent)
        const flash = lampOutput()
        const closed = flash.LitTurnL + flash.LitTurnR > 0
        if (closed !== relay.current) {
          relay.current = closed
          if (!silent) sound.current.relay(closed, inCabin(state.camera.mode) ? 1 : 0.25 * Math.max(0, 1 - distance / 6))
        }
        if (!silent && !state.replay) {
          for (const e of f.events) {
            if (e.kind === 'solid') sound.current.knock(1)
            else if (e.kind === 'bumpStop' || e.kind === 'underbody') sound.current.knock(0.5)
          }
          // A cone or a stand knocked over.
          const hits = testDrive()?.movables.hits ?? 0
          if (hits > heard.current) sound.current.knock(0.3)
          heard.current = hits
        }
      } else sound.current.update(SILENT, 1, true)
    } catch (e) {
      noteProblem('sound-throw', `Sound: ${(e as Error).message}`)
    }
    if (!running.current) {
      running.current = true
      rig.steering.setRigged(true)
      rig.susp?.setRigged()
      rig.brakes.setRigged(true)
      rig.driveline.setRigged(true)
    }

    const { mode } = state.camera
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
    carBody.copy(pose.matrixWorld)
    placeCabin(root.matrixWorld, mode === 'driver' || mode === 'bonnet' || (state.pip.on && (state.pip.inset.mode === 'driver' || state.pip.inset.mode === 'bonnet')))

    // A jump (a spot, the yard, recovery) puts the chase camera back behind the car.
    const jumped = jumps() !== lastJump.current
    if (jumped) rig.cameras.snap()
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
    // A camera or car not at a number draws nothing but the sky's colour: said once, with what it came from.
    const cp = camera.position, pq = pose.quaternion
    if (!Number.isFinite(cp.x + cp.y + cp.z + pq.x + pq.y + pq.z + pq.w + pose.position.y)) {
      noteProblem('view', `View: not a number: ${shown({
        camera: cp.toArray(), car: pose.position.toArray(), tilt: pq.toArray(), dt,
        frameTilt: f?.gltfQuaternion, frameAt: f?.position, speed: f?.speed, carStore: [state.car.x, state.car.y, state.car.z, state.car.heading],
      })}, look ${shown({ yaw: state.camera.yaw, pitch: state.camera.pitch, distance: state.camera.distance })} (${mode})`)
      // Started over, so the next frame can draw again if the camera's own smoothing was what went wrong.
      rig.cameras.recover()
      const c = state.camera
      if (!Number.isFinite(c.yaw + c.pitch + c.distance)) useTestDrive.setState({ camera: { ...c, yaw: CHASE.yaw, pitch: CHASE.pitch, distance: CHASE.distance } })
      camera.position.set(0, 2.5, -6)
    }
    // What a phone lets the hands feel: hard knocks, and the engine's beat. Not in a replay.
    const felt = useTouchPrefs.getState()
    const driving = f && !state.replay && !state.paused ? f : null
    if (driving && felt.buzz) {
      const ms = buzz.next(driving.events, performance.now())
      if (ms) buzzOnce(ms)
    }
    if (driving && felt.engineBuzz) engineBeat(driving.rpm, driving.pedals.throttle, state.timeScale)
    else stopEngineBeat()
    inside.set(hidesInside(state.camera.mode, state.xray))

    // Which windows draw the copy: every camera outside the car, unless a part is lit under the mouse or the drawing
    // style is on. The shadow belongs to the main window's car.
    const { drawing, hoveredId } = useStore.getState()
    const lamps = lampOutput()
    rig.lamps.pose(lamps, drawing, null, dusk.lamps)
    const keyOn = f ? f.engine === 'cranking' || f.engine === 'running' : false
    rig.cabin.pose(cabinOutput(rig.brakePose.handbrake ?? 0, keyOn), drawing, dusk.lamps)
    // The instruments and the infotainment screen read the car: live wherever they can be seen (the driver's seat, in either
    // window).
    if (f) {
      if (!state.replay) odometer.current += (Math.abs(f.speed) * dt) / 1000
      if (mode === 'driver' || (state.pip.on && state.pip.inset.mode === 'driver')) {
        const r = reading.current
        r.on = keyOn
        r.speed = Math.abs(f.speedKmh)
        r.rpm = f.rpm
        r.gear = String(f.gear)
        r.fuel = Math.max(0, AT_REST.fuel - f.fuelUsed / PETROL_G_PER_L / TANK_L)
        r.coolant = f.coolant
        r.odometer = odometer.current
        showCluster(r, performance.now() / 1000)
        showInfo(r, performance.now() / 1000)
      }
    }
    if (drawing) glareRef.current?.hide()
    else glareRef.current?.update(lamps, dusk.glare)
    seeGlare(camera, !state.xray)
    copy.allowed = !drawing && !debug.__realParts && (noHover || hoveredId === null)
    const main = copy.allowed && isOutside(mode, state.xray)
    const second = state.pip.on ? copy.allowed && isOutside(state.pip.inset.mode, false) : main
    seeProxy(camera, main)
    const orbits = (main && mode === 'orbit') || (second && state.pip.on && state.pip.inset.mode === 'orbit')
    rig.proxy.update(main || second, main, orbits)
    rig.proxy.sleep(main && second)
    if (copyCasts.current !== main) {
      copyCasts.current = main
      for (const c of casters.current) c.mesh.castShadow = !main && casts(c, state.xray)
    }
  })

  return pip ? <PictureInPicture root={root} main={context} inside={inside} copy={copy} /> : null
}
