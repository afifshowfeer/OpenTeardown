import { useRef, type PointerEvent } from 'react'

type Pedal = 'brake' | 'throttle'

/** How far a pedal goes down at a share of the way up it (0 at the foot, 1 at the top): the top sixth is fully down. */
export function footDepth(up: number) {
  return Math.max(0.08, Math.min(1, up * 1.2))
}

/**
 * Brake and accelerator for the right thumb, side by side in one pad as under a right foot: the thumb presses the one
 * it is on, higher up for more, and rocks across from one to the other without lifting (the other one comes up).
 * The accelerator is the wider, outer one, under the thumb's resting place. Meters, not sliders: they spring back, and the drive's
 * own keys work them.
 */
export default function TouchFoot({ brake, throttle, onChange }: {
  brake: number
  throttle: number
  onChange: (pedal: Pedal, value: number) => void
}) {
  const held = useRef<{ id: number; on: Pedal } | null>(null)

  const press = (e: PointerEvent<HTMLDivElement>) => {
    const h = held.current
    if (!h) return
    const box = e.currentTarget.getBoundingClientRect()
    const on: Pedal = e.clientX < box.left + box.width * 0.42 ? 'brake' : 'throttle'
    if (on !== h.on) onChange(h.on, 0)
    h.on = on
    onChange(on, footDepth((box.bottom - e.clientY) / box.height))
  }

  return (
    <div
      className="td-foot"
      role="group"
      aria-label="Brake (left) and accelerator (right): press higher for more, rock across to change"
      onPointerDown={(e) => {
        if (held.current) return
        e.currentTarget.setPointerCapture(e.pointerId)
        held.current = { id: e.pointerId, on: 'throttle' }
        press(e)
      }}
      onPointerMove={(e) => e.pointerId === held.current?.id && press(e)}
      onLostPointerCapture={(e) => {
        const h = held.current
        if (!h || h.id !== e.pointerId) return
        held.current = null
        onChange('brake', 0)
        onChange('throttle', 0)
      }}
    >
      <div className="td-pedal brake" role="meter" aria-label="Brake" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(brake * 100)}>
        <div className="td-pedal-fill" style={{ height: `${brake * 100}%` }} />
        <span>Brake</span>
      </div>
      <div className="td-pedal throttle" role="meter" aria-label="Accelerator" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(throttle * 100)}>
        <div className="td-pedal-fill" style={{ height: `${throttle * 100}%` }} />
        <span>Accelerate</span>
      </div>
    </div>
  )
}
