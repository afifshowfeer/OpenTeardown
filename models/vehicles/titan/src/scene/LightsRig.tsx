import { useEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import type { PerspectiveCamera } from 'three'
import type { RigProps } from '@openteardown/core/views'
import { lightsView } from '../sim/viewStores.ts'
import { useBenchRig } from './BenchRig.tsx'
import { TruckGlare } from './truckGlare.ts'
import { truckNight } from './truckNight.ts'

/** The Lights view (task 13 phase 7): the truck standing in a dark yard (scene/LightsYard.tsx), its lamps worked by the driver's switches. */
export function LightsRig({ root, pose }: RigProps) {
  const gl = useThree((s) => s.gl), camera = useThree((s) => s.camera) as PerspectiveCamera
  const glare = useRef<TruckGlare | null>(null)
  const levels = useRef<(() => void) | null>(null)
  const { active, poser } = useBenchRig(lightsView, root, pose, {
    course: false,
    before: () => { truckNight.dark = lightsView.useStore.getState().options.night },
    after: () => levels.current?.(),
  })
  useEffect(() => {
    if (!active || !poser) return
    const g = (glare.current = new TruckGlare(root, pose))
    levels.current = () => g.update(poser.levels, gl.domElement.height, camera.fov, truckNight.dark ? 0.6 : 0.1, lightsView.bench()?.truck.chassis.guards ?? true)
    return () => {
      levels.current = null
      glare.current = null
      g.dispose()
      truckNight.dark = false
    }
  }, [active, poser, root, pose, gl, camera])
  return null
}
