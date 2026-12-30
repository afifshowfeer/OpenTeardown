import { Pill, Select, Slider, useKeys, ViewBar, ViewButton } from '@openteardown/core/controls'
import { steeringView } from '../sim/viewStores.ts'
import { STEERING_LOOKS } from '../scene/benchRoles.ts'
import { LOCK_TURNS } from '../sim/steering.ts'
import { turningCircle } from '../sim/hydraulics.ts'
import { STEERING } from '../spec.ts'
import { actionsFor, CommonSettings, driverOf, FeetStick, Gauges, KeyButton, ParkButton } from './BenchControls.tsx'

/** The Steering view (task 13 phase 5): the handwheel by a slider or A and D, the engine's key, and the oil's pressure and flow. */

const ACTIONS = actionsFor(steeringView, { feet: true, steer: true, key: true, park: true })
const turnsText = (t: number) => (Math.abs(t) < 0.02 ? 'straight' : `${Math.abs(t).toFixed(1)} turns ${t > 0 ? 'left' : 'right'}`)

export function SteeringControls() {
  const s = steeringView.useStore()
  const keys = useKeys('titan-steering', ACTIONS)
  const o = s.readout?.steering
  const steer = (v: number) => { const d = driverOf(steeringView); if (d) d.touch.steer = v }
  // The slider is the hand's wish; the wheel follows as fast as the pump lets it. Left on the slider is left.
  const want = steeringView.bench()?.truck.controls.steer ?? 0
  return (
    <ViewBar looks={{ looks: STEERING_LOOKS, value: s.look, onChange: s.setLook }} keys={keys} aside={[<span key="none" />, <FeetStick key="feet" view={steeringView} />]}
      status={s.note || undefined}
      note="Turn the wheel with the engine running, then stop the engine and try again: without the pump it turns slowly and by arm alone."
      settings={
        <CommonSettings s={s}>
          <Select label="Load" value={s.options.ballast} onChange={(v) => s.setOption('ballast', v)} options={[[0, 'Empty'], [1, 'Half ballast'], [2, 'Full ballast']]} />
        </CommonSettings>
      }>
      <Slider icon="wheel" label="Handwheel" value={-want} min={-1} max={1} step={0.01} show={turnsText(o?.turns ?? 0)} onChange={(v) => steer(-v)}
        hotkeys={[keys.name('left'), keys.name('right')]} width="var(--track, 9rem)" className="tk-steer-slider">
        <ViewButton icon="centre" label="Straighten the wheels" onClick={() => steer(0)} />
      </Slider>
      <Pill label="Engine"><KeyButton view={steeringView} hotkey={keys.name('key')} /><ParkButton view={steeringView} hotkey={keys.name('park')} /></Pill>
      <Pill label="Oil" className="vb-gauges">
        <span title="Oil pressure from the pump"><strong>{Math.round(o?.pressure ?? 0)}</strong> bar</span>
        <span title="Oil flow from the pump"><strong>{(o?.flow ?? 0).toFixed(1)}</strong> l/min</span>
      </Pill>
      <Gauges view={steeringView} />
    </ViewBar>
  )
}

export function SteeringReadouts() {
  const r = steeringView.useStore((s) => s.readout)
  if (!r) return <p className="muted">Starting the truck…</p>
  const o = r.steering
  const deg = (v: number) => `${Math.abs(v * 180 / Math.PI).toFixed(1)}°`
  const circle = turningCircle(o.share)
  return (
    <div className="tk-readouts">
      <h2>Steering</h2>
      <section>
        <h3>Handwheel</h3>
        <table className="tk-table">
          <tbody>
            <tr><th>Turned</th><td>{turnsText(o.turns)}</td><th>Speed</th><td>{Math.abs(o.rate).toFixed(2)} turns/s</td></tr>
            <tr><th>Full lock</th><td>{LOCK_TURNS} turns</td><th>Hands’ force</th><td>{Math.round(o.hands)} N</td></tr>
          </tbody>
        </table>
      </section>
      <section>
        <h3>Wheels, turned from straight</h3>
        <table className="tk-table">
          <thead><tr><th></th><td>Left</td><td>Right</td></tr></thead>
          <tbody>
            {[0, 1].map((a) => <tr key={a}><th>Axle {a + 1}</th><td>{deg(o.angles[2 * a])}</td><td>{deg(o.angles[2 * a + 1])}</td></tr>)}
          </tbody>
        </table>
        <p className="muted">{Number.isFinite(circle) ? `Turning circle ${circle.toFixed(1)} m between kerbs. ` : ''}The inner wheel turns more, and axle 2 less than axle 1: all four aim at one centre level with the bogie.</p>
      </section>
      <section>
        <h3>Power steering</h3>
        <table className="tk-table">
          <tbody>
            <tr><th>Pressure</th><td>{Math.round(o.pressure)} bar</td><th>Relief valve</th><td>{STEERING.hydraulics.relief} bar</td></tr>
            <tr><th>Pump’s flow</th><td>{o.flow.toFixed(1)} l/min</td><th>Into the piston</th><td>{o.taken.toFixed(1)} l/min</td></tr>
            <tr><th>Tyres ask</th><td>{(o.load / 1000).toFixed(2)} kN·m</td><th>Oil gives</th><td>{Math.round(o.help * 100)} %</td></tr>
          </tbody>
        </table>
        <p className="muted">{r.running ? 'The engine turns the pump. What the piston does not take goes back to the reservoir.' : 'The engine is off: no pump, no help. The driver moves the oil by hand.'}</p>
      </section>
    </div>
  )
}
