import { useRef, type PointerEvent } from 'react'

/**
 * A pedal for a thumb (the touch layout): press it and it goes down, the higher up the pedal the thumb the further
 * (the top quarter is fully down, the bottom a quarter down), slide to change it, lift to let it go.
 */
export default function TouchPedal({ label, tone, value, onPress, onRelease }: {
  label: string
  tone: 'clutch' | 'brake' | 'throttle'
  value: number
  onPress: (value: number) => void
  onRelease: () => void
}) {
  const id = useRef<number | null>(null)
  const depth = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const fromTop = (e.clientY - box.top) / box.height
    return Math.max(0.25, Math.min(1, 1.25 - fromTop))
  }
  return (
    <div
      className={`td-pedal ${tone}`}
      role="slider"
      aria-label={`${label} pedal: press, higher for more`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      onPointerDown={(e) => {
        if (id.current !== null) return
        id.current = e.pointerId
        e.currentTarget.setPointerCapture(e.pointerId)
        onPress(depth(e))
      }}
      onPointerMove={(e) => e.pointerId === id.current && onPress(depth(e))}
      onLostPointerCapture={(e) => {
        if (e.pointerId !== id.current) return
        id.current = null
        onRelease()
      }}
    >
      <div className="td-pedal-fill" style={{ height: `${value * 100}%` }} />
      <span>{label}</span>
    </div>
  )
}
