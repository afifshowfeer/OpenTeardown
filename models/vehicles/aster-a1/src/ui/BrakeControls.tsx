import { Pill, Select, Slider, Toggle, useKeys, ViewBar, ViewButton, type Action } from '@openteardown/core/controls'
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

/**
 * The brakes as one slim bar (2026-12-23): the speed the car rolls at, the pedal (its light, firm and emergency stops
 * are ticks on it, and ✕ lets go), and ABS.
 */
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
    <ViewBar
      looks={{ looks: BRAKE_LOOKS, value: look, onChange: setLook }}
      settings={
        <>
          <Select label="Slow motion" value={slowMotion} onChange={setSlowMotion}
            options={[[1, 'off'], [4, '4× slower'], [10, '10× slower'], [30, '30× slower']]} />
          <Toggle label="See-through casings" checked={xray} onChange={setXray} />
        </>
      }
      keys={keys}
    >
      <Slider icon="speed" label="Speed the car rolls at until you brake" value={cruise} min={0} max={120} step={5}
        show={<>{cruise} <small>km/h</small></>} onChange={setCruise} />
      <Slider icon="brake" label={`Brake pedal (${keys.name('brake')} to press)`} value={pointer} min={0} max={1} step={0.01}
        show={`${Math.round(value * 100)}%`} onChange={setPointer}
        marks={PRESETS.map((p) => ({ value: p.value, label: `${p.label} stop, ${Math.round(p.value * 100)}%`, hotkey: keys.name(p.label) }))}>
        <ViewButton icon="close" label="Let go of the pedal" hotkey={keys.name('release')} disabled={pointer === 0} onClick={press(0)} />
      </Slider>
      <Pill label="Anti-lock">
        <ViewButton icon="abs" tone="green" pressed={abs} onClick={() => setAbs(!abs)}
          label={abs ? 'ABS on: the wheels keep turning in a hard stop' : 'ABS off: the wheels can lock'} />
      </Pill>
    </ViewBar>
  )
}
