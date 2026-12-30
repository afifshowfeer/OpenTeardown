import { useState, type PointerEvent } from 'react'

/**
 * A joystick worked with the mouse or a finger: push up or down from the middle. It springs back
 * when let go. `value` is what to show when it is not being dragged (keys working the same pedals). As it springs back, a screen
 * reader gets a meter and not a slider to set: the view's own keys do that job.
 */
export default function Stick({ value, onChange, up, down }: {
  /** -1 (full down) to 1 (full up). */
  value: number
  onChange: (value: number) => void
  up: string
  down: string
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const at = drag ?? value
  const move = (next: number | null) => {
    setDrag(next)
    onChange(next ?? 0)
  }
  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    // The knob reaches full travel a little before the edge, so full is easy to hit.
    move(Math.max(-1, Math.min(1, (box.top + box.height / 2 - e.clientY) / (box.height * 0.4))))
  }
  return (
    <div className="pedal">
      <span className="stick-end up">{up}</span>
      <div
        className="stick"
        role="meter"
        aria-label={`${up} and ${down}`}
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 100)}
        aria-valuetext={Math.abs(at) < 0.01 ? 'in the middle' : `${at > 0 ? up : down} ${Math.round(Math.abs(at) * 100)}%`}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          fromPointer(e)
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && fromPointer(e)}
        onLostPointerCapture={() => move(null)}
      >
        <div className="stick-knob" style={{ top: `${50 - at * 38}%` }} />
      </div>
      <span className="stick-end down">{down}</span>
    </div>
  )
}
