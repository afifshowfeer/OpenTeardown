import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Color, PerspectiveCamera, Vector2, type Material, type Mesh, type Object3D } from 'three'
import { isSystemCamera, useTestDrive } from '../sim/testDriveStore.ts'
import { testDriveRole } from '../sim/testDriveView.ts'
import { seeProxy } from './carProxy.ts'
import { seeGlare } from './lampGlare.ts'
import { exposureFor } from './worldNight.ts'
import { hidesInside, isOutside, LENS, TestDriveCameras, type CameraContext, type InsideParts } from './testDriveCameras.ts'

/**
 * Picture in picture (TEST_DRIVE 5.3): a second viewport of the same scene in the top right corner, through a second
 * camera that follows `pip.inset` (its own chase lag and system camera aims). No second copy of the model: the scene
 * is drawn twice. While mounted it takes over R3F's rendering (a priority-1 frame callback): the main camera first,
 * then the corner.
 *
 * The body is see-through for a system camera and solid for a driving one, whichever window it is in. A driving camera
 * sees the car's cheap copy (carProxy.ts), which is always solid; when it has to draw the real parts instead, the
 * casings' materials are switched to the other state for the corner's draw and back. The shadow map is drawn once a frame, by the
 * main draw.
 */

/** The corner window as shares of the canvas width, and its offsets from the top and right, CSS px. */
export const PIP = { width: 0.32, aspect: 1.6, top: 60, right: 12, border: 2 }
/** On a touch screen it is smaller and higher, clear of the tall pedals, just under the top bar (one row on every phone since 2026-12-22). */
const TOUCH_PIP = { width: 0.24, top: 56, right: 10 }
/** The corner's system cameras look a little above their parts, so the parts sit below the window's bar. */
const PIP_LIFT = -0.05
const TOUCH_NARROW_TOP = 56
const touchQuery = typeof window !== 'undefined' ? window.matchMedia('(hover: none) and (pointer: coarse)') : null
const narrowQuery = typeof window !== 'undefined' ? window.matchMedia('(hover: none) and (pointer: coarse) and (max-width: 920px)') : null

/** Where the corner window is now: share of the width, and offsets from the top and right, CSS px. */
export function pipBox(): { width: number; top: number; right: number } {
  if (!touchQuery?.matches) return PIP
  return { ...TOUCH_PIP, top: narrowQuery?.matches ? TOUCH_NARROW_TOP : TOUCH_PIP.top }
}
const BORDER = new Color('#3d5a7a')
const GHOST = { transparent: true, opacity: 0.14, depthWrite: false }

interface Look { transparent: boolean; opacity: number; depthWrite: boolean }

interface Props {
  root: Object3D
  main: CameraContext
  inside: InsideParts
  /** Whether driving cameras may draw the copy of the car (TestDriveRig decides, every frame). */
  copy: { allowed: boolean }
}

export default function PictureInPicture({ root, main, inside, copy }: Props) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const inset = useMemo(() => new PerspectiveCamera(LENS.fov, PIP.aspect, LENS.near, 20_000), [])
  const cameras = useMemo(() => new TestDriveCameras(root), [root])
  const ctx = useMemo<CameraContext>(() => ({ ...main, camera: inset }), [main, inset])
  // The casings' materials, and how each looks solid (read while the body is drawn solid).
  const casings = useMemo(() => {
    const set = new Set<Material>()
    root.traverse((o) => {
      const m = o as Mesh
      if (m.isMesh && testDriveRole(m) === 'casing') for (const mat of [m.material].flat()) set.add(mat)
    })
    return { materials: [...set], solid: new Map<Material, Look>(), saved: new Map<Material, Look>() }
  }, [root])
  const size = useMemo(() => new Vector2(), [])
  const clear = useMemo(() => new Color(), [])

  useEffect(() => cameras.snap(), [cameras])

  useFrame(() => {
    gl.render(scene, camera)
    const { pip, xray } = useTestDrive.getState()
    gl.getSize(size)
    const box = pipBox()
    const w = Math.round(size.x * box.width)
    const h = Math.round(w / PIP.aspect)
    const x = size.x - box.right - w
    const y = size.y - box.top - h
    if (w < 40 || y < 0) return

    ctx.heading = main.heading
    ctx.speed = main.speed
    ctx.dt = main.dt
    const p = camera as PerspectiveCamera
    inset.far = p.far ?? inset.far
    inset.aspect = w / h
    inset.updateProjectionMatrix()
    cameras.update(pip.inset, ctx, PIP_LIFT)
    inset.updateMatrixWorld()

    // The body as the corner's camera wants it.
    if (!xray) {
      for (const m of casings.materials) {
        if (!casings.solid.has(m)) casings.solid.set(m, { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite })
      }
    }
    const want = isSystemCamera(pip.inset.mode)
    const copied = copy.allowed && isOutside(pip.inset.mode, false)
    seeProxy(inset, copied)
    seeGlare(inset, !want)
    const flip = !copied && want !== xray && (want || casings.solid.size > 0)
    inside.set(hidesInside(pip.inset.mode, xray))
    if (flip) {
      for (const m of casings.materials) {
        casings.saved.set(m, { transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite })
        Object.assign(m, want ? GHOST : casings.solid.get(m) ?? GHOST)
      }
    }

    const autoShadow = gl.shadowMap.autoUpdate
    const autoClear = gl.autoClear
    gl.getClearColor(clear)
    const alpha = gl.getClearAlpha()
    gl.shadowMap.autoUpdate = false
    gl.setScissorTest(true)
    // A thin frame, then the corner's picture.
    const b = PIP.border
    gl.setScissor(x - b, y - b, w + 2 * b, h + 2 * b)
    gl.setViewport(x - b, y - b, w + 2 * b, h + 2 * b)
    gl.setClearColor(BORDER, 1)
    gl.clear(true, true, false)
    gl.setClearColor(clear, alpha)
    gl.setScissor(x, y, w, h)
    gl.setViewport(x, y, w, h)
    gl.autoClear = true
    const exposure = gl.toneMappingExposure
    gl.toneMappingExposure = exposureFor(pip.inset.mode)
    gl.render(scene, inset)
    gl.toneMappingExposure = exposure
    gl.setScissorTest(false)
    gl.setViewport(0, 0, size.x, size.y)
    gl.autoClear = autoClear
    gl.shadowMap.autoUpdate = autoShadow

    if (flip) for (const m of casings.materials) Object.assign(m, casings.saved.get(m))
    inside.set(hidesInside(useTestDrive.getState().camera.mode, xray))
  }, 1)

  return null
}
