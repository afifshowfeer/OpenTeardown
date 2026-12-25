import { useEffect } from 'react'
import { TILT, tiltAngle, tiltSteer } from './steerMath.ts'

/**
 * Tilt steering: the phone held like a steering wheel. Reads the device's motion (gravity in the screen's plane,
 * `tiltAngle`), smooths it, and passes the steering on. It centres itself on the first reading and when
 * `centreTilt` is called. iPhones report gravity the other way round from Android; centring takes that out, as it
 * is a half turn of the same reading.
 */

let angle = 0
let centre: number | null = null
let last = 0

/** Takes the phone's position now as straight ahead. */
export function centreTilt() {
  centre = angle
}

/** iPhones and iPads ask the player first; this must run from a tap. Resolves true if tilt may be read. */
export async function askForTilt(): Promise<boolean> {
  const motion = (globalThis as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent
  if (!motion) return false
  if (typeof motion.requestPermission !== 'function') return true
  try {
    return (await motion.requestPermission()) === 'granted'
  } catch {
    return false
  }
}

const screenAngle = () =>
  screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0

/** While `on`, steers from the phone's tilt: `setTilt` gets −1 (right) to 1 (left), null when it stops. It must stay the same function. */
export function useTilt(on: boolean, reverse: boolean, setTilt: (steer: number | null) => void) {
  useEffect(() => {
    if (!on) return
    centre = null
    last = 0
    const onMotion = (e: DeviceMotionEvent) => {
      const g = e.accelerationIncludingGravity
      if (!g || g.x === null || g.y === null) return
      const now = performance.now()
      const raw = tiltAngle(g.x, g.y, screenAngle())
      if (centre === null) {
        angle = raw
        centre = raw
      } else {
        const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60
        const d = Math.atan2(Math.sin(raw - angle), Math.cos(raw - angle))
        angle += d * Math.min(1, dt * TILT.smooth)
      }
      last = now
      const steer = tiltSteer(angle, centre)
      setTilt(reverse ? -steer : steer)
    }
    setTilt(0)
    window.addEventListener('devicemotion', onMotion)
    return () => {
      window.removeEventListener('devicemotion', onMotion)
      setTilt(null)
    }
  }, [on, reverse, setTilt])
}
