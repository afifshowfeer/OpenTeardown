import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { WHEEL_LOCK } from './steerMath.ts'

/**
 * How fast the wheel winds back to the middle when let go, degrees a second, as the car's caster would: fully from
 * 20 km/h, slower below, and only a fifth as fast at a standstill, so a thumb can leave it for the clutch at a
 * junction and find it still turned.
 */
const RETURN = 720
const returnRate = (kmh: number) => RETURN * Math.max(0.2, Math.min(1, Math.abs(kmh) / 20))

/**
 * A steering wheel turned with a finger (TEST_DRIVE 7): grab it anywhere and turn it round its middle, as far as a
 * real one, 450° each way (900° lock to lock), and it goes to the car one to one. Let go and it winds back to the
 * middle. `value` (−1 full right to 1 full left) is shown while it is not held (the keys or a pad steering). `lock`: its turn
 * from lock to lock, degrees, where the vehicle's is not the 900° of a car. A meter, not a slider: it winds back, and the drive's own
 * keys steer.
 */
export default function SteeringWheel({ value, onChange, speedKmh = 20, lock = WHEEL_LOCK }: {
  value: number
  /** The car's speed, for how fast the wheel winds back. */
  speedKmh?: number
  lock?: number
  /** The wheel's position while held or winding back, −1 to 1; null once it is back in the middle and let go. */
  onChange: (value: number | null) => void
}) {
  const HALF = lock / 2
  // Degrees, clockwise positive (to the right), while held or winding back; null otherwise.
  const [turn, setTurn] = useState<number | null>(null)
  const held = useRef<{ id: number; last: number } | null>(null)
  const turnRef = useRef(0)
  const back = useRef(0)
  const speed = useRef(speedKmh)
  speed.current = speedKmh

  const set = (deg: number | null) => {
    turnRef.current = deg ?? 0
    setTurn(deg)
    onChange(deg === null ? null : -deg / HALF)
  }
  const pointerAngle = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return (Math.atan2(e.clientY - (box.top + box.height / 2), e.clientX - (box.left + box.width / 2)) * 180) / Math.PI
  }

  useEffect(() => () => cancelAnimationFrame(back.current), [])

  const windBack = () => {
    let then = performance.now()
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - then) / 1000)
      then = now
      const t = turnRef.current
      const rate = returnRate(speed.current) * dt
      const next = Math.abs(t) <= rate ? 0 : t - Math.sign(t) * rate
      if (next === 0) return set(null)
      set(next)
      back.current = requestAnimationFrame(step)
    }
    back.current = requestAnimationFrame(step)
  }

  const shown = turn ?? -value * HALF
  const words = Math.abs(shown) < 3 ? 'straight' : `${Math.round(Math.abs(shown))}° ${shown > 0 ? 'right' : 'left'}`
  return (
    <div className="td-wheel">
      <svg
        viewBox="-50 -50 100 100"
        role="meter"
        aria-label={`Steering wheel: turn it with a finger, ${HALF}° each way`}
        aria-valuemin={-HALF}
        aria-valuemax={HALF}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={words}
        onPointerDown={(e) => {
          if (held.current) return
          cancelAnimationFrame(back.current)
          e.currentTarget.setPointerCapture(e.pointerId)
          held.current = { id: e.pointerId, last: pointerAngle(e) }
          set(turnRef.current)
        }}
        onPointerMove={(e) => {
          const h = held.current
          if (!h || h.id !== e.pointerId) return
          const a = pointerAngle(e)
          let d = a - h.last
          if (d > 180) d -= 360
          if (d < -180) d += 360
          h.last = a
          set(Math.max(-HALF, Math.min(HALF, turnRef.current + d)))
        }}
        onLostPointerCapture={(e) => {
          if (held.current?.id !== e.pointerId) return
          held.current = null
          windBack()
        }}
      >
        <g style={{ transform: `rotate(${shown}deg)` }}>
          <circle className="rim" r="42" />
          <path className="spoke" d="M -40 4 L -12 8 M 40 4 L 12 8 M 0 14 L 0 40" />
          <circle className="hub" r="13" />
          <rect className="mark" x="-3" y="-47" width="6" height="9" rx="2" />
        </g>
      </svg>
      <span className="td-wheel-angle">{words}</span>
    </div>
  )
}
