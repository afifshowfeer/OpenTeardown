import { Dock, Looks, Select, Toggle, useKeys, type Action } from '@openteardown/core/controls'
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

/** Climate panel: temperature knob, A/C button, fan, recirculation, plus the engine and the weather. */
export default function AcControls() {
  const s = useAc()
  const set = s.set

  const keys = useKeys('climate', ACTIONS)

  return (
    <Dock
      settings={
        <>
          <Looks looks={AC_LOOKS} value={s.look} onChange={(look) => set({ look })} />
          <label className="stack">
            <span>
              Outside air <strong>{s.outside} °C</strong>
            </span>
            <input type="range" min={-15} max={45} step={1} value={s.outside} onChange={(e) => set({ outside: Number(e.target.value) })} />
          </label>
          <Select label="Parts" value={s.slowMotion} onChange={(slowMotion) => set({ slowMotion })}
            options={[[1, 'real speed'], [5, '5× slower'], [20, '20× slower'], [60, '60× slower']]} />
          <Select label="Clock" value={s.timeScale} onChange={(timeScale) => set({ timeScale })}
            options={[[1, 'real time'], [10, '10× faster'], [60, '60× faster']]} />
          <Toggle label="See-through casings" checked={s.xray} onChange={(xray) => set({ xray })} />
          <button onClick={s.restart} title="The car standing in this weather, with a cold engine">Start again</button>
        </>
      }
      keys={keys}
    >
      <div className="engine-speed driving" role="radiogroup" aria-label="Engine speed">
        <span className="muted small">Engine</span>
        {ENGINE.map(({ value, label }) => (
          <button key={value} role="radio" aria-checked={s.engine === value} className={s.engine === value ? 'current' : ''}
            onClick={() => set({ engine: value })}>{label}</button>
        ))}
      </div>
      <div className="ac-panel">
        <label className="temperature-knob">
          <span>
            Temperature <strong>{s.temperature === 0 ? 'full cold' : s.temperature === 1 ? 'full hot' : `${Math.round(s.temperature * 100)}% hot`}</strong>{' '}
            <kbd>{keys.name('colder')}</kbd> <kbd>{keys.name('warmer')}</kbd>
          </span>
          <input type="range" min={0} max={1} step={0.05} value={s.temperature} aria-label="Temperature knob"
            onChange={(e) => set({ temperature: Number(e.target.value) })} />
        </label>
        <button className={s.ac ? 'ac-button on' : 'ac-button'} aria-pressed={s.ac} onClick={() => set({ ac: !s.ac })}>
          A/C <kbd>{keys.name('ac')}</kbd>
        </button>
        <div className="fan" role="radiogroup" aria-label="Fan speed">
          <span className="muted small">Fan</span>
          {[0, 1, 2, 3, 4].map((f) => (
            <button key={f} role="radio" aria-checked={s.fan === f} className={s.fan === f ? 'current' : ''} onClick={() => set({ fan: f })}>
              {f === 0 ? 'Off' : f}
            </button>
          ))}
        </div>
        <button aria-pressed={s.recirculate} className={s.recirculate ? 'current' : ''} onClick={() => set({ recirculate: !s.recirculate })}>
          Recirculate <kbd>{keys.name('recirculate')}</kbd>
        </button>
      </div>
    </Dock>
  )
}
