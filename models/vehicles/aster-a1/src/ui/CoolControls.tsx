import { Choices, Pill, Select, Slider, Toggle, useKeys, ViewBar, ViewButton, type Action, type IconName } from '@openteardown/core/controls'
import { useCool, type CoolLook } from '../sim/coolStore.ts'
import { COOL_LOOKS } from '../sim/coolView.ts'
import { DRIVING, type Driving } from '../sim/cooling.ts'

const ORDER: Driving[] = ['off', 'idle', 'town', 'motorway', 'hill']

const ACTIONS: Action[] = [
  ...ORDER.map((driving, i) => ({ id: driving, label: DRIVING[driving].label, keys: [`Digit${i}`], press: () => useCool.getState().set({ driving }) })),
  { id: 'heater', label: 'Heater', keys: ['KeyH'], press: () => useCool.getState().set({ heater: !useCool.getState().heater }) },
  { id: 'ac', label: 'Air conditioning', keys: ['KeyC'], press: () => useCool.getState().set({ ac: !useCool.getState().ac }) },
]

/**
 * Engine cooling as one slim bar (2026-12-23): what the car is doing (a symbol each: engine off, parked, town,
 * motorway, uphill), the outside air, and the cabin heater.
 */
const SITUATION: Record<Driving, IconName> = { off: 'power', idle: 'parked', town: 'town', motorway: 'road', hill: 'hill' }

export default function CoolControls() {
  const s = useCool()
  const set = s.set

  const keys = useKeys('cooling', ACTIONS)

  return (
    <ViewBar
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
      <Choices label="What the car is doing" value={s.driving} onChange={(driving: Driving) => set({ driving })}
        options={ORDER.map((d) => ({ value: d, label: DRIVING[d].label, icon: SITUATION[d], hotkey: keys.name(d) }))} />
      <Slider icon="thermo" label="Outside air temperature" value={s.outside} min={-15} max={45} step={1} className="cold-hot"
        show={`${s.outside} °C`} onChange={(outside) => set({ outside })} width="5rem" />
      <Pill label="Cabin">
        <ViewButton icon="heat" pressed={s.heater} hotkey={keys.name('heater')} onClick={() => set({ heater: !s.heater })}
          label={s.heater ? 'Heater on: hot coolant warms the cabin' : 'Heater off'} />
        <ViewButton icon="climate" tone="blue" pressed={s.ac} hotkey={keys.name('ac')} onClick={() => set({ ac: !s.ac })}
          label={s.ac ? 'A/C on: its condenser warms the air before the radiator' : 'A/C off'} />
      </Pill>
    </ViewBar>
  )
}
