import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { frameStep } from '@openteardown/core/frame-step'
import { useStore } from '@openteardown/core/store'
import type { RigProps } from '@openteardown/core/views'
import { cabinOnBench, stepLights, useLights } from '../sim/lightStore.ts'
import { LampGlare, seeGlare } from './lampGlare.ts'
import { CabinPoser } from './pose/cabin.ts'
import { LampPoser } from './pose/lamps.ts'

/**
 * Lights the car's lamps while the lights view is open: their faces and their glare (the garage has the beams), and inside the
 * telltales, the indicator stalk and the hazard button.
 */
export default function LightRig({ root, pose }: RigProps) {
  const camera = useThree((s) => s.camera)
  const active = useLights((s) => s.active)
  const poser = useMemo(() => new LampPoser(root), [root])
  const cabin = useMemo(() => new CabinPoser(root), [root])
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
      cabin.restore()
    }
  }, [active, poser, cabin, root, pose, camera])

  useFrame((_, delta) => {
    const s = useLights.getState()
    if (!s.active) return
    const out = stepLights(frameStep(delta))
    const { drawing } = useStore.getState()
    poser.pose(out, drawing, s.failed)
    cabin.pose(cabinOnBench(), drawing)
    if (drawing) glare.current?.hide()
    else glare.current?.update(out, s.night ? 1.7 : 1, s.failed)
  })

  return null
}
