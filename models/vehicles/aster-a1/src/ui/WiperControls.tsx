import { useEffect } from 'react'
import type { WiperMode } from '../sim/wipers.ts'
import { useWipers, type WiperLook } from '../sim/wiperStore.ts'
import { WIPER_LOOKS } from '../sim/wiperView.ts'

/** The stalk's positions, as printed on it, with their keys. */
export const POSITIONS: { mode: WiperMode; label: string; name: string; key: string }[] = [
  { mode: 'off', label: 'OFF', name: 'Off', key: '0' },
  { mode: 'int', label: 'INT', name: 'Intermittent', key: '1' },
  { mode: 'low', label: 'LO', name: 'Low speed', key: '2' },
  { mode: 'high', label: 'HI', name: 'High speed', key: '3' },
]

/** Wiper stalk, camera choices and drawing speed for the wipers view. */
export default function WiperControls() {
  const mode = useWipers((s) => s.mode)
  const setMode = useWipers((s) => s.setMode)
  const look = useWipers((s) => s.look)
  const setLook = useWipers((s) => s.setLook)
  const xray = useWipers((s) => s.xray)
  const setXray = useWipers((s) => s.setXray)
  const slowMotion = useWipers((s) => s.slowMotion)
  const setSlowMotion = useWipers((s) => s.setSlowMotion)

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return
      const position = POSITIONS.find((p) => p.key === e.key)
      if (position) setMode(position.mode)
      else if (e.key.toLowerCase() === 'w' && !e.repeat) {
        // Steps the stalk up one position, and back to off from high.
        const at = POSITIONS.findIndex((p) => p.mode === useWipers.getState().mode)
        setMode(POSITIONS[(at + 1) % POSITIONS.length].mode)
      }
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [setMode])

  return (
    <div className="drive-controls">
      <div className="drive-side">
        <div className="looks" role="group" aria-label="Look at">
          {(Object.keys(WIPER_LOOKS) as WiperLook[]).map((name) => (
            <button key={name} aria-pressed={look === name} onClick={() => setLook(name)}>
              {WIPER_LOOKS[name].label}
            </button>
          ))}
        </div>
        <label>
          Motion{' '}
          <select value={slowMotion} onChange={(e) => setSlowMotion(Number(e.target.value))}>
            <option value={1}>real speed</option>
            <option value={4}>4× slower</option>
            <option value={10}>10× slower</option>
            <option value={30}>30× slower</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={xray} onChange={(e) => setXray(e.target.checked)} /> See-through hood and gearbox
        </label>
      </div>
      <div className="pedals stalk" role="radiogroup" aria-label="Wiper switch">
        {POSITIONS.map((p) => (
          <button key={p.mode} role="radio" aria-checked={mode === p.mode} className={mode === p.mode ? 'current' : ''}
            title={p.name} onClick={() => setMode(p.mode)}>
            <strong>{p.label}</strong> <kbd>{p.key}</kbd>
          </button>
        ))}
        <span className="muted small">
          <kbd>W</kbd> steps the stalk
        </span>
      </div>
    </div>
  )
}
