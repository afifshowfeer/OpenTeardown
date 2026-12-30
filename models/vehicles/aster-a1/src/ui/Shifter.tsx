import { useState, type PointerEvent } from 'react'
import type { Gear } from '../sim/drivetrain.ts'

const X = [22, 60, 98]
const Y = { top: 20, middle: 52, bottom: 84 }
/** The drawing's height and where it starts, with room for the numbers at the size a phone needs. */
const BOX = { from: -4, height: 112 }

/** The usual five-speed gate: 1-3-5 across the top, 2-4-R across the bottom, neutral between. */
const GATE: { gear: Exclude<Gear, 'N'>; x: number; y: number }[] = [
  { gear: 1, x: X[0], y: Y.top }, { gear: 3, x: X[1], y: Y.top }, { gear: 5, x: X[2], y: Y.top },
  { gear: 2, x: X[0], y: Y.bottom }, { gear: 4, x: X[1], y: Y.bottom }, { gear: 'R', x: X[2], y: Y.bottom },
]

const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v))
const column = (x: number) => X.reduce((best, c) => (Math.abs(c - x) < Math.abs(best - x) ? c : best))

/** Keeps the lever in the slots: free along neutral, and up or down only in a column. */
function inGate(x: number, y: number) {
  if (Math.abs(y - Y.middle) < 12) return { x: clamp(x, X[0], X[2]), y: Y.middle }
  return { x: column(x), y: clamp(y, Y.top, Y.bottom) }
}

/** A gear lever to drag through its gate. Letting go drops it into the nearest gear. */
export default function Shifter({ gear, onSelect, hotkeys }: {
  gear: Gear
  onSelect: (gear: Gear) => void
  /** The keys for gear down and gear up. */
  hotkeys: [string, string]
}) {
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null)
  const knob = drag ?? GATE.find((g) => g.gear === gear) ?? { x: X[1], y: Y.middle }

  const point = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return inGate(((e.clientX - box.left) / box.width) * 120, ((e.clientY - box.top) / box.height) * BOX.height + BOX.from)
  }

  return (
    <div className="pedal">
      <svg
        className="shifter"
        viewBox={`0 ${BOX.from} 120 ${BOX.height}`}
        role="group"
        aria-label={`Gear lever, in ${gear === 'N' ? 'neutral' : gear}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag(point(e))
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && setDrag(point(e))}
        onPointerUp={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const at = point(e)
          const row = at.y < Y.middle - 12 ? Y.top : at.y > Y.middle + 12 ? Y.bottom : Y.middle
          onSelect(GATE.find((g) => g.x === column(at.x) && g.y === row)?.gear ?? 'N')
        }}
        onLostPointerCapture={() => setDrag(null)}
      >
        <path className="slot" d={`M${X[0]} ${Y.top}V${Y.bottom}M${X[1]} ${Y.top}V${Y.bottom}M${X[2]} ${Y.top}V${Y.bottom}M${X[0]} ${Y.middle}H${X[2]}`} />
        {GATE.map((g) => (
          <text key={String(g.gear)} x={g.x} y={g.y === Y.top ? 9 : 105} className={g.gear === gear ? 'current' : ''}>
            {g.gear}
          </text>
        ))}
        <circle className="knob" cx={knob.x} cy={knob.y} r={11} />
      </svg>
      <span className="pedal-label">
        Gear <kbd>{hotkeys[0]}</kbd> <kbd>{hotkeys[1]}</kbd>
      </span>
      <span className="pedal-value">{gear === 'N' ? 'neutral' : gear === 'R' ? 'reverse' : `gear ${gear}`}</span>
    </div>
  )
}
