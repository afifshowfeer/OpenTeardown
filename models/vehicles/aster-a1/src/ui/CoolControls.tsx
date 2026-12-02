import { useEffect } from 'react'
import { useCool, type CoolLook } from '../sim/coolStore.ts'
import { COOL_LOOKS } from '../sim/coolView.ts'
import { DRIVING, type Driving } from '../sim/cooling.ts'

const ORDER: Driving[] = ['off', 'idle', 'town', 'motorway', 'hill']

/** Controls for the cooling view: what the car is doing, the weather, the heater, and the clock. */
export default function CoolControls() {
  const s = useCool()
  const set = s.set

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
      const key = e.key.toLowerCase()
      if ('01234'.includes(key)) set({ driving: ORDER[Number(key)] })
      else if (key === 'h') set({ heater: !useCool.getState().heater })
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [set])

  return (
    <div className="drive-controls">
      <div className="drive-side">
        <div className="looks" role="group" aria-label="Look at">
          {(Object.keys(COOL_LOOKS) as CoolLook[]).map((name) => (
            <button key={name} aria-pressed={s.look === name} onClick={() => set({ look: name })}>
              {COOL_LOOKS[name].label}
            </button>
          ))}
        </div>
        <label className="stack">
          <span>
            Outside air <strong>{s.outside} °C</strong>
          </span>
          <input type="range" min={-15} max={45} step={1} value={s.outside} onChange={(e) => set({ outside: Number(e.target.value) })} />
        </label>
        <label>
          Parts{' '}
          <select value={s.slowMotion} onChange={(e) => set({ slowMotion: Number(e.target.value) })}>
            <option value={1}>real speed</option>
            <option value={5}>5× slower</option>
            <option value={10}>10× slower</option>
            <option value={30}>30× slower</option>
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
        <button onClick={s.restart}>Start again from cold</button>
      </div>
      <div className="pedals climate">
        <div className="engine-speed driving" role="radiogroup" aria-label="What the car is doing">
          <span className="muted small">Car</span>
          {ORDER.map((d, i) => (
            <button key={d} role="radio" aria-checked={s.driving === d} className={s.driving === d ? 'current' : ''}
              onClick={() => set({ driving: d })}>
              {DRIVING[d].label} <kbd>{i}</kbd>
            </button>
          ))}
        </div>
        <button className={s.heater ? 'ac-button heat on' : 'ac-button heat'} aria-pressed={s.heater} onClick={() => set({ heater: !s.heater })}>
          Heater <kbd>H</kbd>
        </button>
      </div>
    </div>
  )
}
