import { Dock, Icon, Section, Segmented, Select, Switch, Toggle, useKeys, type Action } from '@openteardown/core/controls'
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
 * Climate (2026-12-23): first the conditions (the engine, which turns the compressor, and the weather outside), then the
 * climate panel in the order a dashboard has it: temperature, fan, then the A/C and recirculation buttons.
 */
export default function AcControls() {
  const s = useAc()
  const set = s.set

  const keys = useKeys('climate', ACTIONS)
  const heat = s.temperature === 0 ? 'full cold' : s.temperature === 1 ? 'full hot' : `${Math.round(s.temperature * 100)}% hot`

  return (
    <Dock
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
      <Section title="Car and weather" className="stacked">
        <Segmented label="Engine speed" value={s.engine} onChange={(engine: EngineSpeed) => set({ engine })}
          choices={ENGINE.map(({ value, label }) => ({ value, label, note: value === 'cruise' || value === 'high' ? 'rpm' : 'engine' }))} />
        <label className="dock-range">
          <span>Outside <strong>{s.outside} °C</strong></span>
          <input type="range" min={-15} max={45} step={1} value={s.outside} aria-label="Outside air temperature"
            onChange={(e) => set({ outside: Number(e.target.value) })} />
        </label>
      </Section>
      <Section title="Temperature">
        <label className="temperature-knob">
          <span><strong>{heat}</strong> <kbd>{keys.name('colder')}</kbd> <kbd>{keys.name('warmer')}</kbd></span>
          <input type="range" min={0} max={1} step={0.05} value={s.temperature} aria-label="Temperature knob"
            onChange={(e) => set({ temperature: Number(e.target.value) })} />
        </label>
      </Section>
      <Section title="Fan">
        <Segmented label="Fan speed" value={s.fan} onChange={(fan: number) => set({ fan })}
          choices={[0, 1, 2, 3, 4].map((f) => ({ value: f, label: f === 0 ? 'Off' : String(f), hotkey: keys.name(`fan${f}`) }))} />
      </Section>
      <Section title="Air" className="stacked">
        <Switch on={s.ac} label="A/C" icon={<Icon name="climate" />} tone="blue" hotkey={keys.name('ac')} onToggle={() => set({ ac: !s.ac })}
          title="Air conditioning: the compressor cools and dries the air" />
        <Switch on={s.recirculate} label="Recirculate" icon={<Icon name="recirculate" />} hotkey={keys.name('recirculate')}
          onToggle={() => set({ recirculate: !s.recirculate })} title="Take the air from the cabin instead of from outside" />
      </Section>
    </Dock>
  )
}
