import { Choices, Pill, Select, Toggle, useKeys, ViewBar, ViewButton } from '@openteardown/core/controls'
import { Assist } from '../sim/assists.ts'
import { useDrive } from '../sim/driveStore.ts'
import { engineView } from '../sim/viewStores.ts'
import { ENGINE_LOOKS } from '../scene/benchRoles.ts'
import { gearName } from '../sim/driveHand.ts'
import { ENGINE } from '../spec.ts'
import { actionsFor, CommonSettings, driverOf, FeetStick, Gauges, KeyButton, Lever, LOCK_POSITIONS, ParkButton, TorqueLightToggle } from './BenchControls.tsx'
import type { LeverSource } from './HGate.tsx'
import { Driveline } from './DriveReadouts.tsx'

/**
 * The Engine view (task 13 phase 5): the engine, clutch, gearbox, transfer case, axles and hubs on rollers in one picture, run
 * by the same controls as the drive. The parts that carry torque light up, and it sounds as it does on the road, quietly (scene/BenchRig.tsx).
 */

const ACTIONS = [
  ...actionsFor(engineView, { lever: true, feet: true, locks: true, engineBrake: true, key: true, park: true }),
  { id: 'sound', label: 'Sound on or off', keys: ['KeyM'], press: () => useDrive.getState().setSound(!useDrive.getState().sound) },
]
const STAGES = ['Engine brake off', 'Exhaust brake: a flap in the pipe', 'Exhaust and compression brake on cylinders 1 to 3', 'Exhaust and compression brake on all six']

export function EngineControls() {
  const s = engineView.useStore()
  const keys = useKeys('titan-engine', ACTIONS)
  const r = s.readout
  const sound = useDrive((d) => d.sound)
  const source: LeverSource = { truck: () => engineView.bench()?.truck ?? null, driver: () => driverOf(engineView), assist: s.options.assist }
  return (
    <ViewBar looks={{ looks: ENGINE_LOOKS, value: s.look, onChange: s.setLook }} keys={keys}
      aside={[<Lever key="lever" view={engineView} keys={keys} source={source} />, <FeetStick key="feet" view={engineView} />]}
      status={s.note || undefined}
      note="The truck stands on rollers. Start it, choose a gear and accelerate: the parts that carry the torque light up orange, and blue when the wheels turn the engine. Slow it down 50 times to follow one cylinder through its four strokes, and hear each one fire."
      settings={
        <CommonSettings s={s}>
          <TorqueLightToggle s={s} />
          <Toggle label="Sound" checked={sound} onChange={(on) => useDrive.getState().setSound(on)} />
          <Select label="Help" value={s.options.assist} onChange={(v) => s.setOption('assist', v)}
            options={[[Assist.ultra, 'Ultra Realistic: double clutch'], [Assist.real, 'Realistic: revs matched for you'], [Assist.helped, 'Helped: clutch and revs worked for you']]} />
          <Select label="Lock switch" value={r?.locks ?? 0} onChange={(v) => { const d = driverOf(engineView); if (d) d.sw.locks = v }}
            options={LOCK_POSITIONS.map((l, k) => [k, l] as [number, string])} />
        </CommonSettings>
      }>
      <Pill label="Engine"><KeyButton view={engineView} hotkey={keys.name('key')} /><ParkButton view={engineView} hotkey={keys.name('park')} /></Pill>
      <Choices label="Engine brake" lead="engine" value={r?.engine.brakeStage ?? 0} onChange={(v) => { const d = driverOf(engineView); if (d) d.sw.engineBrake = v }}
        options={[0, 1, 2, 3].map((k) => ({ value: k, label: STAGES[k], text: k ? String(k) : 'off' }))} />
      <Pill label="Front drive">
        <ViewButton text={r?.frontIn ? '8x8' : '8x4'} label="Front drive switch (8x4, 8x8)" hotkey={keys.name('front')} pressed={r?.frontDrive === 1}
          onClick={() => driverOf(engineView)?.toggleFront()} />
      </Pill>
      <Gauges view={engineView}>
        <span title="Torque at the flywheel"><strong>{Math.round((r?.engine.torque ?? 0) / 10) * 10}</strong> N·m</span>
        <span className="vb-gear" title="Gear">{gearName(r?.gear ?? 0)}</span>
      </Gauges>
    </ViewBar>
  )
}

const r0 = (v: number) => Math.round(v)
const near0 = (v: number) => (Math.abs(v) < 0.5 ? 0 : Math.round(v))
const FIRING = ENGINE.firingOrder.join('-')

export function EngineReadouts() {
  const r = engineView.useStore((s) => s.readout)
  if (!r) return <p className="muted">Starting the truck…</p>
  const e = r.engine, d = r.drive
  return (
    <div className="tk-readouts">
      <h2>Engine</h2>
      <section>
        <h3>Speed, torque and fuel</h3>
        <table className="tk-table">
          <tbody>
            <tr><th>Speed</th><td>{r0(r.rpm)} rpm</td><th>Boost</th><td>{e.boost.toFixed(2)} bar</td></tr>
            <tr><th>Torque</th><td>{r0(e.torque)} N·m</td><th>Power</th><td>{near0(e.power)} kW</td></tr>
            <tr><th>Fuel</th><td>{(e.fuel * 3600).toFixed(1)} kg/h</td><th>Engine brake</th><td>{e.braking ? 'working' : e.brakeStage ? 'ready' : 'off'}</td></tr>
          </tbody>
        </table>
      </section>
      <section>
        <h3>Cylinders</h3>
        <table className="tk-table">
          <thead><tr><th>Cylinder</th><th>Stroke</th><td>Exhaust, mm</td><td>Intake, mm</td></tr></thead>
          <tbody>
            {e.strokes.map((s, i) => (
              <tr key={i} className={s === 'power' ? 'tk-fires' : ''}><th>{i + 1} {i < 3 ? 'right' : 'left'}</th><th>{s}</th>
                <td>{e.lifts[i][0].toFixed(1)}</td><td>{e.lifts[i][1].toFixed(1)}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="muted">Firing order {FIRING}. Choose slow motion in the settings to follow it.</p>
      </section>
      <section>
        <h3>Along the line</h3>
        <table className="tk-table">
          <thead><tr><th></th><td>rpm</td><td>N·m</td></tr></thead>
          <tbody>
            <tr><th>Crankshaft</th><td>{r0(r.rpm)}</td><td>{near0(e.torque)}</td></tr>
            <tr><th>Input shaft (through the clutch)</th><td>{near0(r.input)}</td><td>{near0(e.clutch)}</td></tr>
            <tr><th>Gearbox output</th><td>{near0(r.output)}</td><td>{near0(d.props[0])}</td></tr>
            <tr><th>Wheels, all eight</th><td>{near0(r.wheelRpm.reduce((a, b) => a + b, 0) / 8)}</td><td /></tr>
          </tbody>
        </table>
      </section>
      <section>
        <h3>Torque through the driveline</h3>
        <Driveline r={d} />
      </section>
    </div>
  )
}
