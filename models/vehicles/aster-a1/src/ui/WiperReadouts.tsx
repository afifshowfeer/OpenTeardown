import { useWipers, type WiperReadout } from '../sim/wiperStore.ts'
import { INTERVAL, SPEEDS, type P2 } from '../sim/wipers.ts'
import { POSITIONS } from './WiperControls.tsx'

/** The linkage's fixed points, as built (see docs/WIPER_RIG.md). */
const MOTOR: P2 = [-0.16, -0.03]
const DRIVER: P2 = [-0.42, 0]
const PASSENGER: P2 = [0.06, -0.03]
const ARM = 0.11 // arms drawn short, to show their angle

/** Model plane (metres, s across, t up the glass) to diagram pixels. */
const X = (s: number) => 40 + (s + 0.52) * 380
const Y = (t: number) => 92 - t * 380

/**
 * The linkage seen square-on to the glass: motor crank, connecting rod, both spindle levers and the
 * tandem link, live. The arms are drawn short, showing where they point.
 */
function Diagram({ r }: { r: WiperReadout }) {
  // The arms are parked 3° above level and turn with their spindles.
  const arm = (p: P2) => {
    const a = ((3 + r.sweep) * Math.PI) / 180
    return [X(p[0] + ARM * Math.cos(a)), Y(p[1] + ARM * Math.sin(a))]
  }
  const line = (a: P2, b: P2, className: string) => <line x1={X(a[0])} y1={Y(a[1])} x2={X(b[0])} y2={Y(b[1])} className={className} />
  const [dx, dy] = arm(DRIVER)
  const [px, py] = arm(PASSENGER)
  return (
    <svg className="wiper-diagram" viewBox="0 0 300 150" role="img"
      aria-label={`Wiper linkage: the arms are ${r.sweep.toFixed(0)} degrees up from parked`}>
      <text x={150} y={14} className="label">bottom edge of the windscreen</text>
      <line x1={10} y1={Y(0.05)} x2={290} y2={Y(0.05)} className="glass" />
      {/* the arms' direction, drawn short */}
      <line x1={X(DRIVER[0])} y1={Y(DRIVER[1])} x2={dx} y2={dy} className="arm" />
      <line x1={X(PASSENGER[0])} y1={Y(PASSENGER[1])} x2={px} y2={py} className="arm" />
      {/* crank and rods */}
      <circle cx={X(MOTOR[0])} cy={Y(MOTOR[1])} r={0.035 * 380} className="wheel" />
      {line(MOTOR, r.pin, 'crank')}
      {line(r.pin, r.driverEnd, 'rod')}
      {line(DRIVER, r.driverEnd, 'lever')}
      {line(PASSENGER, r.passengerEnd, 'lever')}
      {line(r.driverEnd, r.passengerEnd, 'link')}
      {[MOTOR, DRIVER, PASSENGER].map((p, i) => <circle key={i} cx={X(p[0])} cy={Y(p[1])} r={4} className="fixed" />)}
      {[r.pin, r.driverEnd, r.passengerEnd].map((p, i) => <circle key={i} cx={X(p[0])} cy={Y(p[1])} r={3} className="joint" />)}
      <text x={X(MOTOR[0])} y={Y(MOTOR[1]) + 26} className="label">motor crank</text>
      <text x={X(DRIVER[0])} y={Y(DRIVER[1]) + 18} className="label">driver's spindle</text>
      <text x={X(PASSENGER[0])} y={Y(PASSENGER[1]) + 18} className="label">passenger's spindle</text>
    </svg>
  )
}

function explain(r: WiperReadout) {
  if (r.parking) {
    return 'Switched off mid-wipe, so the motor keeps going: a cam on the worm wheel holds a contact closed until the crank reaches the park position, and only then cuts the power. The blades always stop at the bottom of the glass.'
  }
  if (r.mode === 'off') {
    return 'Off and parked. Move the stalk (or press 1, 2, 3, or W): the motor will turn the crank round and round, and the linkage turns that into the wipers swinging to and fro.'
  }
  const parts = [
    `The motor spins at about ${r.motorRpm.toFixed(0)} rpm. The worm on its shaft turns the worm wheel once for every ${(r.motorRpm / Math.max(r.crankRpm, 1)).toFixed(0)} turns, so the crank goes round ${r.crankRpm.toFixed(0)} times a minute with plenty of torque.`,
    'The crank always turns the same way. The connecting rod pushes and pulls the lever on the driver\'s spindle, which can only rock: a crank-rocker linkage. One turn of the crank is one wipe up and back, about 100°.',
    'The tandem link is exactly as long as the spindles are apart, so it forms a parallelogram and the passenger\'s arm copies the driver\'s.',
  ]
  if (r.pausing) parts.unshift(`Intermittent: parked for ${INTERVAL} s between wipes.`)
  return parts.join(' ')
}

/** Numbers, a linkage diagram and an explanation for the wipers view. */
export default function WiperReadouts() {
  const r = useWipers((s) => s.readout)
  const slowMotion = useWipers((s) => s.slowMotion)
  if (!r) return <div className="drive-readouts"><h2>Wipers</h2></div>
  const position = POSITIONS.find((p) => p.mode === r.mode)!
  const rows: [string, string][] = [
    ['Switch', position.name + (r.parking ? ', parking' : r.pausing ? ', waiting' : '')],
    ['Motor', `${r.motorRpm.toFixed(0)} rpm`],
    ['Crank', `${r.crankRpm.toFixed(0)} rpm`],
    ['Wipes a minute', r.mode === 'off' ? '–' : r.mode === 'int' ? `about ${(60 / (60 / SPEEDS.int + INTERVAL)).toFixed(0)}` : `${SPEEDS[r.mode]}`],
    ['Arms up from parked', `${r.sweep.toFixed(0)}°`],
    ['Wipes so far', `${r.wipes}`],
  ]
  return (
    <div className="drive-readouts">
      <h2>Wipers</h2>
      <p className="muted">
        One motor drives both wipers through a worm gear, a crank and a linkage. Use the switch, keys <kbd>0</kbd>–<kbd>3</kbd>,
        or <kbd>W</kbd>.
      </p>
      <Diagram r={r} />
      <p className="explain">{explain(r)}</p>
      <dl className="shafts">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd><strong>{value}</strong></dd>
          </div>
        ))}
      </dl>
      <p className="muted small">
        Drawn {slowMotion === 1 ? 'at real speed' : `${slowMotion}× slower than real`}. All figures are illustrative: this is
        a fictional car.
      </p>
    </div>
  )
}
