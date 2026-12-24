import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Quaternion } from 'three'
import type { RigProps } from '@openteardown/core/views'
import { currentGround, currentTruck, openFromUrl, tick, useDrive } from '../sim/driveStore.ts'
import { poseQuaternion } from '../sim/pose.ts'
import { pollPad } from '../ui/driveActions.ts'
import { TruckPoser } from './truckPose.ts'
import { chaseLag, placeCamera } from './driveCameras.ts'

/**
 * The truck's test drive in the 3D view (TRUCK.md phase 9). Each frame, before the island is drawn (World reads the
 * truck's place in its own frame callback): the pad is read, the drive runs (driveStore.ts `tick`), the model is posed
 * from the truck (truckPose.ts) with the frame's pitch and roll on the pose (the island turns under it for the heading),
 * and the camera is placed (driveCameras.ts). Dragging on the 3D view looks round; the wheel zooms.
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

  // `?model=titan&drive=<place>` opens the test drive at once (scripted pictures and drives).
  useEffect(() => openFromUrl(location.search), [])

  useEffect(() => {
    if (!active) return
    const p = new TruckPoser(root)
    setPoser(p)
    chaseLag.heading = NaN
    chaseLag.yaw = 0
    return () => {
      setPoser(null)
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

  // Looking round: a drag on the 3D view turns the camera; the wheel (or a pinch's zoom) moves it in and out.
  useEffect(() => {
    if (!active) return
    const el = gl.domElement
    let from: { x: number; y: number; id: number } | null = null
    const down = (e: PointerEvent) => {
      if (from) return
      from = { x: e.clientX, y: e.clientY, id: e.pointerId }
    }
    const move = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return
      const dx = e.clientX - from.x, dy = e.clientY - from.y
      from.x = e.clientX
      from.y = e.clientY
      const c = useDrive.getState().camera
      const k = c.mode === 'cab' ? 0.004 : 0.006
      useDrive.getState().setCamera({ yaw: c.yaw - dx * k, pitch: Math.max(-0.6, Math.min(0.9, c.pitch + dy * k * (c.mode === 'cab' ? -1 : 1))) })
    }
    const up = (e: PointerEvent) => {
      if (from && e.pointerId === from.id) from = null
    }
    const wheel = (e: WheelEvent) => {
      const c = useDrive.getState().camera
      useDrive.getState().setCamera({ zoom: Math.max(0.4, Math.min(2.5, c.zoom * Math.exp(e.deltaY * 0.001))) })
    }
    el.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: true })
    return () => {
      el.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
    }
  }, [active, gl])

  const scratch = useMemo(() => ({ q: new Float64Array(4), qh: new Float64Array(4), a: new Quaternion(), b: new Quaternion() }), [])

  useFrame((_, delta) => {
    if (!active || !poser) return
    pollPad()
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
    pose.updateMatrixWorld()
    const s = useDrive.getState()
    poser.pose(t, dt, s.ballast)
    placeCamera({ camera, root, pose, poser, state: s.camera, place: s.place, ground: currentGround(), dt: Math.min(0.1, delta) })
  }, -500)

  return null
}
