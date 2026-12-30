import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Box3, Group, MathUtils, PerspectiveCamera, Sphere, Vector3 } from 'three'
import type { Passing } from '../views.ts'

/**
 * Moves the model, with its shadow, across the studio floor as it takes another's place (Passing): straight across the
 * picture, from its place to just out of sight or the other way. The camera, the floor and the light stay where they are.
 */
export default function Passage({ passing, children }: { passing: Passing | null; children: ReactNode }) {
  const group = useRef<Group>(null)
  const invalidate = useThree((s) => s.invalidate)
  /** Half the model's length, measured as it sets off. */
  const reach = useRef(0)
  useLayoutEffect(() => {
    invalidate()
    const at = group.current!
    if (!passing) return void at.position.set(0, 0, 0)
    const box = new Box3().setFromObject(at)
    reach.current = box.isEmpty() ? 0 : box.getBoundingSphere(new Sphere()).radius
  }, [passing, invalidate])
  useFrame(({ camera, controls, size }) => {
    if (!passing || !group.current) return
    invalidate()
    const away = passing.enter ? passing.side * (1 - passing.progress()) : -passing.side * passing.progress()
    const target = (controls as { target?: Vector3 } | null)?.target ?? new Vector3()
    // The picture's half width where the model's far end is, and the model itself.
    const depth = camera.position.distanceTo(target) + reach.current
    const half = Math.tan(MathUtils.degToRad((camera as PerspectiveCamera).fov / 2)) * (size.width / size.height)
    group.current.position.setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize().multiplyScalar(away * (depth * half + reach.current))
  })
  return <group ref={group}>{children}</group>
}
