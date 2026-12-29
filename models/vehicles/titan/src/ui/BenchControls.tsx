import { Choices, Pedal, Pill, Select, Slider, Stick, Toggle, useKeys, ViewBar, ViewButton, type Action } from '@openteardown/core/controls'
import { Assist } from '../sim/assists.ts'
import { BENCH_SCALES, type BenchState, type BenchView } from '../sim/benchStore.ts'
import type { Course } from '../sim/bench.ts'
import { MAIN_L, MAIN_R } from '../sim/gearbox.ts'
import { airView, drivelineView, gearboxView, suspensionView } from '../sim/viewStores.ts'
import { AIR_LOOKS, DRIVELINE_LOOKS, GEARBOX_LOOKS, SUSPENSION_LOOKS } from '../scene/benchRoles.ts'
import HGate, { PlusMinus, RangeSplit, type LeverSource } from './HGate.tsx'
import { gearName } from '../sim/driveHand.ts'
import { MATCH_GRIND, MATCH_WINDOW } from '../sim/driveStore.ts'

/**
 * The truck's working views' controls (TRUCK.md phase 11), in core's slim bar as the car's views have them: the figures that
 * matter in pills, the hands' controls at the sides (the clutch and the lever on the left, the accelerator and brake on the
 * right), the camera, options and keys behind the bar's last buttons. The keys are the test drive's where they do the same.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyView = BenchView<any>

/** The lock switch's positions (spec DRIVELINE.lockPositions). */
export const LOCK_POSITIONS = ['No locks', 'Longitudinal: centre and both inter-axle', 'Plus the rear cross-axle locks', 'Plus the front cross-axle locks']

const SCALE_OPTIONS: [number, string][] = BENCH_SCALES.map((s) => [s, s === 1 ? 'off' : `${Math.round(1 / s)}× slower`])

export function driverOf(view: AnyView) {
  return view.bench()?.driver ?? null
}

/** The test drive's keys for the parts a view works (`which`). */
export function actionsFor(view: AnyView, which: { lever?: boolean; feet?: boolean; steer?: boolean; locks?: boolean; engineBrake?: boolean; key?: boolean; park?: boolean }): Action[] {
  const dr = () => driverOf(view)
  const truck = () => view.bench()?.truck ?? null
  const hold = (k: 'throttle' | 'brake' | 'clutch') => (down: boolean) => { const d = dr(); if (d) d.keys[k] = down }
  const slot = (main: number) => () => { const d = dr(), t = truck(); if (d && t) d.slot(main, t) }
  const s = () => view.useStore.getState()
  const out: Action[] = []
  if (which.feet) {
    out.push(
      { id: 'throttle', label: 'Accelerator', keys: ['KeyW', 'ArrowUp'], hold: hold('throttle') },
      { id: 'brake', label: 'Brake', keys: ['KeyS', 'ArrowDown'], hold: hold('brake') },
    )
  }
  if (which.steer) {
    const turn = (side: 'left' | 'right') => (down: boolean) => {
      const d = dr()
      if (!d) return
      d.touch.steer = null
      d.keys[side] = down
    }
    out.push(
      { id: 'left', label: 'Steer left', keys: ['KeyA', 'ArrowLeft'], hold: turn('left') },
      { id: 'right', label: 'Steer right', keys: ['KeyD', 'ArrowRight'], hold: turn('right') },
    )
  }
  if (which.engineBrake) {
    out.push(
      { id: 'ebUp', label: 'Engine brake: next stage (from the last, off)', keys: ['KeyB'], press: () => dr()?.cycleStalk() },
      { id: 'ebDown', label: 'Engine brake: back a stage', keys: ['KeyV'], press: () => dr()?.stalk(-1) },
    )
  }
  if (which.lever) {
    out.push(
      { id: 'clutch', label: 'Clutch', keys: ['ShiftLeft', 'ShiftRight'], hold: hold('clutch') },
      { id: 'up', label: 'Gear up (+): not at Ultra Realistic', keys: ['KeyE', 'Equal'], press: () => { const d = dr(), t = truck(); if (d && t) d.shift(1, t) } },
      { id: 'down', label: 'Gear down (−): not at Ultra Realistic', keys: ['KeyQ', 'Minus'], press: () => { const d = dr(), t = truck(); if (d && t) d.shift(-1, t) } },
      { id: 'slot1', label: 'Lever to 1/5', keys: ['Digit1'], press: slot(2) },
      { id: 'slot2', label: 'Lever to 2/6', keys: ['Digit2'], press: slot(3) },
      { id: 'slot3', label: 'Lever to 3/7', keys: ['Digit3'], press: slot(4) },
      { id: 'slot4', label: 'Lever to 4/8', keys: ['Digit4'], press: slot(5) },
      { id: 'slotL', label: 'Lever to LO, the crawler', keys: ['Digit5'], press: slot(MAIN_L) },
      { id: 'slotR', label: 'Lever to R, reverse', keys: ['KeyR'], press: slot(MAIN_R) },
      { id: 'neutral', label: 'Lever to neutral', keys: ['KeyN', 'Digit0'], press: slot(0) },
      { id: 'range', label: 'Range switch: LOW or HIGH', keys: ['KeyZ'], press: () => dr()?.toggleRange(truck()) },
      { id: 'split', label: 'Splitter button: DIRECT or OVERDRIVE', keys: ['KeyX'], press: () => dr()?.toggleSplit() },
    )
  }
  if (which.locks) {
    out.push(
      { id: 'locksUp', label: 'Lock switch: next position (from the last, off)', keys: ['KeyJ'], press: () => dr()?.cycleLocks() },
      { id: 'locksDown', label: 'Lock switch: back a position', keys: [], press: () => dr()?.locks(-1) },
      { id: 'front', label: 'Front drive switch (8x4, 8x8)', keys: ['KeyO'], press: () => dr()?.toggleFront() },
    )
  }
  if (which.park) out.push({ id: 'park', label: 'Spring brake valve (park, release)', keys: ['Space'], press: () => dr()?.togglePark() })
  if (which.key) {
    out.push({ id: 'key', label: 'Key: hold to start, tap to stop', keys: ['KeyI'], hold: (down) => dr()?.ignition(down, !!truck()?.engine.running) })
  }
  out.push(
    { id: 'slow', label: 'Slow motion', keys: ['KeyT'], press: () => s().setScale(BENCH_SCALES[(BENCH_SCALES.indexOf(s().scale as 1) + 1) % BENCH_SCALES.length]) },
    { id: 'pause', label: 'Pause', keys: ['KeyP'], press: () => s().togglePause() },
    { id: 'restart', label: 'Start again', keys: ['Backspace'], press: () => s().restart() },
  )
  return out
}

/** The options every view has: slow motion, see-through casings, start again. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function CommonSettings({ s, children }: { s: BenchState<any>; children?: React.ReactNode }) {
  return (
    <>
      <Select label="Slow motion" value={s.scale} onChange={s.setScale} options={SCALE_OPTIONS} />
      {children}
      <Toggle label="See-through casings" checked={s.xray} onChange={s.setXray} />
      <button className="tk-bench-restart" onClick={s.restart}>Start again</button>
    </>
  )
}

/** The engine's key: held to start, tapped to stop. */
export function KeyButton({ view, hotkey }: { view: AnyView; hotkey?: string }) {
  const mode = view.useStore((s) => s.readout?.mode ?? 0)
  return (
    <ViewButton icon="power" tone="green" pressed={mode === 2} hotkey={hotkey}
      label={mode === 2 ? 'Stop the engine' : mode === 1 ? 'Cranking…' : 'Start the engine (hold)'}
      onHold={(down) => driverOf(view)?.ignition(down, mode === 2)} />
  )
}

export function ParkButton({ view, hotkey }: { view: AnyView; hotkey?: string }) {
  const park = view.useStore((s) => s.readout?.park ?? 1)
  const spring = view.useStore((s) => s.readout?.springOn ?? true)
  return (
    <ViewButton icon="parked" tone="red" pressed={spring} hotkey={hotkey}
      label={park ? 'Spring brakes on: release them' : 'Spring brakes off: put them on'} onClick={() => driverOf(view)?.togglePark()} />
  )
}

/** The accelerator and brake on one stick, through the bench driver's touch input. */
export function FeetStick({ view }: { view: AnyView }) {
  const throttle = view.useStore((s) => s.readout?.throttle ?? 0)
  const brake = view.useStore((s) => s.readout?.brake ?? 0)
  return (
    <Stick value={throttle - brake} up="Accelerate" down="Brake" onChange={(v) => {
      const d = driverOf(view)
      if (!d) return
      d.touch.throttle = Math.max(0, v)
      d.touch.brake = Math.max(0, -v)
    }} />
  )
}

/** A small match meter for the bar: the needle in the clean window (green) or grinding band (amber). */
function MiniMatch({ match }: { match: number }) {
  const span = 2 * MATCH_GRIND
  const x = (v: number) => 50 + (Math.max(-span, Math.min(span, v)) / span) * 46
  const state = Math.abs(match) < MATCH_WINDOW ? 'clean' : Math.abs(match) < MATCH_GRIND ? 'grind' : 'far'
  return (
    <svg className="tk-minimatch" viewBox="0 0 100 16" role="img" aria-label={`Match: ${Math.round(match)} rpm across the teeth`}>
      <title>Speed across the teeth of the gear the lever heads for: in the green the collar goes in cleanly</title>
      <rect x={x(-MATCH_GRIND)} y="4" width={x(MATCH_GRIND) - x(-MATCH_GRIND)} height="8" className="grind" />
      <rect x={x(-MATCH_WINDOW)} y="4" width={x(MATCH_WINDOW) - x(-MATCH_WINDOW)} height="8" className="clean" />
      <line x1={x(match)} y1="1" x2={x(match)} y2="15" className={`needle ${state}`} />
    </svg>
  )
}

export function Gauges({ view, children }: { view: AnyView; children?: React.ReactNode }) {
  const kmh = view.useStore((s) => Math.abs(s.readout?.kmh ?? 0))
  const rpm = view.useStore((s) => Math.round((s.readout?.rpm ?? 0) / 10) * 10)
  return (
    <Pill label="Gauges" className="vb-gauges tk-speed">
      <span><strong>{kmh.toFixed(kmh < 10 ? 1 : 0)}</strong> km/h</span>
      <span><strong>{rpm}</strong> rpm</span>
      {children}
    </Pill>
  )
}

/** The left hand and foot: the clutch pedal, the gate with its range and splitter, − and +. */
export function Lever({ view, keys, source }: { view: AnyView; keys: { name: (id: string) => string }; source: LeverSource }) {
  const clutch = view.useStore((s) => s.readout?.clutch ?? 0)
  return (
    <div className="tk-bench-left">
      <Pedal label="Clutch" hotkey={keys.name('clutch')} tone="clutch" value={clutch}
        set={(v) => { const d = driverOf(view); if (d) d.touch.clutch = v }} onDown={() => {}} onDoubleClick={() => {}} />
      <div className="tk-bench-gate">
        <div className="tk-gatebox">
          <RangeSplit source={source} rangeKey={keys.name('range')} splitKey={keys.name('split')} />
          <HGate source={source} />
        </div>
        <PlusMinus source={source} />
      </div>
    </div>
  )
}

/** The lights on the parts that carry torque: what the colours mean, and their switch. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function TorqueLightToggle({ s }: { s: BenchState<any> }) {
  return <Toggle label="Light the parts that carry torque (orange: engine to wheels; blue: wheels to engine)" checked={s.options.torqueLight} onChange={(v) => s.setOption('torqueLight', v)} />
}

// ---- Gearbox ---------------------------------------------------------------------------------------------------------

const GEARBOX_ACTIONS = actionsFor(gearboxView, { lever: true, feet: true, key: true, park: true })

export function GearboxControls() {
  const s = gearboxView.useStore()
  const keys = useKeys('titan-gearbox', GEARBOX_ACTIONS)
  const r = s.readout
  const source: LeverSource = { truck: () => gearboxView.bench()?.truck ?? null, driver: () => driverOf(gearboxView), assist: s.options.assist }
  const left = <Lever view={gearboxView} keys={keys} source={source} />
  return (
    <ViewBar looks={{ looks: GEARBOX_LOOKS, value: s.look, onChange: s.setLook }} keys={keys} aside={[left, <FeetStick key="feet" view={gearboxView} />]}
      status={s.note || undefined}
      note="At Ultra Realistic, double clutch: clutch in, lever to neutral, clutch out; let the revs fall (up) or blip them (down) to the next gear's; clutch in, into the slot. On the move press the clutch most of the way, not to the floor: there the clutch brake stops the input shaft (it is for first gear at a standstill)."
      settings={
        <CommonSettings s={s}>
          <Select label="Help" value={s.options.assist} onChange={(v) => s.setOption('assist', v)}
            options={[[Assist.ultra, 'Ultra Realistic: double clutch'], [Assist.real, 'Realistic: revs matched for you'], [Assist.helped, 'Helped: clutch and revs worked for you']]} />
        </CommonSettings>
      }>
      <Pill label="Engine"><KeyButton view={gearboxView} hotkey={keys.name('key')} /><ParkButton view={gearboxView} hotkey={keys.name('park')} /></Pill>
      <Gauges view={gearboxView}>
        <span className="vb-gear" title="Gear">{gearName(r?.gear ?? 0)}</span>
      </Gauges>
      <Pill label="Match meter" className="tk-bench-match"><MiniMatch match={r?.match ?? 0} /></Pill>
    </ViewBar>
  )
}

// ---- Driveline -------------------------------------------------------------------------------------------------------

const DRIVELINE_ACTIONS = actionsFor(drivelineView, { lever: true, feet: true, locks: true, key: true, park: true })

/** The eight wheels from above (axle 1 at the top, left on the left), each with its grip: dry asphalt 1, ice 0.1. */
function GripPlan() {
  const grip = drivelineView.useStore((s) => s.readout?.grip ?? [1, 1, 1, 1, 1, 1, 1, 1])
  const setGrip = drivelineView.useStore((s) => s.setGrip)
  return (
    <div className="tk-grip" role="group" aria-label="Grip under each wheel">
      <span className="tk-grip-title">Grip</span>
      {[0, 1, 2, 3].map((a) => (
        <div key={a} className="tk-grip-row">
          {[0, 1].map((side) => {
            const i = 2 * a + side
            return (
              <label key={side} title={`Axle ${a + 1} ${side ? 'right' : 'left'}: grip ${grip[i].toFixed(2)}`}>
                <input type="range" min={0.05} max={1} step={0.05} value={grip[i]} aria-label={`Grip, axle ${a + 1} ${side ? 'right' : 'left'}`}
                  onChange={(e) => setGrip(i, Number(e.target.value))} />
              </label>
            )
          })}
        </div>
      ))}
      <span className="tk-grip-keys">
        <button onClick={() => { for (let i = 0; i < 8; i++) setGrip(i, 1) }}>All dry</button>
        <button onClick={() => { for (let i = 0; i < 8; i++) setGrip(i, i === 4 || i === 1 ? 0.1 : 1) }}>Two on ice</button>
      </span>
    </div>
  )
}

export function DrivelineControls() {
  const s = drivelineView.useStore()
  const keys = useKeys('titan-driveline', DRIVELINE_ACTIONS)
  const r = s.readout
  const locks = r?.locks ?? 0
  const shift = (dir: 1 | -1) => { const b = drivelineView.bench(); if (b) b.driver.shift(dir, b.truck) }
  return (
    <ViewBar looks={{ looks: DRIVELINE_LOOKS, value: s.look, onChange: s.setLook }} keys={keys} aside={[<GripPlan key="grip" />, <FeetStick key="feet" view={drivelineView} />]}
      status={s.note || undefined}
      note="The truck stands on rollers: set the grip under each wheel, drive, and watch where the torque goes, lock by lock."
      settings={
        <CommonSettings s={s}>
          <Select label="Load" value={s.options.ballast} onChange={(v) => s.setOption('ballast', v)} options={[[0, 'Empty'], [1, 'Half ballast'], [2, 'Full ballast']]} />
          <TorqueLightToggle s={s} />
        </CommonSettings>
      }>
      <Pill label="Engine"><KeyButton view={drivelineView} hotkey={keys.name('key')} /><ParkButton view={drivelineView} hotkey={keys.name('park')} /></Pill>
      <Pill label="Gear">
        <ViewButton text="−" label="Gear down" hotkey={keys.name('down')} onClick={() => shift(-1)} />
        <span className="vb-gear" title="Gear">{gearName(r?.gear ?? 0)}</span>
        <ViewButton text="+" label="Gear up" hotkey={keys.name('up')} onClick={() => shift(1)} />
      </Pill>
      <Choices label="Lock switch" lead="centre" value={locks} onChange={(v) => { const d = driverOf(drivelineView); if (d) d.sw.locks = v }}
        options={[0, 1, 2, 3].map((k) => ({ value: k, label: LOCK_POSITIONS[k], text: String(k) }))} />
      <Pill label="Front drive">
        <ViewButton text={r?.frontIn ? '8x8' : '8x4'} label="Front drive switch (8x4, 8x8)" hotkey={keys.name('front')} pressed={r?.frontDrive === 1}
          onClick={() => driverOf(drivelineView)?.toggleFront()} />
      </Pill>
      <Gauges view={drivelineView} />
    </ViewBar>
  )
}

// ---- Air and brakes --------------------------------------------------------------------------------------------------

const LEAKS = [['F', 'front service'], ['R', 'rear service'], ['P', 'parking'], ['A', 'auxiliary']] as const
const AIR_ACTIONS = actionsFor(airView, { feet: true, key: true, park: true })

export function AirControls() {
  const s = airView.useStore()
  const keys = useKeys('titan-air', AIR_ACTIONS)
  const r = s.readout
  const brake = (
    <Pedal label="Brake" hotkey={keys.name('brake')} tone="brake" value={r?.brake ?? 0}
      set={(v) => { const d = driverOf(airView); if (d) d.touch.brake = v }} onDown={() => {}} onDoubleClick={() => {}} />
  )
  return (
    <ViewBar looks={{ looks: AIR_LOOKS, value: s.look, onChange: s.setLook }} keys={keys} aside={[brake, null]}
      status={s.note || undefined}
      note="Each circuit has its colour: front red, rear blue, parking green, auxiliary yellow; a pipe is as bright as its pressure. Let one leak: the protection valve keeps the others' air. Pump the brake with the engine off to empty the tanks."
      settings={
        <CommonSettings s={s}>
          <Toggle label="Start cold (tanks empty)" checked={s.options.startCold} onChange={(v) => s.setOption('startCold', v)} />
        </CommonSettings>
      }>
      <Pill label="Engine"><KeyButton view={airView} hotkey={keys.name('key')} /><ParkButton view={airView} hotkey={keys.name('park')} /></Pill>
      <Pill label="Air" className="vb-gauges">
        <span title="Front service circuit"><strong>{(r?.air.front ?? 0).toFixed(1)}</strong> front</span>
        <span title="Rear service circuit"><strong>{(r?.air.rear ?? 0).toFixed(1)}</strong> rear</span>
        <span title="Parking circuit (spring brakes)"><strong>{(r?.air.parking ?? 0).toFixed(1)}</strong> park</span>
        <span className={r?.air.low ? 'tk-bench-warn' : 'tk-bench-ok'} title="Low air warning (below 5.0 bar)">{r?.air.low ? 'LOW AIR' : 'bar'}</span>
      </Pill>
      <Pill label="Leaks" className="tk-leaks">
        <span className="tk-leak-title">Leak</span>
        {LEAKS.map(([text, name], c) => (
          <ViewButton key={c} text={text} tone="red" pressed={r?.air.leaks[c] ?? false} label={r?.air.leaks[c] ? `Mend the ${name} circuit` : `Let the ${name} circuit leak`}
            onClick={() => s.toggleLeak(c)} />
        ))}
      </Pill>
      <Pill label="Compressor" className="vb-gauges tk-compressor">
        <span title="Compressor">{!r?.running ? 'stopped' : r.air.purging ? 'purging' : r.air.loaded ? 'pumping' : 'idling'}</span>
      </Pill>
    </ViewBar>
  )
}

// ---- Suspension ------------------------------------------------------------------------------------------------------

const SUSPENSION_ACTIONS = actionsFor(suspensionView, {})

export function SuspensionControls() {
  const s = suspensionView.useStore()
  const keys = useKeys('titan-suspension', SUSPENSION_ACTIONS)
  const r = s.readout
  const deg = (v: number) => `${(v * 180 / Math.PI).toFixed(1)}°`
  return (
    <ViewBar looks={{ looks: SUSPENSION_LOOKS, value: s.look, onChange: s.setLook }} keys={keys}
      status={s.note || undefined}
      note="The truck crawls over the course by itself; the ground moves under it. Watch the bogie's beams rock and each axle roll."
      settings={<CommonSettings s={s} />}>
      <Choices<Course> label="Course" value={s.options.course} onChange={(v) => s.setOption('course', v)}
        options={[{ value: 'flat', label: 'Flat', icon: 'road' }, { value: 'ramp', label: 'Ramp under the left wheels', icon: 'hill' }, { value: 'twist', label: 'Twist ramp', icon: 'rough' }]} />
      <Choices label="Load" value={s.options.ballast} onChange={(v) => s.setOption('ballast', v)}
        options={[{ value: 0, label: 'Empty', text: 'E' }, { value: 1, label: 'Half ballast', text: '½' }, { value: 2, label: 'Full ballast', text: 'F' }]} />
      <Pill label="Crawl">
        <ViewButton icon={s.options.crawl ? 'pause' : 'play'} label={s.options.crawl ? 'Stop' : 'Crawl on'} pressed={s.options.crawl}
          onClick={() => s.setOption('crawl', !s.options.crawl)} />
      </Pill>
      <Pill label="Gauges" className="vb-gauges">
        <span><strong>{Math.abs(r?.kmh ?? 0).toFixed(1)}</strong> km/h</span>
        <span title="The frame's tilt from upright"><strong>{deg(r?.tilt ?? 0)}</strong> tilt</span>
      </Pill>
      <Slider icon="slow" label="Slow motion" value={BENCH_SCALES.indexOf(s.scale as 1)} min={0} max={BENCH_SCALES.length - 1} step={1}
        show={s.scale === 1 ? 'real time' : `${Math.round(1 / s.scale)}× slower`} onChange={(i) => s.setScale(BENCH_SCALES[i])} width="4rem" />
    </ViewBar>
  )
}
