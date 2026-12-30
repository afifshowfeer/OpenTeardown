import { MATCH_GRIND, MATCH_WINDOW, useDrive, type Readout } from '../sim/driveStore.ts'
import { Lock, LOCK_NAMES } from '../sim/driveline.ts'
import { gearText } from '../sim/driveHand.ts'

/**
 * The test drive's readouts drawer (TRUCK.md phase 9 step 4): the match meter (the speed across the teeth of the gear the
 * lever heads for, with the clean window), the torque through each propshaft and lock as a diagram of the driveline, the
 * eight wheel loads, the tanks and brake chambers, the drums' temperatures and the driveline's wind-up. Ten times a second.
 */
export default function DriveReadouts() {
  const r = useDrive((s) => s.readout)
  if (!r) return <p className="muted">Loading the truck…</p>
  return (
    <div className="tk-readouts">
      <h2>Test drive</h2>
      <section>
        <h3>Match meter</h3>
        <MatchMeter r={r} />
        <p className="muted">{r.phase ? `Assist: ${r.phase}. ` : ''}Gear {gearText(r.gear)} · {r.rpm} rpm · {r.kmh.toFixed(1)} km/h</p>
      </section>
      <section>
        <h3>Torque through the driveline</h3>
        <Driveline r={r} />
      </section>
      <section>
        <h3>Wheel loads, kN</h3>
        <Wheels values={r.loads} unit="kN" warn={(v) => v < 5} />
      </section>
      <section>
        <h3>Drums, °C</h3>
        <Wheels values={r.drums} unit="°C" warn={(v) => v > 300} />
      </section>
      <section>
        <h3>Air, bar</h3>
        <table className="tk-table">
          <tbody>
            <tr><th>Service, front</th><td>{r.tanks[0].toFixed(1)}</td><th>Service, rear</th><td>{r.tanks[1].toFixed(1)}</td></tr>
            <tr><th>Parking</th><td>{r.tanks[2].toFixed(1)}</td><th>Auxiliary</th><td>{r.tanks[3].toFixed(1)}</td></tr>
          </tbody>
        </table>
        <p className="muted">Brake chambers: {r.chambers.map((c) => c.toFixed(1)).join(' · ')}</p>
      </section>
      <section>
        <h3>Wind-up (each propshaft's twist)</h3>
        <table className="tk-table">
          <tbody>
            {['Gearbox to transfer case', 'Transfer case to axle 2', 'Transfer case to axle 3', 'Axle 2 to axle 1', 'Axle 3 to axle 4'].map((n, i) => (
              <tr key={n}><th>{n}</th><td>{(r.twist[i] * 180 / Math.PI).toFixed(2)}°</td><td>{r.props[i]} N·m</td></tr>
            ))}
          </tbody>
        </table>
        <p className="muted">Boost {r.boost.toFixed(2)} bar · clutch {r.clutchC} °C · fuel used {r.fuel.toFixed(2)} kg</p>
      </section>
    </div>
  )
}

/** The match meter: a needle from −2× to +2× the grinding limit, the clean window in green and the grinding band in amber. */
export function MatchMeter({ r }: { r: Readout }) {
  const span = 2 * MATCH_GRIND
  const x = (v: number) => 50 + (Math.max(-span, Math.min(span, v)) / span) * 48
  const state = Math.abs(r.match) < MATCH_WINDOW ? 'clean' : Math.abs(r.match) < MATCH_GRIND ? 'grind' : 'far'
  return (
    <svg className="tk-matchmeter" viewBox="0 0 100 22" role="img" aria-label={`Speed across the teeth: ${r.match} rpm`}>
      <rect x={x(-MATCH_GRIND)} y="4" width={x(MATCH_GRIND) - x(-MATCH_GRIND)} height="8" className="grind" />
      <rect x={x(-MATCH_WINDOW)} y="4" width={x(MATCH_WINDOW) - x(-MATCH_WINDOW)} height="8" className="clean" />
      <line x1="2" y1="12" x2="98" y2="12" className="axis" />
      <line x1={x(r.match)} y1="1" x2={x(r.match)} y2="15" className={`needle ${state}`} />
      <text x="2" y="21" className="lbl">engine slow</text>
      <text x="98" y="21" className="lbl" textAnchor="end">engine fast</text>
      <text x="50" y="21" className="lbl" textAnchor="middle">{r.match} rpm</text>
    </svg>
  )
}

/**
 * The driveline from above: the gearbox's output into the transfer case, its centre differential splitting to axles 1-2
 * and 3-4, the inter-axle differentials, each axle. Each shaft's line is as thick as its torque; a lock that is in is lit.
 */
export function Driveline({ r }: { r: Readout }) {
  const w = (t: number) => 1 + Math.min(7, Math.abs(t) / 3000)
  const lit = (k: number) => (r.lockLamps & (1 << k)) !== 0
  const axleY = [14, 30, 62, 78]
  return (
    <svg className="tk-driveline" viewBox="0 0 100 92" role="img" aria-label="Torque through each propshaft and lock">
      {/* Axles across. */}
      {axleY.map((y, a) => (
        <g key={a}>
          <line x1="20" y1={y} x2="80" y2={y} className="axle" />
          <rect x="44" y={y - 4} width="12" height="8" rx="2" className={lit(Lock.axle1 + a) ? 'diff lit' : 'diff'} />
          <text x="86" y={y + 2} className="lbl">{a + 1}</text>
          <text x="12" y={y + 2} className="lbl" textAnchor="end">{r.locks[Lock.axle1 + a] ? `${r.locks[Lock.axle1 + a]}` : ''}</text>
        </g>
      ))}
      {/* Propshafts: gearbox → transfer case (main); transfer → axle 2 (front), → axle 3 (rear); axle 2 → 1, axle 3 → 4. */}
      <line x1="50" y1="40" x2="50" y2="46" strokeWidth={w(r.props[0])} className="prop" />
      <line x1="50" y1="46" x2="50" y2="30" strokeWidth={r.frontIn ? w(r.props[1]) : 1} className={r.frontIn ? 'prop' : 'prop off'} />
      <line x1="50" y1="30" x2="50" y2="14" strokeWidth={w(r.props[3])} className={r.frontIn ? 'prop' : 'prop off'} />
      <line x1="50" y1="46" x2="50" y2="62" strokeWidth={w(r.props[2])} className="prop" />
      <line x1="50" y1="62" x2="50" y2="78" strokeWidth={w(r.props[4])} className="prop" />
      <rect x="42" y="42" width="16" height="8" rx="2" className={lit(Lock.centre) ? 'diff lit' : 'diff'} />
      <text x="62" y="48" className="lbl">transfer {r.frontShifting ? '(front drive moving)' : r.frontIn ? '8x8' : '8x4'}</text>
      <circle cx="50" cy="30" r="2.6" className={lit(Lock.interAxleFront) ? 'diff lit' : 'diff'} />
      <circle cx="50" cy="62" r="2.6" className={lit(Lock.interAxleRear) ? 'diff lit' : 'diff'} />
      <text x="50" y="91" className="lbl" textAnchor="middle">
        {r.props.map((p) => `${(p / 1000).toFixed(2)}`).join(' · ')} kN·m
      </text>
      <title>{LOCK_NAMES.map((n, k) => `${n}: ${lit(k) ? `in, ${r.locks[k]} N·m` : 'out'}`).join('\n')}</title>
    </svg>
  )
}

/** Eight wheels from above (axle 1 at the top, left on the left), each with its figure. */
export function Wheels({ values, unit, warn }: { values: number[]; unit: string; warn: (v: number) => boolean }) {
  return (
    <div className="tk-wheels" role="table" aria-label={`Each wheel, ${unit}`}>
      {[0, 1, 2, 3].map((a) => (
        <div key={a} role="row">
          {[0, 1].map((side) => {
            const v = values[2 * a + side]
            return <span key={side} role="cell" className={warn(v) ? 'warn' : ''}>{Number.isFinite(v) ? Math.round(v * 10) / 10 : '–'}</span>
          })}
        </div>
      ))}
    </div>
  )
}
