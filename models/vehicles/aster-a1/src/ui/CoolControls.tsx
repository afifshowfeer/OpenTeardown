import { Dock, Icon, Section, Segmented, Select, Switch, Toggle, useKeys, type Action } from '@openteardown/core/controls'
import { useCool, type CoolLook } from '../sim/coolStore.ts'
import { COOL_LOOKS } from '../sim/coolView.ts'
import { DRIVING, type Driving } from '../sim/cooling.ts'

const ORDER: Driving[] = ['off', 'idle', 'town', 'motorway', 'hill']

const ACTIONS: Action[] = [
  ...ORDER.map((driving, i) => ({ id: driving, label: DRIVING[driving].label, keys: [`Digit${i}`], press: () => useCool.getState().set({ driving }) })),
  { id: 'heater', label: 'Heater', keys: ['KeyH'], press: () => useCool.getState().set({ heater: !useCool.getState().heater }) },
]

/**
 * Engine cooling, as the test goes (2026-12-23): what the car is doing, the weather it does it in (out of Settings, since
 * it decides when the thermostat opens), then the cabin heater, which draws heat from the same coolant.
 */
export default function CoolControls() {
  const s = useCool()
  const set = s.set

  const keys = useKeys('cooling', ACTIONS)

  return (
    <Dock
      looks={{ looks: COOL_LOOKS, value: s.look, onChange: (look: CoolLook) => set({ look }) }}
      settings={
        <>
          <Select label="Slow motion" value={s.slowMotion} onChange={(slowMotion) => set({ slowMotion })}
            options={[[1, 'off'], [5, '5× slower'], [10, '10× slower'], [30, '30× slower']]} />
          <Select label="Clock" value={s.timeScale} onChange={(timeScale) => set({ timeScale })}
            options={[[1, 'real time'], [10, '10× faster'], [60, '60× faster']]} />
          <Toggle label="See-through casings" checked={s.xray} onChange={(xray) => set({ xray })} />
          <button onClick={s.restart}>Start again from cold</button>
        </>
      }
      keys={keys}
    >
      <Section title="The car is">
        <Segmented column label="What the car is doing" value={s.driving} onChange={(driving: Driving) => set({ driving })}
          choices={ORDER.map((d) => {
            const [label, note] = DRIVING[d].label.split(', ')
            return { value: d, label, note, hotkey: keys.name(d) }
          })} />
      </Section>
      <Section title="Outside air">
        <label className="dock-range">
          <span><strong>{s.outside} °C</strong></span>
          <input type="range" min={-15} max={45} step={1} value={s.outside} aria-label="Outside air temperature"
            onChange={(e) => set({ outside: Number(e.target.value) })} />
        </label>
      </Section>
      <Section title="Cabin">
        <Switch on={s.heater} label="Heater" icon={<Icon name="heat" />} hotkey={keys.name('heater')} onToggle={() => set({ heater: !s.heater })}
          title="Hot coolant through the heater core warms the cabin" />
      </Section>
    </Dock>
  )
}
