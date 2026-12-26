import { useEffect, useMemo, useRef } from 'react'
import { Vector3, type Camera, type Object3D } from 'three'
import { TruckSound } from './truckSound.ts'

/**
 * The truck's sound for a view (the test drive, the Engine view): made as the view opens (suspended, so the engine's worklet and
 * the recordings load meanwhile), closed with it. It starts on the first key, touch or click, as browsers allow audio only
 * after one (the car's rule). The listeners capture, so a control that stops its press still starts it; they stay, as iOS
 * suspends audio again after a call and only a press resumes it.
 */
export function useTruckSound(active: boolean) {
  const sound = useRef<TruckSound | null>(null)
  useEffect(() => {
    if (!active || typeof AudioContext === 'undefined') return
    let made: TruckSound
    try {
      made = new TruckSound()
    } catch (e) {
      console.warn('No sound: the browser refused an audio context.', e)
      return
    }
    sound.current = made
    // Where a script can see it (the drive scripts check the engine's worklet loads): the dev server only.
    if (import.meta.env.DEV) (globalThis as { __truckSound?: TruckSound }).__truckSound = made
    const presses = ['keydown', 'pointerdown', 'touchend', 'click'] as const
    const start = () => made.resume()
    presses.forEach((p) => window.addEventListener(p, start, true))
    if ((navigator as { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive ?? true) made.resume()
    return () => {
      presses.forEach((p) => window.removeEventListener(p, start, true))
      made.close()
      sound.current = null
    }
  }, [active])
  return sound
}

/** Tells the sound where the camera listens from: in the cab, or how far from the engine and on which side of the truck. */
export function useEar() {
  return useMemo(() => {
    const from = new Vector3(), axis = new Vector3()
    /** `engine`: the engine's place in `root`; `pose` carries the truck's attitude (left +X, forward +Z). */
    return (sound: TruckSound, cab: boolean, camera: Camera, root: Object3D, pose: Object3D, engine: Vector3) => {
      root.localToWorld(from.copy(engine)).sub(camera.position).negate()
      const d = from.length()
      if (!(d > 0)) return
      const left = axis.set(1, 0, 0).applyQuaternion(pose.quaternion).dot(from) / d
      const ahead = axis.set(0, 0, 1).applyQuaternion(pose.quaternion).dot(from) / d
      // The view's right, against the way from the listener to the engine.
      const across = -axis.setFromMatrixColumn(camera.matrixWorld, 0).dot(from) / d
      sound.setListener(cab, d, left, ahead, across)
    }
  }, [])
}
