import { Dock, Looks, Pedal, Select, Toggle, useKeys, type Action } from '@openteardown/core/controls'
import { useBrake } from '../sim/brakeStore.ts'
import { BRAKE_LOOKS } from '../sim/brakeView.ts'

/** Pedal positions to try: a light touch, a normal stop, and an emergency stop. */
const PRESETS = [
  { label: 'Light', value: 0.4 },
  { label: 'Firm', value: 0.65 },
  { label: 'Emergency', value: 1 },
]

const press = (value: number) => () => useBrake.getState().setPointer(value)

const ACTIONS: Action[] = [
  { id: 'brake', label: 'Press the brake', keys: ['KeyS', 'ArrowDown', 'Space'], hold: (down) => useBrake.getState().hold(down) },
  ...PRESETS.map((p, i) => ({ id: p.label, label: `${p.label} stop`, keys: [`Digit${i + 1}`], press: press(p.value) })),
  { id: 'release', label: 'Let go', keys: ['KeyX'], press: press(0) },
]

/** Brake pedal and stops to try, with the ABS switch. */
export default function BrakeControls() {
  const value = useBrake((s) => s.readout.pedal)
  const setPointer = useBrake((s) => s.setPointer)
  const pointer = useBrake((s) => s.pointer)
  const look = useBrake((s) => s.look)
  const setLook = useBrake((s) => s.setLook)
  const xray = useBrake((s) => s.xray)
  const setXray = useBrake((s) => s.setXray)
  const abs = useBrake((s) => s.abs)
  const setAbs = useBrake((s) => s.setAbs)
  const cruise = useBrake((s) => s.cruise)
  const setCruise = useBrake((s) => s.setCruise)
  const slowMotion = useBrake((s) => s.slowMotion)
  const setSlowMotion = useBrake((s) => s.setSlowMotion)
  const keys = useKeys('brake', ACTIONS)

  return (
    <Dock
      settings={
        <>
          <Looks looks={BRAKE_LOOKS} value={look} onChange={setLook} />
          <label className="stack">
            <span>
              Speed off the brake <strong>{cruise} km/h</strong>
            </span>
            <input type="range" min={0} max={120} step={5} value={cruise} onChange={(e) => setCruise(Number(e.target.value))} />
          </label>
          <Select label="Motion" value={slowMotion} onChange={setSlowMotion}
            options={[[1, 'real speed'], [4, '4× slower'], [10, '10× slower'], [30, '30× slower']]} />
          <Toggle label="See-through casings" checked={xray} onChange={setXray} />
        </>
      }
      keys={keys}
    >
      <div className="choices" role="group" aria-label="Pedal positions">
        {PRESETS.map((p) => (
          <button key={p.label} aria-pressed={Math.abs(pointer - p.value) < 0.01} onClick={press(p.value)}>
            {p.label} <kbd>{keys.name(p.label)}</kbd>
          </button>
        ))}
        <button onClick={press(0)}>
          Let go <kbd>{keys.name('release')}</kbd>
        </button>
      </div>
      <Pedal label="Brake" hotkey={keys.name('brake')} tone="brake" value={value} set={setPointer} />
      <button className={abs ? 'ac-button on' : 'ac-button'} aria-pressed={abs} onClick={() => setAbs(!abs)}>
        ABS {abs ? 'on' : 'off'}
      </button>
    </Dock>
  )
}
