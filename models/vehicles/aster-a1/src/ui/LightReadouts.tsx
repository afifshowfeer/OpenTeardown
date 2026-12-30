import { useState } from 'react'
import { newOutput, unpackLamps } from '../sim/lights.ts'
import { useLights } from '../sim/lightStore.ts'
import { fuseLabel, totalAmps, VOLTS, wiring, type WireRow } from '../sim/lightWiring.ts'

const lamps = newOutput()
const COLOURS = { white: '#eaf3ff', amber: '#ffa41f', red: '#ff3b2a', warm: '#ffd9a0' }

// The diagram's columns, in its own units.
const X = { battery: 5, fuse: 18, key: 58, control: 88, lamp: 176, end: 296 }
const ROW = 36
const TOP = 34

/** One path from the battery to its lamps: live as far as the first gap. Press the fuse to pull it. */
function Path({ row, y, out, chosen, choose, pull }: { row: WireRow; y: number; out: boolean; chosen: boolean; choose: () => void; pull: () => void }) {
  const fed = !out
  const keyed = fed && row.key !== false
  const through = keyed && row.closed
  const look = (powered: boolean) => (powered ? (row.lit ? 'live' : 'fed') : '')
  const wire = (from: number, to: number, powered: boolean) => <line x1={from} y1={y} x2={to} y2={y} className={`wire ${look(powered)}`} />
  /** A contact: closed flat, or its arm lifted. */
  const contact = (x: number, closed: boolean, powered: boolean) => (
    <g className={`contact ${look(powered)}`}>
      <circle cx={x} cy={y} r={1.8} />
      <circle cx={x + 14} cy={y} r={1.8} />
      <line x1={x} y1={y} x2={x + 13.5} y2={closed ? y : y - 6} />
    </g>
  )
  return (
    <g className={chosen ? 'path chosen' : 'path'} onClick={choose}>
      <rect x={X.battery + 3} y={y - 17} width={X.end - X.battery - 3} height={ROW - 1} className="back" />
      {wire(X.battery, X.fuse, true)}
      <g className={out ? 'fuse out' : 'fuse'} role="button" tabIndex={0} aria-label={`${out ? 'Put back' : 'Pull'} fuse ${fuseLabel(row.fuse)}`}
        onClick={(e) => { e.stopPropagation(); pull() }} onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          // Not the view's brake as well, nor a page down.
          e.preventDefault()
          e.stopPropagation()
          pull()
        }}>
        <title>{fuseLabel(row.fuse)}</title>
        <rect x={X.fuse} y={y - 8.5 - (out ? 6 : 0)} width={28} height={17} rx={3} />
        <text x={X.fuse + 14} y={y + 3.6 - (out ? 6 : 0)} className="label dark">{row.fuse}</text>
      </g>
      {wire(X.fuse + 28, X.key, fed)}
      {row.key === null ? wire(X.key, X.key + 14, fed) : contact(X.key, row.key, fed)}
      {wire(X.key + 14, X.control, keyed)}
      {contact(X.control, row.closed, keyed)}
      {wire(X.control + 14, X.lamp, through)}
      <circle cx={X.lamp + 6} cy={y} r={6.5} className="bulb"
        style={row.lit ? { fill: COLOURS[row.colour], filter: `drop-shadow(0 0 4px ${COLOURS[row.colour]})` } : undefined} />
      <text x={X.control - 10} y={y + 16} className="label start tiny">{row.control}</text>
      <text x={X.lamp + 18} y={y - 2} className="label start name">{row.lamps.split(',')[0]}</text>
      <text x={X.lamp + 18} y={y + 11} className="label start tiny">{row.lit ? `${row.amps.toFixed(1)} A` : row.wanted && out ? 'fuse out' : 'no current'}</text>
    </g>
  )
}

/** The wiring with its live paths, and why each lamp is on (or, for the one picked, off). */
export default function LightReadouts() {
  const s = useLights()
  const [picked, setPicked] = useState<string | null>(null)
  const o = unpackLamps(s.lights.bits, lamps)
  const rows = wiring(s, o)
  const height = TOP + rows.length * ROW
  const on = rows.filter((r) => r.wanted)
  const about = rows.find((r) => r.id === picked)
  return (
    <div className="drive-readouts">
      <h2>Lights</h2>
      <p className="muted">
        Every lamp has its own path from the battery: a fuse, then a switch or a relay. Work the switches and see which paths close.
      </p>
      <svg className="light-diagram" viewBox={`0 0 ${X.end} ${height}`} role="group"
        aria-label={`Wiring: ${on.length ? `switched on: ${on.map((r) => r.lamps).join('; ')}` : 'nothing is on'}`}>
        <text x={X.battery - 2} y={12} className="label start value">Battery, {VOLTS} V: {totalAmps(rows).toFixed(1)} A to the lamps</text>
        {([['fuse', X.fuse + 14], ['key', X.key + 7], ['switch', X.control + 7], ['lamps', X.lamp + 6]] as const).map(([text, x]) => (
          <text key={text} x={x} y={26} className="label tiny">{text}</text>
        ))}
        {rows.map((row, i) => (
          <Path key={row.id} row={row} y={TOP + i * ROW + 15} out={s.pulled.includes(row.fuse)} chosen={picked === row.id}
            choose={() => setPicked(picked === row.id ? null : row.id)} pull={() => s.pull(row.fuse, !s.pulled.includes(row.fuse))} />
        ))}
        <line x1={X.battery} y1={TOP - 6} x2={X.battery} y2={height - ROW + 15} className="bus" />
      </svg>
      <p className="muted small">Press a fuse to pull it out, and again to put it back. Press a lamp&apos;s row to ask about it.</p>
      <ul className="light-why">
        {about && !about.wanted && <li className="picked">{about.why}</li>}
        {on.map((r) => <li key={r.id} className={r.id === picked ? 'picked' : undefined}>{r.why}</li>)}
        {!on.length && !about && <li>Nothing is on. The brake lamps, side lamps and hazards would work even so: they do not go through the key.</li>}
      </ul>
      <p className="muted small">
        On the wall ahead, the dipped beam ends in a flat edge 10 cm below the lamps, so it does not dazzle, and rises to the left to light the verge: this car
        drives on the left. Main beam fills in above it. Figures are illustrative: this is a fictional car.
      </p>
    </div>
  )
}
