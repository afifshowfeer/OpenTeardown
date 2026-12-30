import { DEFAULT_SPEC } from '../sim/drivetrain.ts'
import { useDrive, type Readout } from '../sim/driveStore.ts'
import { ratioIn, torquePath } from '../sim/paths.ts'
import { PathList } from './PathList.tsx'

const MAX_RPM = 7000
const RED_RPM = 6400

/** A point on the dial for a value between 0 and max: the scale sweeps 240 degrees. */
function dial(value: number, max: number, radius: number) {
  const a = ((-210 + (240 * Math.min(Math.max(value, 0), max)) / max) * Math.PI) / 180
  return [60 + radius * Math.cos(a), 60 + radius * Math.sin(a)]
}

function arc(from: number, to: number, max: number, radius: number) {
  const [x0, y0] = dial(from, max, radius)
  const [x1, y1] = dial(to, max, radius)
  const large = ((to - from) / max) * 240 > 180 ? 1 : 0
  return `M ${x0} ${y0} A ${radius} ${radius} 0 ${large} 1 ${x1} ${y1}`
}

function Tachometer({ rpm }: { rpm: number }) {
  const [nx, ny] = dial(rpm, MAX_RPM, 44)
  return (
    <svg className="tacho" viewBox="0 0 120 104" role="img" aria-label={`Engine speed ${Math.round(rpm)} rpm`}>
      <path d={arc(0, MAX_RPM, MAX_RPM, 50)} className="scale" />
      <path d={arc(RED_RPM, MAX_RPM, MAX_RPM, 50)} className="red" />
      {Array.from({ length: 8 }, (_, i) => {
        const [x0, y0] = dial(i * 1000, MAX_RPM, 46)
        const [x1, y1] = dial(i * 1000, MAX_RPM, 54)
        const [tx, ty] = dial(i * 1000, MAX_RPM, 36)
        return (
          <g key={i}>
            <line x1={x0} y1={y0} x2={x1} y2={y1} className="tick" />
            <text x={tx} y={ty + 3}>{i}</text>
          </g>
        )
      })}
      <line x1={60} y1={60} x2={nx} y2={ny} className="needle" />
      <circle cx={60} cy={60} r={4} className="hub" />
      <text x={60} y={86} className="big">{Math.round(rpm)}</text>
      <text x={60} y={98}>rpm × 1000 on the scale</text>
    </svg>
  )
}

function Bar({ value, className }: { value: number; className: string }) {
  return (
    <span className={`bar ${className}`}>
      <span style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
    </span>
  )
}

const ORDINAL = ['', 'first', 'second', 'third', 'fourth', 'fifth']

/** What is going on inside the gearbox in the selected gear. */
function gearbox(gear: Readout['gear']) {
  if (gear === 'N') {
    return 'Neutral: every gear pair is always in mesh, so the gears turn, but no synchroniser sleeve has locked a free gear to its shaft. Nothing is passed to the output shaft.'
  }
  if (gear === 'R') {
    return 'Reverse: the reverse idler gear has slid into mesh between the input and output shafts (lit green). The extra gear makes the output shaft, and so the wheels, turn the other way.'
  }
  const sleeve = gear <= 2 ? '1-2' : gear <= 4 ? '3-4' : '5th'
  const shaft = gear <= 2 ? 'output' : 'input'
  return `Gear ${gear}: the fork has pushed the ${sleeve} synchroniser sleeve onto the dog teeth of ${ORDINAL[gear]} gear, locking it to the ${shaft} shaft. That gear pair (lit green) now carries the drive; the other pairs keep turning, but freely.`
}

/** What the brakes are doing, from the pedal's position and the torque that comes of it. */
function brakes(r: Readout) {
  if (r.pedals.brake <= 0.02 || Math.abs(r.speedKmh) <= 0.5) return []
  const torque = Math.round(Math.abs(r.brakeTorque))
  if (torque < 5) return ['Brake pedal in its first travel: the pads and shoes are only just reaching the discs and drums. Press further.']
  const lines = [r.abs
    ? `Brakes on, harder than the tyres can hold: ABS lets the pressure out and in again so the wheels keep turning, at about ${torque} N·m.`
    : `Brakes on: the pads and shoes hold the wheels back with ${torque} N·m, turning the car's movement into heat.`]
  if (r.engine === 'off') lines.push('With the engine off, the servo has only the vacuum it has stored: after a press or two your foot has to push about five times as hard for this.')
  return lines
}

/** A sentence about what the drivetrain is doing right now. */
function explain(r: Readout) {
  if (r.engine === 'off') {
    const start = r.gear === 'N' || r.pedals.clutch > 0.7
      ? 'The engine is stopped. Press Start engine: the starter motor turns the flywheel through its ring gear until the engine fires.'
      : 'The engine is stopped and a gear is engaged. Press the clutch or select neutral before starting.'
    return [start, ...brakes(r), gearbox(r.gear)].join(' ')
  }
  if (r.engine === 'cranking') return 'The starter motor is turning the engine over. The pistons move and the valves open, but it has not fired yet.'
  const lines: string[] = []
  if (r.clutch === 'disengaged') {
    lines.push('Clutch pedal down: the pressure plate has let go of the clutch disc, so the gearbox input shaft is free of the engine. This is when you change gear.')
  } else if (r.clutch === 'slipping') {
    lines.push(`The clutch is slipping: the disc turns at ${Math.round(r.inputRpm)} rpm against the flywheel's ${Math.round(r.rpm)} rpm. Friction passes ${Math.abs(Math.round(r.clutchTorque))} N·m across and turns the difference in speed into heat.`)
  } else if (r.gear === 'N') {
    lines.push('Clutch up: the input shaft spins with the engine.')
  } else {
    const overall = (ratioIn(r.gear)! * DEFAULT_SPEC.finalDrive).toFixed(1)
    lines.push(`Clutch fully engaged in ${r.gear === 'R' ? 'reverse' : `gear ${r.gear}`}: engine and wheels are locked together. The crankshaft turns ${overall} times for each turn of the wheels.`)
  }
  lines.push(gearbox(r.gear))
  lines.push(...brakes(r))
  if (r.rpm > RED_RPM - 100) lines.push('At the rev limiter: the engine cuts fuel to protect itself. Change up.')
  return lines.join(' ')
}

/** Instruments and a running explanation for the drive view. */
export default function DriveReadouts() {
  const r = useDrive((s) => s.readout)
  const slowMotion = useDrive((s) => s.slowMotion)
  return (
    <div className="drive-readouts">
      <h2>Drive</h2>
      <p className="muted">
        Engine, clutch, gearbox and front wheels, working together. To move off: start the engine, click the
        clutch down, put the lever in 1, click the clutch to let it up and push the stick up. <span className="keys-note"><strong>⌨ Keys</strong> below lists the keyboard controls, and lets you change them.</span>
      </p>
      {r.message && <p className="drive-message" role="status">{r.message}</p>}
      <div className="cluster-row">
        <Tachometer rpm={r.rpm} />
        <div className="speed">
          <span className="big">{Math.abs(r.speedKmh).toFixed(0)}</span> km/h
          <span className="gear-now">{r.gear === 'N' ? 'N' : r.gear === 'R' ? 'R' : r.gear}</span>
          <span className={`chip ${r.engine}`}>Engine {r.engine}</span>
          <span className={`chip ${r.clutch}`}>Clutch {r.clutch}</span>
        </div>
      </div>
      <p className="explain">{explain(r)}</p>
      <h3>From the engine to the wheels</h3>
      <p className="path-key muted small" aria-hidden="true">
        <span><i className="speed" />speed</span>
        <span><i className="torque" />torque, the turning force</span>
      </p>
      <PathList label="Speed and torque from the engine to the wheels" path={torquePath(r)} />
      <h3>Heat</h3>
      <dl className="shafts">
        <div>
          <dt>Clutch lining</dt>
          <dd><Bar value={r.clutchHeat} className="clutch" /></dd>
        </div>
        <div>
          <dt>Brake discs</dt>
          <dd><Bar value={r.brakeHeat / 600} className="brake" /> <span className="muted">+{r.brakeHeat.toFixed(0)} °C</span></dd>
        </div>
      </dl>
      <h3>Fuel</h3>
      <dl className="shafts">
        <div>
          <dt>Pump in the tank</dt>
          <dd><strong>{r.pumpOn ? 'running, 3.5 bar' : 'off'}</strong></dd>
        </div>
        <div>
          <dt>Petrol to the engine</dt>
          <dd>
            <strong>{r.fuelFlow.toFixed(2)} g/s</strong> <span className="muted">{((r.fuelFlow * 3600) / 745).toFixed(1)} L/h</span>
          </dd>
        </div>
        <div>
          <dt>In the feed line</dt>
          <dd><strong>{((r.fuelFlow / 745 / (Math.PI * 9)) * 1e6).toFixed(1)} mm/s</strong></dd>
        </div>
      </dl>
      <p className="muted small">
        Petrol goes from the pump in the tank under the rear seat, along the floor and through the filter, up the
        bulkhead to the fuel rail, and the injectors spray it into the inlet ports. The beads move at the petrol's real
        speed (choose <strong>Fuel</strong> to follow it): slow at idle, faster under load.
      </p>
      <p className="muted small">
        The physics runs in real time; the parts are drawn {slowMotion === 1 ? 'at real speed' : `${slowMotion}× slower`} so you can
        follow them. All figures are illustrative: this is a fictional car.
      </p>
    </div>
  )
}
