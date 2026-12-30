import { useState, type PointerEvent } from 'react'

/**
 * A steering pad worked with the mouse or a finger: drag left or right from the middle; it springs back to the
 * middle when let go. `value` is what to show when it is not being dragged (keys steering the same car). A meter, not a slider: it
 * springs back, and the drive's own keys steer.
 */
export default function SteerPad({ value, onChange, hotkeys }: {
  /** −1 (full right) to 1 (full left), as the simulation's steering input. */
  value: number
  /** The new position while dragging, null when let go. */
  onChange: (value: number | null) => void
  hotkeys: [string, string]
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const at = drag ?? value
  const words = Math.abs(at) < 0.02 ? 'straight' : `${Math.round(Math.abs(at) * 100)}% ${at > 0 ? 'left' : 'right'}`
  const move = (next: number | null) => {
    setDrag(next)
    onChange(next)
  }
  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    // Full lock a little before the edge, so it is easy to hit; dragging right steers right (negative).
    move(Math.max(-1, Math.min(1, (box.left + box.width / 2 - e.clientX) / (box.width * 0.4))))
  }
  return (
    <div className="pedal">
      <div
        className="stick steer-pad"
        role="meter"
        aria-label="Steering, drag left or right"
        aria-valuemin={-100}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 100)}
        aria-valuetext={words}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          fromPointer(e)
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && fromPointer(e)}
        onLostPointerCapture={() => move(null)}
      >
        <div className="stick-knob" style={{ top: '50%', left: `${50 - at * 38}%` }} />
      </div>
      <span className="pedal-label">
        Steer <kbd>{hotkeys[0]}</kbd> <kbd>{hotkeys[1]}</kbd>
      </span>
      <span className="pedal-value">{words}</span>
    </div>
  )
}
