import { useEffect, useLayoutEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import { Color, PerspectiveCamera, type Vector3 } from 'three'
import type { Stage as StageMode } from '../views.ts'
import { clearWorld, restoreCamera, restoreRenderer, saveCamera, saveRenderer, type SavedRenderer } from './keep.ts'

/**
 * The explorer's side of a working view's world and camera. Drawn in the canvas before the view's World, so its
 * effects run first: it saves the camera before the World or Rig can touch it, and puts things back when the view
 * closes. `bare`: no background, so the page underneath shows through.
 */
export default function Stage({ stage, drawing, bare }: { stage: StageMode; drawing: boolean; bare: boolean }) {
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const controls = useThree((s) => s.controls) as { target?: Vector3; update?: () => void } | null
  const invalidate = useThree((s) => s.invalidate)

  // Saved before the World's own layout effect sets its look. Both come in one commit once the World's code is loaded (from the second
  // time on): a passive effect would then keep the World's look, and leave the explorer in it.
  const renderer = useRef<SavedRenderer | null>(null)
  useLayoutEffect(() => {
    renderer.current = stage.world ? saveRenderer(gl) : null
  }, [stage.world, gl])

  // The home background, or, while a world is shown, nothing of ours. Passive effects run after every cleanup of
  // the same commit, the World's included, so on leaving the home colour is set last and wins.
  useEffect(() => {
    invalidate()
    if (!stage.world) {
      if (bare) return
      const home = new Color(drawing ? '#dbe4ff' : '#11151b')
      scene.background = home
      // A World may already have set its sky in a layout effect: only take away our own colour.
      return () => {
        if (scene.background === home) scene.background = null
      }
    }
    const saved = renderer.current
    return () => {
      clearWorld(scene)
      if (saved) restoreRenderer(gl, saved)
    }
  }, [stage.world, drawing, bare, scene, gl, invalidate])

  // Layout effects run before the first frame after the view opens, so the camera is saved untouched.
  useLayoutEffect(() => {
    if (!stage.ownsCamera && stage.far === null) return
    const saved = saveCamera(camera, controls?.target)
    if (stage.far !== null && camera instanceof PerspectiveCamera) {
      camera.far = stage.far
      camera.updateProjectionMatrix()
    }
    return () => {
      restoreCamera(camera, saved, stage.ownsCamera, controls?.target)
      if (stage.ownsCamera) controls?.update?.()
    }
  }, [stage.ownsCamera, stage.far, camera, controls])

  return null
}
