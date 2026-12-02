import { useSteer, type SteerReadout } from '../sim/steerStore.ts'

const WHEELBASE = 2.55
const TRACK = 1.53
const PX = 17 // pixels per metre in the plan view

/** Plan view: the car from above, front at the top, with each front hub's axis drawn to the rear axle line. */
function PlanView({ r }: { r: SteerReadout }) {
  const cx = 150
  const front = 40
  const rear = front + WHEELBASE * PX
  const half = (TRACK / 2) * PX
  // The car's left (+X) is on the left of the picture.
  const wheels = [
    { x: cx - half, y: front, angle: r.left },
    { x: cx + half, y: front, angle: r.right },
    { x: cx - half, y: rear, angle: 0 },
    { x: cx + half, y: rear, angle: 0 },
  ]
  const centres = wheels.slice(0, 2).flatMap(({ x, y, angle }) => {
    if (Math.abs(angle) < 0.5) return []
    const reach = (WHEELBASE * PX) / Math.tan((angle * Math.PI) / 180)
    return [{ from: [x, y], to: [x - reach, rear] }]
  })
  return (
    <svg className="plan" viewBox="0 0 300 120" role="img" aria-label="The car from above, showing where the front wheels point">
      <line x1={0} y1={rear} x2={300} y2={rear} className="axle" />
      <rect x={cx - half - 6} y={front - 18} width={2 * half + 12} height={WHEELBASE * PX + 34} rx={8} className="body" />
      {centres.map(({ from, to }, i) => (
        <g key={i}>
          <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} className="ray" />
          <circle cx={to[0]} cy={to[1]} r={2.5} className="centre" />
        </g>
      ))}
      {wheels.map(({ x, y, angle }, i) => (
        <rect key={i} x={x - 2.5} y={y - 6} width={5} height={12} rx={1.5} className={i < 2 ? 'wheel front' : 'wheel'}
          transform={`rotate(${-angle} ${x} ${y})`} />
      ))}
      <text x={cx} y={front - 22} className="label">front</text>
    </svg>
  )
}

function explain(r: SteerReadout) {
  const turning = Math.abs(r.wheel) > 2
  if (!turning) {
    return 'Wheels straight. Turn the steering wheel: the column and the two jointed shafts turn the pinion, and its teeth slide the rack sideways.'
  }
  const way = r.wheel > 0 ? 'left' : 'right'
  const [inner, outer] = r.wheel > 0 ? [r.left, r.right] : [-r.right, -r.left]
  const parts = [
    `Turning ${way}: ${Math.abs(r.wheel).toFixed(0)}° at the steering wheel has wound the pinion round and moved the rack ${Math.abs(r.rack).toFixed(0)} mm towards the car's ${r.rack < 0 ? 'right' : 'left'}.`,
    `The tie rods push and pull the steering arms, so each knuckle swings about its kingpin.`,
    `The inner wheel is at ${Math.abs(inner).toFixed(1)}° and the outer at ${Math.abs(outer).toFixed(1)}°: the inner wheel runs on a smaller circle, so it has to turn more. That is Ackermann geometry; the lines through the hubs meet close to the rear axle.`,
  ]
  if (Math.abs(Math.abs(r.wheel) - r.maxDegrees) < 2) parts.push('Full lock: the rack has reached the end of its travel.')
  return parts.join(' ')
}

/** Numbers, a plan view and an explanation for the steering view. */
export default function SteerReadouts() {
  const r = useSteer((s) => s.readout)
  const average = (Math.abs(r.left) + Math.abs(r.right)) / 2
  const rows = [
    ['Steering wheel', `${Math.abs(r.wheel).toFixed(0)}° ${r.wheel > 0.5 ? 'left' : r.wheel < -0.5 ? 'right' : ''}`],
    ['Turns of the wheel', `${(Math.abs(r.wheel) / 360).toFixed(2)} of ${(r.maxDegrees / 360).toFixed(1)}`],
    ['Rack travel', `${Math.abs(r.rack).toFixed(1)} mm`],
    ['Left road wheel', `${r.left.toFixed(1)}°`],
    ['Right road wheel', `${r.right.toFixed(1)}°`],
    ['Inner minus outer', `${Math.abs(Math.abs(r.left) - Math.abs(r.right)).toFixed(1)}°`],
    ['Steering ratio', average > 0.5 ? `${(Math.abs(r.wheel) / average).toFixed(1)} : 1` : '–'],
    ['Turning circle', Number.isFinite(r.circle) ? `${r.circle.toFixed(1)} m` : 'straight'],
  ]
  return (
    <div className="drive-readouts">
      <h2>Steering</h2>
      <p className="muted">
        Steering wheel to road wheels: column, universal joints, rack and pinion, tie rods and knuckles. Drag the wheel,
        use the slider, or hold <kbd>←</kbd> <kbd>→</kbd>; <kbd>C</kbd> centres it.
      </p>
      <PlanView r={r} />
      <p className="explain">{explain(r)}</p>
      <dl className="shafts">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd><strong>{value}</strong></dd>
          </div>
        ))}
      </dl>
      <p className="muted small">Positive angles point the wheels left. All figures are illustrative: this is a fictional car.</p>
    </div>
  )
}
