import { useRef, type PointerEvent } from 'react'

/**
 * A pedal pressed by dragging down it, with the mouse or a finger. It stays where it is left;
 * a double click lets it up, and the scroll wheel moves it a little at a time.
 */
export default function Pedal({ label, hotkey, tone, value, set, onDown, onDoubleClick }: {
  label: string
  hotkey: string
  /** Extra class for the pedal's colour and shape. */
  tone: string
  value: number
  /** Sets the position, 0 (up) to 1 (floored). */
  set: (value: number) => void
  /** Replaces pressing by drag, for a pedal that is clicked down and up. */
  onDown?: () => void
  onDoubleClick?: () => void
}) {
  const track = useRef<HTMLDivElement>(null)
  const fromPointer = (e: PointerEvent) => {
    const box = track.current!.getBoundingClientRect()
    set(Math.max(0, Math.min(1, (e.clientY - box.top) / box.height)))
  }
  return (
    <div className="pedal">
      <div
        ref={track}
        className={`pedal-track ${tone}`}
        role="slider"
        aria-label={`${label} pedal`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        tabIndex={0}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          if (onDown) return onDown()
          e.currentTarget.setPointerCapture(e.pointerId)
          fromPointer(e)
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && fromPointer(e)}
        onDoubleClick={onDoubleClick ?? (() => set(0))}
        onWheel={(e) => set(Math.max(0, Math.min(1, value + (e.deltaY > 0 ? 0.04 : -0.04))))}
        onKeyDown={(e) => {
          const step = e.key === 'PageDown' ? 0.1 : e.key === 'PageUp' ? -0.1 : 0
          if (step) {
            e.preventDefault()
            set(Math.max(0, Math.min(1, value + step)))
          }
        }}
      >
        <div className="pedal-fill" style={{ height: `${value * 100}%` }} />
        <div className="pedal-pad" style={{ top: `${value * 78}%`, rotate: `${value * 14}deg` }} />
      </div>
      <span className="pedal-label">
        {label} <kbd>{hotkey}</kbd>
      </span>
      <span className="pedal-value">{Math.round(value * 100)}%</span>
    </div>
  )
}
