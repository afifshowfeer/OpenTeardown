import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Quaternion, Vector3, type Object3D, type PerspectiveCamera } from 'three'
import { frameStep, useStore } from '@openteardown/core'
import type { RigProps } from '@openteardown/core/views'
import { buzzOnce, engineBeat, stopEngineBeat } from '@openteardown/drive/ui/haptics.ts'
import { currentDriver, currentGround, currentSounds, currentTruck, openFromUrl, tick, useDrive } from '../sim/driveStore.ts'
import { poseQuaternion } from '../sim/pose.ts'
import { pollPad } from '../ui/driveActions.ts'
import { useTouchPrefs } from '../ui/touchPrefs.ts'
import { TruckGlare } from './truckGlare.ts'
import { truckBody, truckNight, truckShown } from './truckNight.ts'
import { TruckPoser } from './truckPose.ts'
import { CabTouch, REACH } from './cabTouch.ts'
import { chaseLag, placeCamera } from './driveCameras.ts'
import { useEar, useTruckSound } from './useTruckSound.ts'

/**
 * The truck's test drive in the 3D view (TRUCK.md phase 9). Each frame, before the island is drawn (World reads the
 * truck's place in its own frame callback): the pad is read, the drive runs (driveStore.ts `tick`), the model is posed
 * from the truck (truckPose.ts) with the frame's pitch and roll on the pose (the island turns under it for the heading),
 * and the camera is placed (driveCameras.ts), then the sound is set from the truck and the camera's place (truckSound.ts).
 * Dragging on the 3D view looks round; the wheel, or two fingers, zoom; in the driver's seat a tap works the switch under it.
 *
 * The truck's own copy of the car's test drive pattern (shared at the join, TRUCK.md phase 5 and section 8).
 */
export default function TruckRig({ root, pose }: RigProps) {
  const active = useDrive((s) => s.active)
  const mode = useDrive((s) => s.camera.mode)
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  // Made in an effect (undone on close, and by StrictMode's second run): it swaps the lamps' materials for its own.
  const [poser, setPoser] = useState<TruckPoser | null>(null)
  const lastTime = useRef(NaN)
  const glare = useRef<TruckGlare | null>(null)
  const sound = useTruckSound(active)
  const placeEar = useEar()
  // The parts the viewer places itself (their `home`), for the frame guard below.
  const placed = useMemo(() => {
    const list: Object3D[] = []
    root.traverse((o) => { if (o.userData.home) list.push(o) })
    return list
  }, [root])

  // `?model=titan&drive=<place>` opens the test drive at once (scripted pictures and drives).
  useEffect(() => {
    openFromUrl(location.search)
    Object.assign((globalThis as { __truckDrive?: object }).__truckDrive ?? {}, { touchPrefs: useTouchPrefs })
  }, [])

  useEffect(() => {
    if (!active) return
    const p = new TruckPoser(root)
    // The truck's model where a script can see it (the drive scripts' checks): the dev server only.
    if (import.meta.env.DEV) (globalThis as { __truckRoot?: unknown }).__truckRoot = root
    setPoser(p)
    const g = (glare.current = new TruckGlare(root, pose))
    Object.assign(truckShown, { root, pose })
    chaseLag.heading = NaN
    chaseLag.yaw = 0
    return () => {
      setPoser(null)
      Object.assign(truckShown, { root: null, pose: null })
      glare.current = null
      g.dispose()
      p.dispose()
      pose.quaternion.identity()
      pose.position.set(0, 0, 0)
    }
  }, [active, root, pose])

  // The system cameras see through the casings (the cab, the gearbox's case): the view's x-ray.
  useEffect(() => {
    if (!active) return
    useDrive.setState({ xray: mode === 'gearbox' || mode === 'engine' || mode === 'under' })
  }, [active, mode])

  // In the driver's seat the pointer is the driver's hand (cabTouch.ts): the viewer's own naming and lighting of parts rests.
  const setEvents = useThree((s) => s.setEvents)
  useEffect(() => {
    if (!active || mode !== 'cab') return
    setEvents({ enabled: false })
    useStore.getState().hover(null)
    return () => setEvents({ enabled: true })
  }, [active, mode, setEvents])

  // Looking round: a drag on the 3D view turns the camera; the wheel (or a pinch's zoom) moves it in and out.
  useEffect(() => {
    if (!active) return
    const el = gl.domElement
    const fingers = new Map<number, { x: number; y: number }>()
    let apart = 0
    // In the driver's seat a tap or click that did not look round works the switch under it (cabTouch.ts).
    const switches = new CabTouch(root)
    const press = { id: -1, moved: 0, at: 0 }
    const under = (e: PointerEvent) => {
      const s = useDrive.getState()
      if (s.camera.mode !== 'cab' || s.replay || s.menu) return null
      const box = el.getBoundingClientRect()
      return switches.near(e.clientX - box.left, e.clientY - box.top, box.width, box.height, camera, e.pointerType === 'mouse' ? REACH.mouse : REACH.touch)
    }
    const point = (label: string) => {
      if (el.title === label) return
      el.title = label
      el.style.cursor = label ? 'pointer' : ''
    }
    const hover = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !e.buttons) point(under(e)?.label ?? '')
    }
    const spread = () => {
      const [a, b] = [...fingers.values()]
      return Math.hypot(a.x - b.x, a.y - b.y)
    }
    const zoomBy = (k: number) => useDrive.getState().setCamera({ zoom: Math.max(0.4, Math.min(2.5, useDrive.getState().camera.zoom * k)) })
    const down = (e: PointerEvent) => {
      if (fingers.size >= 2) return
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (fingers.size === 2) apart = spread()
      Object.assign(press, { id: fingers.size === 1 && e.button === 0 ? e.pointerId : -1, moved: 0, at: e.timeStamp })
    }
    const move = (e: PointerEvent) => {
      const f = fingers.get(e.pointerId)
      if (!f) return
      const dx = e.clientX - f.x, dy = e.clientY - f.y
      f.x = e.clientX
      f.y = e.clientY
      if (e.pointerId === press.id) press.moved += Math.abs(dx) + Math.abs(dy)
      if (fingers.size === 2) {
        const now = spread()
        if (now > 10 && apart > 10) zoomBy(apart / now)
        apart = now
        return
      }
      const c = useDrive.getState().camera
      const k = c.mode === 'cab' ? 0.004 : 0.006
      useDrive.getState().setCamera({ yaw: c.yaw - dx * k, pitch: Math.max(-0.6, Math.min(0.9, c.pitch + dy * k * (c.mode === 'cab' ? -1 : 1))) })
    }
    const up = (e: PointerEvent) => {
      fingers.delete(e.pointerId)
      if (e.pointerId !== press.id) return
      press.id = -1
      const what = e.type === 'pointerup' && press.moved < 8 && e.timeStamp - press.at < 500 ? under(e) : null, t = currentTruck()
      if (what && t) useDrive.getState().say(what.work(currentDriver(), t), 2)
    }
    const wheel = (e: WheelEvent) => zoomBy(Math.exp(e.deltaY * 0.001))
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', hover)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: true })
    return () => {
      point('')
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', hover)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
    }
  }, [active, gl, camera, root])

  const scratch = useMemo(() => ({ q: new Float64Array(4), qh: new Float64Array(4), a: new Quaternion(), b: new Quaternion() }), [])

  useFrame((_, delta) => {
    if (!active || !poser) return
    // The viewer eases each part to its place by the frame's time, and the island's frame pacer can hand it one frame that
    // goes back (as it takes the loop over): the part is then left nowhere (NaN) and vanishes for good. Such a part goes
    // home. (The pacer no longer hands such a frame over, and the viewer's easing refuses it: this is the last guard.)
    for (const o of placed) if (!Number.isFinite(o.position.x + o.position.y + o.position.z)) o.position.copy(o.userData.home as Vector3)
    pollPad(delta)
    tick(delta)
    const t = currentTruck()
    if (!t) return
    // The simulated time since the last pose (a replay's seek may go back: nothing spins then).
    const dt = Number.isFinite(lastTime.current) ? Math.max(0, Math.min(0.2, t.time - lastTime.current)) : 0
    lastTime.current = t.time
    // The frame's pitch and roll against its heading: the island is turned for the heading, the model carries the rest.
    const ch = t.chassis
    const { q, qh, a, b } = scratch
    q.set(ch.q)
    poseQuaternion(qh, ch.heading)
    a.set(qh[1], qh[2], qh[3], qh[0]).invert()
    b.set(q[1], q[2], q[3], q[0])
    pose.quaternion.copy(a.multiply(b))
    pose.position.set(0, 0, 0)
    // Its own place alone: the poser works out the parts' when it has put them where they go.
    pose.updateWorldMatrix(false, false)
    truckBody.copy(pose.matrixWorld)
    const s = useDrive.getState()
    poser.pose(t, dt, s.ballast)
    placeCamera({ camera, root, pose, poser, state: s.camera, place: s.place, ground: currentGround(), dt: frameStep(delta) })
    glare.current?.update(poser.levels, gl.domElement.height, (camera as PerspectiveCamera).fov, truckNight.amount, ch.guards)
    // What a phone lets the hands feel, not in a replay: a gear grinding or going in, and the engine's beat. Read before the
    // sound, which clears the events it has played.
    const felt = useTouchPrefs.getState(), events = currentSounds()
    const driving = !s.replay && !s.paused && !s.menu
    if (driving && felt.buzz) {
      if (events.knocks > 0) buzzOnce(40)
      else if (events.collarIn > 0) buzzOnce(15)
    }
    if (driving && felt.engineBuzz) engineBeat(t.rpm, t.drive.throttle, s.timeScale)
    else stopEngineBeat()
    const snd = sound.current
    if (snd) {
      placeEar(snd, s.camera.mode === 'cab', camera, root, pose, poser.engine)
      snd.setVolume(s.volume)
      snd.update(t, events, s.timeScale, !s.sound || s.paused || !!s.menu || document.hidden)
    }
  }, -500)

  return null
}
