import { Choices, Pill, Select, Slider, Toggle, useKeys, ViewBar, ViewButton, type Action } from '@openteardown/core/controls'
import { useAc, type AcLook, type EngineSpeed } from '../sim/acStore.ts'
import { AC_LOOKS } from '../sim/acView.ts'

const ENGINE: { value: EngineSpeed; label: string }[] = [
  { value: 'off', label: 'Off' }, { value: 'idle', label: 'Idle' }, { value: 'cruise', label: '2500' }, { value: 'high', label: '4000' },
]

function warmer(by: number) {
  const { temperature, set } = useAc.getState()
  set({ temperature: Math.max(0, Math.min(1, Math.round((temperature + by) * 10) / 10)) })
}

const ACTIONS: Action[] = [
  { id: 'ac', label: 'A/C on or off', keys: ['KeyC'], press: () => useAc.getState().set({ ac: !useAc.getState().ac }) },
  { id: 'recirculate', label: 'Recirculate', keys: ['KeyR'], press: () => useAc.getState().set({ recirculate: !useAc.getState().recirculate }) },
  { id: 'colder', label: 'Colder', keys: ['BracketLeft', 'Minus'], repeat: () => warmer(-0.1) },
  { id: 'warmer', label: 'Warmer', keys: ['BracketRight', 'Equal'], repeat: () => warmer(0.1) },
  ...[0, 1, 2, 3, 4].map((fan) => ({ id: `fan${fan}`, label: fan ? `Fan ${fan}` : 'Fan off', keys: [`Digit${fan}`], press: () => useAc.getState().set({ fan }) })),
]

/**
 * Climate as one slim bar (2026-12-23): the conditions first (the engine, which turns the compressor, and the air
 * outside), then the panel as a dashboard has it: temperature (blue to red), fan, A/C, recirculation.
 */
export default function AcControls() {
  const s = useAc()
  const set = s.set

  const keys = useKeys('climate', ACTIONS)
  const heat = s.temperature === 0 ? 'cold' : s.temperature === 1 ? 'hot' : `${Math.round(s.temperature * 100)}%`

  return (
    <ViewBar
      looks={{ looks: AC_LOOKS, value: s.look, onChange: (look: AcLook) => set({ look }) }}
      settings={
        <>
          <Select label="Slow motion" value={s.slowMotion} onChange={(slowMotion) => set({ slowMotion })}
            options={[[1, 'off'], [5, '5× slower'], [20, '20× slower'], [60, '60× slower']]} />
          <Select label="Clock" value={s.timeScale} onChange={(timeScale) => set({ timeScale })}
            options={[[1, 'real time'], [10, '10× faster'], [60, '60× faster']]} />
          <Toggle label="See-through casings" checked={s.xray} onChange={(xray) => set({ xray })} />
          <button onClick={s.restart} title="The car standing in this weather, with a cold engine">Start again</button>
        </>
      }
      keys={keys}
    >
      <Choices label="Engine speed" lead="engine" value={s.engine} onChange={(engine: EngineSpeed) => set({ engine })}
        options={ENGINE.map(({ value, label }) => ({ value, text: label, label: value === 'off' || value === 'idle' ? `Engine ${label.toLowerCase()}` : `Engine at ${label} rpm` }))} />
      <Slider icon="thermo" label="Outside air temperature" value={s.outside} min={-15} max={45} step={1} className="cold-hot" width="4.5rem"
        show={`${s.outside} °C`} onChange={(outside) => set({ outside })} />
      <Slider icon="heat" label="Temperature knob" value={s.temperature} min={0} max={1} step={0.05} className="cold-hot" width="5rem"
        show={heat} hotkeys={[keys.name('colder'), keys.name('warmer')]} onChange={(temperature) => set({ temperature })} />
      <Choices label="Fan speed" lead="fan" value={s.fan} onChange={(fan: number) => set({ fan })}
        options={[0, 1, 2, 3, 4].map((f) => ({ value: f, text: f === 0 ? 'Off' : String(f), label: f ? `Fan ${f}` : 'Fan off', hotkey: f ? undefined : keys.name('fan0') }))} />
      <Pill label="Air">
        <ViewButton icon="climate" tone="blue" pressed={s.ac} hotkey={keys.name('ac')} onClick={() => set({ ac: !s.ac })}
          label={s.ac ? 'A/C on: the compressor cools and dries the air' : 'A/C off'} />
        <ViewButton icon="recirculate" tone="green" pressed={s.recirculate} hotkey={keys.name('recirculate')} onClick={() => set({ recirculate: !s.recirculate })}
          label={s.recirculate ? 'Recirculating the cabin air' : 'Fresh air from outside (press to recirculate)'} />
      </Pill>
    </ViewBar>
  )
}
