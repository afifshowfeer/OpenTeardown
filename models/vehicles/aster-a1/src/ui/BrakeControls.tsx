import { Dock, Icon, Pedal, Section, Segmented, Select, Switch, Toggle, useKeys, type Action } from '@openteardown/core/controls'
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
 * The brakes, left to right as the test goes (2026-12-23): the speed the car rolls at, then the pedal with stops to try
 * beside it, then ABS. The speed was inside Settings; it is part of the experiment, so it is out here now.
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
  const stop = [{ label: 'Let go', value: 0, key: 'release' }, ...PRESETS.map((p) => ({ ...p, key: p.label }))]
  const chosen = stop.find((p) => Math.abs(pointer - p.value) < 0.01)?.value ?? null

  return (
    <Dock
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
      <Section title="Speed">
        <label className="dock-range">
          <span>Rolling at <strong>{cruise} km/h</strong></span>
          <input type="range" min={0} max={120} step={5} value={cruise} aria-label="Speed off the brake"
            onChange={(e) => setCruise(Number(e.target.value))} />
        </label>
      </Section>
      <Section title="Brake pedal">
        <Segmented column label="Stops to try" value={chosen} onChange={(v) => press(v)()}
          choices={stop.map((p) => ({ value: p.value, label: p.label, note: p.value ? `${Math.round(p.value * 100)}%` : undefined,
            hotkey: keys.name(p.key) }))} />
        <Pedal label="Brake" hotkey={keys.name('brake')} tone="brake" value={value} set={setPointer} />
      </Section>
      <Section title="Anti-lock">
        <Switch on={abs} label={abs ? 'ABS on' : 'ABS off'} icon={<Icon name="abs" />} tone="amber" onToggle={() => setAbs(!abs)}
          title="Anti-lock braking: lets the wheels keep turning in a hard stop, so the car still steers" />
      </Section>
    </Dock>
  )
}
