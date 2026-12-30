import { useRef, type PointerEvent } from 'react'
import { buzzOnce } from './haptics.ts'

/**
 * The clutch for the left thumb, worked the way a left foot works it: put the thumb on it and it is fully down; slide
 * the thumb down and the pedal comes up with it, through the biting point (the band on the pedal) to fully up, and
 * back up again to press it. Lift the thumb and it comes up on its own (`onRelease`, the store's ramp). The pedal's
 * height in pixels is its whole travel, so the bite has most of the pedal to be found in, and a phone that can
 * vibrate gives a short tick as the clutch starts to bite. It springs back, so a screen reader gets a meter and not a slider to set:
 * the drive's own keys work the pedal.
 */
export default function TouchClutch({ value, onChange, onRelease, bite, engagement }: {
  value: number
  onChange: (value: number) => void
  onRelease: () => void
  /** Where the clutch starts to bite and where it is fully up (pedal travel, 1 = down), and its engagement at a travel. */
  bite: { start: number; full: number }
  engagement: (pedal: number) => number
}) {
  const held = useRef<{ id: number; y: number; travel: number; from: number; biting: boolean } | null>(null)

  const set = (v: number) => {
    const h = held.current
    if (!h) return
    const biting = engagement(v) > 0.02
    if (biting && !h.biting) buzzOnce(12)
    h.biting = biting
    onChange(v)
  }

  return (
    <div
      className="td-clutch"
      role="meter"
      aria-label="Clutch: hold to press it down, slide down to let it up through the bite"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      aria-valuetext={`${Math.round(value * 100)}% down`}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (held.current) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const box = e.currentTarget.getBoundingClientRect()
        // The rest of the pedal below the thumb is the travel, but never less than most of the pedal, so a thumb
        // that lands low can still slide off the bottom edge (the pointer is captured) to let it right up.
        held.current = { id: e.pointerId, y: e.clientY, travel: Math.max(box.height * 0.8, box.bottom - e.clientY), from: 1, biting: false }
        set(1)
      }}
      onPointerMove={(e) => {
        const h = held.current
        if (!h || h.id !== e.pointerId) return
        set(Math.max(0, Math.min(1, h.from - (e.clientY - h.y) / h.travel)))
      }}
      onLostPointerCapture={(e) => {
        if (held.current?.id !== e.pointerId) return
        held.current = null
        onRelease()
      }}
    >
      <div className="td-clutch-bite" style={{ bottom: `${bite.full * 100}%`, height: `${(bite.start - bite.full) * 100}%` }}>
        <span>bite</span>
      </div>
      <div className="td-pedal-fill" style={{ height: `${value * 100}%` }} />
      <span className="td-clutch-label">Clutch</span>
      <span className="td-clutch-hint" aria-hidden><span className="td-clutch-hold">hold<br /></span>slide ↓</span>
    </div>
  )
}
