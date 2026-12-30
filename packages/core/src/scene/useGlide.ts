import { useCallback, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { frameStep } from '../frameStep.ts'

/** The first step after a rest, s: the frame's own would be the whole rest, however long. */
const FIRST = 1 / 60
const calm = window.matchMedia('(prefers-reduced-motion: reduce)')

/**
 * For what moves until it is there: the parts easing apart or home, the camera on its way to one. With nothing moving the explorer
 * draws no frames (Viewer.tsx `Loop`), so what sets something off calls the function this gives back; `step` then has a frame's time
 * each frame until it says it is there (false). For a visitor who asks for less motion that time is without end, so anything that
 * eases is there at once.
 */
export function useGlide(step: (dt: number) => boolean) {
  const invalidate = useThree((s) => s.invalidate)
  const way = useRef({ on: false, fresh: false })
  useFrame((_, delta) => {
    const w = way.current
    if (!w.on) return
    w.on = step(calm.matches ? Infinity : w.fresh ? FIRST : frameStep(delta))
    w.fresh = false
    if (w.on) invalidate()
  })
  return useCallback(() => {
    const w = way.current
    if (!w.on) Object.assign(w, { on: true, fresh: true })
    invalidate()
  }, [invalidate])
}
