import { useEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { Box3, MathUtils, Object3D, PerspectiveCamera, Sphere, Vector3 } from 'three'
import type { OrbitControls } from 'three-stdlib'
import { offsetFor, type Index } from '../data/hierarchy.ts'
import { useStore } from '../store.ts'
import { useActiveView, type HomeView, type WorkingView } from '../views.ts'
import { useGlide } from './useGlide.ts'

/** Higher and further back, to take in the whole car pulled apart. */
const APART_POSITION: [number, number, number] = [6.3, 5.3, 6.3]

const VIEW_DIRECTION = new Vector3(0.45, 0.3, 0.85).normalize()

/** Glides the camera to the focused assembly, then hands control back to the user. */
export default function CameraRig({ index, views, home }: { index: Index; views: WorkingView[]; home: HomeView }) {
  const { scene, camera, size } = useThree()
  const controls = useThree((s) => s.controls) as OrbitControls | null
  const focusId = useStore((s) => s.focusId)
  const exploded = useStore((s) => s.exploded)
  const resetCount = useStore((s) => s.resetCount)
  const insidesShown = useStore((s) => s.insidesShown)
  const { view: working, look } = useActiveView(views)
  const goal = useRef<{ position: Vector3; target: Vector3 } | null>(null)
  /** What the last goal was to show, and from how far; null before the first one. */
  const framed = useRef<{ what: string; distance: number } | null>(null)

  const glide = useGlide((dt) => {
    if (!goal.current || !controls) return false
    const k = 1 - Math.exp(-5 * dt)
    camera.position.lerp(goal.current.position, k)
    controls.target.lerp(goal.current.target, k)
    controls.update()
    if (camera.position.distanceTo(goal.current.position) < 0.005) goal.current = null
    return goal.current !== null
  })

  useEffect(() => {
    if (!controls) return
    glide() // the first goal is set before there are controls
    const stop = () => (goal.current = null)
    controls.addEventListener('start', stop)
    return () => controls.removeEventListener('start', stop)
  }, [controls, glide])

  useEffect(() => {
    const first = !framed.current
    const what = [focusId, exploded, resetCount, insidesShown, working?.id, look].join()
    const aim = (target: Vector3, position: Vector3) => {
      const before = framed.current, distance = position.distanceTo(target)
      framed.current = { what, distance }
      if (before?.what === what && controls) {
        // Only the page's size is another (a phone was turned): the visitor keeps the view they had chosen, from as much nearer or
        // farther as the new picture asks.
        const view = goal.current ?? { target: controls.target, position: camera.position }
        const at = view.target.clone()
        goal.current = { target: at, position: view.position.clone().sub(at).multiplyScalar(distance / before.distance).add(at) }
      } else goal.current = { target, position }
      glide()
    }
    // The view moves the camera itself; the camera is given back by Stage when it closes.
    if (working?.ownsCamera) {
      goal.current = null
      framed.current = { what, distance: 1 }
      return
    }
    if (working) {
      const box = new Box3()
      const { frame, from } = working.looks[look] ?? Object.values(working.looks)[0]
      const wide = working.wide?.includes(look) ?? false
      for (const name of frame) {
        const object = scene.getObjectByName(name)
        if (object) box.union(new Box3().setFromObject(object))
      }
      if (box.isEmpty()) return
      const sphere = box.getBoundingSphere(new Sphere())
      const lens = camera as PerspectiveCamera
      const halfFov = MathUtils.degToRad(lens.fov / 2)
      const narrowest = Math.min(halfFov, Math.atan(Math.tan(halfFov) * (size.width / size.height)))
      // A little lower than centre, so the pedals at the bottom of the view do not cover the wheels.
      const target = sphere.center.clone().add(new Vector3(0, wide ? -0.12 * sphere.radius : 0, 0))
      return aim(target, target.clone().addScaledVector(new Vector3(...from).normalize(), ((wide ? 0.85 : 1.25) * sphere.radius) / Math.sin(narrowest)))
    }
    const focused = focusId ? index.byId.get(focusId) : null
    const node = focused?.meshName ? scene.getObjectByName(focused.meshName) : null
    if (!node) {
      // Narrow screens need to stand further back to fit the whole car.
      const pullBack = Math.max(1, 1.3 / (size.width / size.height))
      const target = new Vector3(...home.target)
      const position = new Vector3(...(exploded ? APART_POSITION : home.position))
        .sub(target).multiplyScalar(pullBack).add(target)
      // A model comes on in its place, not gliding there.
      if (first) camera.position.copy(position)
      return aim(target, position)
    }
    // Frame the assembled bounds of everything in the view, grown by each explode offset.
    // Parts may still be gliding from the previous view, so measure with all of them at home.
    const moving: [Object3D, Vector3][] = []
    scene.traverse((object) => {
      if (!object.userData.home) return
      moving.push([object, object.position.clone()])
      object.position.copy(object.userData.home as Vector3)
    })
    scene.updateMatrixWorld(true)
    const box = new Box3()
    const ids = [
      ...(index.children.get(focusId) ?? []).map((c) => c.id),
      ...(focused?.includes ?? []).map((e) => e.id),
    ]
    // A system that is a part itself (the exhaust) frames its own part as well as what it borrows.
    if (!index.children.get(focusId)?.length && focused?.includes?.length && focusId) ids.push(focusId)
    for (const id of ids) {
      const part = index.byId.get(id)
      const object = part?.meshName ? scene.getObjectByName(part.meshName) : null
      // Covers that move out of the way should not widen the framing.
      if (!object || part?.explode?.whenOpen) continue
      const home = new Box3().setFromObject(object)
      box.union(home)
      const offset = offsetFor(index, focusId, id, exploded)
      if (offset) {
        box.union(home.translate(new Vector3(...offset.direction).normalize().multiplyScalar(offset.distance)))
      }
    }
    if (box.isEmpty()) box.setFromObject(node)
    for (const [object, position] of moving) object.position.copy(position)
    scene.updateMatrixWorld(true)
    const sphere = box.getBoundingSphere(new Sphere())
    const lens = camera as PerspectiveCamera
    const halfFov = MathUtils.degToRad(lens.fov / 2)
    const narrowest = Math.min(halfFov, Math.atan(Math.tan(halfFov) * (size.width / size.height)))
    const distance = (sphere.radius / Math.sin(narrowest)) * 0.95
    const direction = focused?.viewDirection ? new Vector3(...focused.viewDirection).normalize() : VIEW_DIRECTION
    aim(sphere.center.clone(), sphere.center.clone().addScaledVector(direction, distance))
  }, [focusId, exploded, resetCount, insidesShown, working, look, index, scene, camera, home, size.width, size.height, glide])

  return null
}
