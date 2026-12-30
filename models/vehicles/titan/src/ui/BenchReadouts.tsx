import type { BenchReadout } from '../sim/benchStore.ts'
import { airView, drivelineView, gearboxView, suspensionView } from '../sim/viewStores.ts'
import { Driveline, MatchMeter, Wheels } from './DriveReadouts.tsx'
import { gearText, slotName } from '../sim/driveHand.ts'

/**
 * The truck's working views' readouts drawers (TRUCK.md phase 11), ten times a second. The match meter, the driveline's
 * torque diagram and the wheel grids are the test drive's own (DriveReadouts.tsx), drawn from the same readout of the truck.
 */

const r0 = (v: number) => Math.round(v)
const deg = (v: number) => (v * 180 / Math.PI).toFixed(1)

function Loading() {
  return <p className="muted">Starting the truck…</p>
}

export function GearboxReadouts() {
  const r = gearboxView.useStore((s) => s.readout)
  if (!r) return <Loading />
  return (
    <div className="tk-readouts">
      <h2>Gearbox</h2>
      <section>
        <h3>Match meter</h3>
        <MatchMeter r={r.drive} />
        <p className="muted">Gear {gearText(r.gear)} · {r0(r.rpm)} rpm · {r.kmh.toFixed(1)} km/h. The last collar went in at {r0(r.engagedAt)} rpm across its teeth.</p>
      </section>
      <section>
        <h3>Shafts, rpm</h3>
        <table className="tk-table">
          <tbody>
            <tr><th>Engine</th><td>{r0(r.rpm)}</td><th>Input (clutch disc)</th><td>{r0(r.input)}</td></tr>
            <tr><th>Countershaft</th><td>{r0(r.countershaft)}</td><th>Mainshaft</th><td>{r0(r.mainshaft)}</td></tr>
            <tr><th>Output</th><td>{r0(r.output)}</td><th>Clutch pedal</th><td>{Math.round(r.clutch * 100)} %{r.clutchBrake ? ', clutch brake' : ''}</td></tr>
          </tbody>
        </table>
      </section>
      <section>
        <h3>Collars</h3>
        <table className="tk-table">
          <tbody>
            <tr><th>Main box</th><td>{r.engaged ? `in ${slotName(r.main, r.range)}` : 'neutral'}</td><th>Lever</th><td>{r.leverX.toFixed(2)}, {r.leverY.toFixed(2)}</td></tr>
            <tr><th>Splitter</th><td>{r.splitShifting ? 'moving' : r.split ? 'H' : 'L'}</td><th>Range</th><td>{r.rangeShifting ? 'moving' : r.range ? 'high' : 'low'}</td></tr>
          </tbody>
        </table>
        <p className="muted">The main box has no synchronisers of its own (at Realistic the matching is done for you): its collar goes in only when the speeds across its teeth nearly match (within {r.drive.window} rpm). The splitter and range shift by air when they can.</p>
      </section>
    </div>
  )
}

export function DrivelineReadouts() {
  const r = drivelineView.useStore((s) => s.readout)
  if (!r) return <Loading />
  return (
    <div className="tk-readouts">
      <h2>Driveline</h2>
      <section>
        <h3>Torque through the driveline</h3>
        <Driveline r={r.drive} />
      </section>
      <section>
        <h3>Wheel speeds, rpm</h3>
        <Wheels values={r.wheelRpm} unit="rpm" warn={(v) => Math.abs(v) > 1.3 * median(r.wheelRpm) + 3} />
      </section>
      <section>
        <h3>Pull at each tyre, kN</h3>
        <Wheels values={r.fx} unit="kN" warn={() => false} />
      </section>
      <section>
        <h3>Grip under each wheel</h3>
        <Wheels values={r.grip} unit="grip" warn={(v) => v < 0.5} />
        <p className="muted">Gear {gearText(r.gear)} · {r.kmh.toFixed(1)} km/h · lock switch {r.locks} · front drive {r.frontIn ? 'in (8x8)' : 'out (8x4)'}</p>
      </section>
    </div>
  )
}

export function AirReadouts() {
  const r = airView.useStore((s) => s.readout)
  if (!r) return <Loading />
  const a = r.air
  return (
    <div className="tk-readouts">
      <h2>Air and brakes</h2>
      <section>
        <h3>Air, bar</h3>
        <table className="tk-table">
          <tbody>
            <tr><th>Service, front</th><td>{a.front.toFixed(2)}</td><th>Service, rear</th><td>{a.rear.toFixed(2)}</td></tr>
            <tr><th>Parking</th><td>{a.parking.toFixed(2)}</td><th>Auxiliary</th><td>{a.aux.toFixed(2)}</td></tr>
            <tr><th>Gallery</th><td>{a.gallery.toFixed(2)}</td><th>Compressor</th><td>{!r.running ? 'stopped (engine off)' : a.purging ? 'purging' : a.loaded ? 'pumping' : 'idling'}</td></tr>
          </tbody>
        </table>
        <p className="muted">{a.low ? 'Low air warning: below 5.0 bar. ' : ''}The compressor cuts out at 8.5 bar and in again at 7.2.</p>
      </section>
      <section>
        <h3>Pedal to brakes, bar</h3>
        <table className="tk-table">
          <thead><tr><th></th><td>Front</td><td>Rear</td></tr></thead>
          <tbody>
            {([['Pedal asks for', r.demand], ['Foot valve’s signal', r.signal], ['Relay valve’s pipes', r.line]] as const).map(([n, v]) => (
              <tr key={n}><th>{n}</th><td>{v[0].toFixed(2)}</td><td>{v[1].toFixed(2)}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="muted">The long pipes only carry a signal; each relay valve fills its brakes straight from the tank near them.</p>
      </section>
      <section>
        <h3>Brake chambers, bar</h3>
        <Wheels values={r.chambers} unit="bar" warn={() => false} />
        <p className="muted">Spring brakes {r.springOn ? 'on' : 'off'} · service demand {Math.round(r.service * 100)} %{r.abs ? ' · ABS working' : ''}</p>
      </section>
      <section>
        <h3>Push rods, mm out</h3>
        <Wheels values={r.rods} unit="mm" warn={() => false} />
      </section>
      <section>
        <h3>Spring brake chambers, bar</h3>
        <p className="muted">Axle 3: {r.springs[4].toFixed(1)} and {r.springs[5].toFixed(1)}. Axle 4: {r.springs[6].toFixed(1)} and {r.springs[7].toFixed(1)}. Air holds these brakes off: below 5.5 bar their springs push.</p>
      </section>
      <section>
        <h3>Drums, °C</h3>
        <Wheels values={r.drums} unit="°C" warn={(v) => v > 300} />
      </section>
    </div>
  )
}

export function SuspensionReadouts() {
  const r = suspensionView.useStore((s) => s.readout)
  if (!r) return <Loading />
  return (
    <div className="tk-readouts">
      <h2>Suspension</h2>
      <section>
        <h3>Wheel loads, kN</h3>
        <Wheels values={r.load} unit="kN" warn={(v) => v < 5} />
      </section>
      <section>
        <h3>Axles</h3>
        <table className="tk-table">
          <tbody>
            <tr><th></th><th>Up, cm</th><th>Roll, °</th></tr>
            {r.heave.map((h, a) => <tr key={a}><th>Axle {a + 1}</th><td>{(h * 100).toFixed(1)}</td><td>{deg(r.roll[a])}</td></tr>)}
          </tbody>
        </table>
        <p className="muted">Frame tilt {deg(r.tilt)}° · {r.kmh.toFixed(1)} km/h · {r.travel.toFixed(0)} m driven</p>
      </section>
    </div>
  )
}

function median(v: number[]) {
  const s = v.map(Math.abs).sort((a, b) => a - b)
  return (s[3] + s[4]) / 2
}

export type { BenchReadout }
