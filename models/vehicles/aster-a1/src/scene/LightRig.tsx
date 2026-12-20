import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useStore } from '@openteardown/core/store'
import type { RigProps } from '@openteardown/core/views'
import { stepLights, useLights } from '../sim/lightStore.ts'
import { LampGlare, seeGlare } from './lampGlare.ts'
import { LampPoser } from './pose/lamps.ts'

/** Lights the car's lamps while the lights view is open: their faces and their glare (the garage has the beams). */
export default function LightRig({ root, pose }: RigProps) {
  const camera = useThree((s) => s.camera)
  const active = useLights((s) => s.active)
  const poser = useMemo(() => new LampPoser(root), [root])
  const glare = useRef<LampGlare | null>(null)

  useEffect(() => {
    if (!active) return
    const g = new LampGlare(poser, root, pose)
    glare.current = g
    seeGlare(camera, true)
    return () => {
      g.dispose()
      glare.current = null
      seeGlare(camera, false)
      poser.restore()
    }
  }, [active, poser, root, pose, camera])

  useFrame((_, delta) => {
    const s = useLights.getState()
    if (!s.active) return
    const out = stepLights(Math.min(delta, 0.1))
    const { drawing } = useStore.getState()
    poser.pose(out, drawing, s.failed)
    if (drawing) glare.current?.hide()
    else glare.current?.update(out, s.night ? 1.7 : 1, s.failed)
  })

  return null
}
