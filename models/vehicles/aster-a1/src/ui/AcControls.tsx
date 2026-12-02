import { useEffect } from 'react'
import { useAc, type AcLook, type EngineSpeed } from '../sim/acStore.ts'
import { AC_LOOKS } from '../sim/acView.ts'

const ENGINE: { value: EngineSpeed; label: string }[] = [
  { value: 'off', label: 'Off' }, { value: 'idle', label: 'Idle' }, { value: 'cruise', label: '2500' }, { value: 'high', label: '4000' },
]

/** Climate panel: temperature knob, A/C button, fan, recirculation, plus the engine and the weather. */
export default function AcControls() {
  const s = useAc()
  const set = s.set

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const key = e.key.toLowerCase()
      const { ac, recirculate, temperature } = useAc.getState()
      if (key === 'c') set({ ac: !ac })
      else if (key === 'r') set({ recirculate: !recirculate })
      else if ('01234'.includes(key)) set({ fan: Number(key) })
      else if (key === '[' || key === '-') set({ temperature: Math.max(0, Math.round((temperature - 0.1) * 10) / 10) })
      else if (key === ']' || key === '=') set({ temperature: Math.min(1, Math.round((temperature + 0.1) * 10) / 10) })
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [set])

  return (
    <div className="drive-controls">
      <div className="drive-side">
        <div className="looks" role="group" aria-label="Look at">
          {(Object.keys(AC_LOOKS) as AcLook[]).map((name) => (
            <button key={name} aria-pressed={s.look === name} onClick={() => set({ look: name })}>
              {AC_LOOKS[name].label}
            </button>
          ))}
        </div>
        <label className="stack">
          <span>
            Outside air <strong>{s.outside} °C</strong>
          </span>
          <input type="range" min={-15} max={45} step={1} value={s.outside} onChange={(e) => set({ outside: Number(e.target.value) })} />
        </label>
        <button onClick={s.restart} title="The car standing in this weather, with a cold engine">Start again</button>
        <div className="engine-speed" role="radiogroup" aria-label="Engine speed">
          <span className="muted small">Engine</span>
          {ENGINE.map(({ value, label }) => (
            <button key={value} role="radio" aria-checked={s.engine === value} className={s.engine === value ? 'current' : ''}
              onClick={() => set({ engine: value })}>{label}</button>
          ))}
        </div>
        <label>
          Parts{' '}
          <select value={s.slowMotion} onChange={(e) => set({ slowMotion: Number(e.target.value) })}>
            <option value={1}>real speed</option>
            <option value={5}>5× slower</option>
            <option value={20}>20× slower</option>
            <option value={60}>60× slower</option>
          </select>
        </label>
        <label>
          Clock{' '}
          <select value={s.timeScale} onChange={(e) => set({ timeScale: Number(e.target.value) })}>
            <option value={1}>real time</option>
            <option value={10}>10× faster</option>
            <option value={60}>60× faster</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={s.xray} onChange={(e) => set({ xray: e.target.checked })} /> See-through casings
        </label>
      </div>
      <div className="pedals climate">
        <label className="temperature-knob">
          <span>
            Temperature <strong>{s.temperature === 0 ? 'full cold' : s.temperature === 1 ? 'full hot' : `${Math.round(s.temperature * 100)}% hot`}</strong>{' '}
            <kbd>[</kbd> <kbd>]</kbd>
          </span>
          <input type="range" min={0} max={1} step={0.05} value={s.temperature} aria-label="Temperature knob"
            onChange={(e) => set({ temperature: Number(e.target.value) })} />
        </label>
        <button className={s.ac ? 'ac-button on' : 'ac-button'} aria-pressed={s.ac} onClick={() => set({ ac: !s.ac })}>
          A/C <kbd>C</kbd>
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
          Recirculate <kbd>R</kbd>
        </button>
      </div>
    </div>
  )
}
