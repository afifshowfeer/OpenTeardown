import { useBrake, type BrakeReadout } from '../sim/brakeStore.ts'
import { pressureColour } from '../sim/brakeView.ts'
import type { AbsMode } from '../sim/braking.ts'

const css = (bar: number) => pressureColour(bar).getStyle()

const ABS_WORDS: Record<AbsMode, string> = { off: 'following the pedal', hold: 'holding', release: 'releasing', reapply: 'building up again' }

/** Wheel positions in the schematic: the car seen from above, front at the top. */
const WHEELS = [
  { id: 'FL', label: 'Front left', x: 252, y: 30, circuit: 'A', axle: 'front' },
  { id: 'FR', label: 'Front right', x: 252, y: 70, circuit: 'B', axle: 'front' },
  { id: 'RL', label: 'Rear left', x: 252, y: 118, circuit: 'B', axle: 'rear' },
  { id: 'RR', label: 'Rear right', x: 252, y: 158, circuit: 'A', axle: 'rear' },
] as const

/**
 * The hydraulic circuit as a diagram: pedal, servo, the two chambers of the master cylinder, the
 * ABS module and the four brakes, each pipe coloured by its pressure.
 */
function Schematic({ r }: { r: BrakeReadout }) {
  const pedalAngle = r.pedal * 22
  const piston = r.pedal * 10
  const absX = 162
  return (
    <svg className="brake-diagram" viewBox="0 0 300 180" role="img"
      aria-label={`Brake circuit: ${r.master.toFixed(0)} bar in the master cylinder, ${r.pressure.front.toFixed(0)} bar at the front brakes, ${r.pressure.rear.toFixed(0)} bar at the rear`}>
      {/* pedal, pivoting at the top */}
      <g transform={`rotate(${-pedalAngle} 18 62)`}>
        <line x1={18} y1={62} x2={18} y2={118} className="lever" />
        <rect x={9} y={114} width={18} height={6} rx={2} className="pad" />
      </g>
      <circle cx={18} cy={62} r={3} className="pin" />
      <line x1={18 + piston * 0.3} y1={76} x2={52 + piston} y2={88} className="lever" />
      {/* servo */}
      <circle cx={62} cy={88} r={18} className="servo" />
      <line x1={58 + piston} y1={72} x2={58 + piston} y2={104} className="lever" />
      <text x={62} y={118} className="label">servo</text>
      {/* master cylinder: rear (primary) chamber A, front (secondary) chamber B */}
      <rect x={84} y={80} width={56} height={16} rx={3} className="body" />
      <rect x={86 + piston} y={81} width={24 - piston / 2} height={14} fill={css(r.master)} />
      <rect x={112 + piston / 2} y={81} width={26 - piston / 2} height={14} fill={css(r.master)} />
      <rect x={84 + piston} y={81} width={3} height={14} className="piston" />
      <rect x={110 + piston / 2} y={81} width={3} height={14} className="piston" />
      <text x={97} y={76} className="label">A</text>
      <text x={125} y={76} className="label">B</text>
      <text x={128} y={110} className="label">master cylinder</text>
      {/* pipes from the two chambers to the ABS module */}
      <path d={`M 98 96 V 128 H ${absX}`} className="pipe" stroke={css(r.master)} />
      <path d={`M 126 80 V 52 H ${absX}`} className="pipe" stroke={css(r.master)} />
      {/* ABS module and the four outlets */}
      <rect x={absX} y={40} width={30} height={100} rx={4} className={r.absActive ? 'abs on' : 'abs'} />
      <text x={absX + 15} y={150} className="label">ABS</text>
      {WHEELS.map((wheel) => {
        const bar = r.pressure[wheel.axle]
        const closed = r.contact[wheel.axle]
        return (
          <g key={wheel.id}>
            <path d={`M ${absX + 30} ${wheel.y} H ${wheel.x - 12}`} className="pipe" stroke={css(bar)} />
            {/* a disc (front) or drum (rear) with the pads or shoes closing on it */}
            <rect x={wheel.x - 3} y={wheel.y - 13} width={6} height={26} rx={wheel.axle === 'front' ? 1 : 3} className="disc" />
            <rect x={wheel.x - 11 + closed * 4} y={wheel.y - 8} width={4} height={16} className="pad" />
            <rect x={wheel.x + 7 - closed * 4} y={wheel.y - 8} width={4} height={16} className="pad" />
            <text x={wheel.x + 16} y={wheel.y - 2} className="label start">{wheel.id}</text>
            <text x={wheel.x + 16} y={wheel.y + 9} className="label start value">{bar.toFixed(0)} bar</text>
            <text x={absX + 33} y={wheel.y - 3} className="label start tiny">{wheel.circuit}</text>
          </g>
        )
      })}
    </svg>
  )
}

function explain(r: BrakeReadout, abs: boolean) {
  const moving = r.speedKmh > 1
  if (r.absActive) {
    const axle = r.abs.front !== 'off' ? 'front' : 'rear'
    return `ABS is working. The ${axle} wheels started to lock (slip over 20 %), so the module closed their inlet valves and opened the outlets, letting fluid out into its accumulator; the pump returns it to the master cylinder. Once the wheels spin back up it builds the pressure again, many times a second. The driver feels this as the pedal pulsing. The tyres stay near their best grip and the car can still be steered.`
  }
  if (moving && r.slip.front > 0.6) {
    return `The front wheels have locked: they have stopped turning while the car slides on. A sliding tyre grips only about two thirds as well as one that is still rolling, and it cannot steer the car.${abs ? '' : ' Turn ABS back on to see it prevent this.'}`
  }
  if (r.stop?.done && !moving && r.pedal > 0.08) {
    return `Stopped from ${r.stop.fromKmh.toFixed(0)} km/h in ${r.stop.distance.toFixed(1)} m. The pressure holds the car still. Let the pedal up and the engine takes it back to speed.`
  }
  if (r.pedal <= 0.08) {
    if (r.pedalMoving < 0 || r.master > 0.5) return 'Pedal up: return springs push the pistons back, the fluid flows back to the master cylinder, and the master cylinder refills from the reservoir. The pads draw back off the discs.'
    return `Pedal up. The pistons in the master cylinder sit back with the ports to the reservoir open, so the fluid is still and at no pressure. The wheels turn freely${moving ? ', and the engine holds the speed' : ''}. Press the pedal (hold S, drag it, or pick Light, Firm or Emergency).`
  }
  if (r.master < 3) {
    return 'The pushrod has moved the master cylinder pistons past the reservoir ports, closing them. Fluid is pushed down the pipes and the caliper pistons and wheel cylinders move out, but the pressure stays low: nothing is pressing back until the pads and shoes reach the disc and drum. (The gaps are drawn about ten times larger than they really are.)'
  }
  const parts = [
    `Fluid cannot be squeezed, so once the pads touch, more pedal only raises the pressure: ${r.master.toFixed(0)} bar. Your foot gives ${r.foot.toFixed(0)} N; the pedal lever multiplies it about 4 times and the servo adds ${(r.servo / 1000).toFixed(1)} kN more.`,
    `At the front, each caliper piston clamps the disc with ${(r.clamp.front / 1000).toFixed(1)} kN, for ${r.torque.front.toFixed(0)} N·m of brake torque per wheel. The rear gets less pressure (${r.pressure.rear.toFixed(0)} bar), so the rear wheels never lock first.`,
  ]
  if (r.pedalMoving === 0) parts.push('The pedal is still, so the fluid has stopped moving, but the pressure stays.')
  else if (r.pedalMoving < 0) parts.push('The pedal is coming up: fluid flows back and the pressure falls.')
  if (moving) parts.push(`The car is slowing at ${r.decelG.toFixed(2)} g.`)
  return parts.join(' ')
}

/** Numbers, a circuit diagram and an explanation for the brake view. */
export default function BrakeReadouts() {
  const r = useBrake((s) => s.readout)
  const abs = useBrake((s) => s.abs)
  const percent = (x: number) => `${Math.round(Math.max(0, x) * 100)} %`
  const rows: [string, string][] = [
    ['Speed', `${r.speedKmh.toFixed(0)} km/h`],
    ['Wheels front / rear', `${r.wheelRpm.front.toFixed(0)} / ${r.wheelRpm.rear.toFixed(0)} rpm`],
    ['Pedal travel', percent(r.pedal)],
    ['Foot force', `${r.foot.toFixed(0)} N`],
    ['Servo adds', `${(r.servo / 1000).toFixed(2)} kN`],
    ['Master cylinder', `${r.master.toFixed(0)} bar`],
    ['Front / rear brakes', `${r.pressure.front.toFixed(0)} / ${r.pressure.rear.toFixed(0)} bar`],
    ['Torque per wheel F / R', `${r.torque.front.toFixed(0)} / ${r.torque.rear.toFixed(0)} N·m`],
    ['Deceleration', `${r.decelG.toFixed(2)} g`],
    ['Wheel slip F / R', `${percent(r.slip.front)} / ${percent(r.slip.rear)}`],
    ['ABS front', abs ? ABS_WORDS[r.abs.front] : 'switched off'],
    ['ABS rear', abs ? ABS_WORDS[r.abs.rear] : 'switched off'],
    ['Discs / drums heat', `+${r.heat.front.toFixed(0)} / +${r.heat.rear.toFixed(0)} °C`],
    ['Last stop', r.stop?.done ? `${r.stop.fromKmh.toFixed(0)} km/h in ${r.stop.distance.toFixed(1)} m` : r.stop ? `${r.stop.distance.toFixed(1)} m so far` : '–'],
  ]
  return (
    <div className="drive-readouts">
      <h2>Brakes</h2>
      <p className="muted">
        Pedal to wheels: servo, master cylinder, ABS module, pipes, calipers and drums. Hold <kbd>S</kbd> or drag the
        pedal; <kbd>X</kbd> lets it go. The car keeps rolling at the set speed until you brake.
      </p>
      <Schematic r={r} />
      <div className="legend small">
        <span className="swatch" style={{ background: css(0) }} /> no pressure
        <span className="swatch" style={{ background: css(30) }} /> 30 bar
        <span className="swatch" style={{ background: css(100) }} /> 100 bar
        <span className="muted">· white beads move with the fluid</span>
      </div>
      <p className="explain">{explain(r, abs)}</p>
      <dl className="shafts">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd><strong>{value}</strong></dd>
          </div>
        ))}
      </dl>
      <p className="muted small">
        Diagonal split: circuit A feeds front left and rear right, circuit B front right and rear left, so a leak
        in one still leaves a front brake. All figures are illustrative: this is a fictional car.
      </p>
    </div>
  )
}
