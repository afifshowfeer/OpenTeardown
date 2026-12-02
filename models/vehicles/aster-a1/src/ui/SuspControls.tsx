import { useEffect, useRef } from 'react'
import { PICKED, useSusp, type SuspLook, type SuspPick } from '../sim/suspStore.ts'
import { SUSP_LOOKS } from '../sim/suspView.ts'
import type { Scenario } from '../sim/suspension.ts'

/** Wheels as seen from above, front at the top, with their keys. */
const WHEELS: { pick: SuspPick; label: string; key: string }[] = [
  { pick: 'FL', label: 'Front left', key: '1' },
  { pick: 'FR', label: 'Front right', key: '2' },
  { pick: 'RL', label: 'Rear left', key: '3' },
  { pick: 'RR', label: 'Rear right', key: '4' },
]
const GROUPS: { pick: SuspPick; label: string; key: string }[] = [
  { pick: 'front', label: 'Both front', key: '5' },
  { pick: 'rear', label: 'Both rear', key: '6' },
  { pick: 'all', label: 'All four', key: '7' },
]
export const SCENARIOS: { kind: Scenario; label: string; key: string }[] = [
  { kind: 'hump', label: 'Speed hump', key: 'H' },
  { kind: 'pothole', label: 'Pothole on the left', key: 'P' },
  { kind: 'corner', label: 'Corner to the right', key: 'T' },
  { kind: 'rough', label: 'Rough road', key: 'R' },
]
/** How far one press of ↑ or ↓ moves the wheel, metres. */
const STEP = 0.005
const BUMP = 0.06
const REBOUND = 0.075

/** Controls for the suspension view: which wheel, how far up or down, and roads to drive over. */
export default function SuspControls() {
  const s = useSusp()
  const track = useRef<HTMLDivElement>(null)
  const picked = PICKED[s.pick]
  // While a road plays, the slider shows where the road has pushed the wheel.
  const travel = s.scenario && s.readout ? s.readout.corners[picked[0]].travel : s.target[picked[0]]

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return
      const state = useSusp.getState()
      const pick = [...WHEELS, ...GROUPS].find((w) => w.key === e.key)
      const scenario = SCENARIOS.find((x) => x.key.toLowerCase() === e.key.toLowerCase())
      const now = state.target[PICKED[state.pick][0]]
      if (pick) state.setPick(pick.pick)
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        state.setTravel(Math.max(-REBOUND, Math.min(BUMP, now + (e.key === 'ArrowUp' ? STEP : -STEP))))
      } else if (e.key.toLowerCase() === 'c' || e.key === '0') state.centre()
      else if (scenario && !e.repeat) state.play(scenario.kind)
    }
    window.addEventListener('keydown', down)
    return () => window.removeEventListener('keydown', down)
  }, [])

  /** The track runs from full bump at the top to full rebound at the bottom. */
  const fromPointer = (clientY: number) => {
    const box = track.current!.getBoundingClientRect()
    const t = Math.max(0, Math.min(1, (clientY - box.top) / box.height))
    s.setTravel(BUMP - t * (BUMP + REBOUND))
  }
  const restAt = (BUMP / (BUMP + REBOUND)) * 100
  const at = ((BUMP - travel) / (BUMP + REBOUND)) * 100

  return (
    <div className="drive-controls">
      <div className="drive-side">
        <div className="looks" role="group" aria-label="Look at">
          {(Object.keys(SUSP_LOOKS) as SuspLook[]).map((name) => (
            <button key={name} aria-pressed={s.look === name} onClick={() => s.setLook(name)}>
              {SUSP_LOOKS[name].label}
            </button>
          ))}
        </div>
        <label>
          Roads{' '}
          <select value={s.slowMotion} onChange={(e) => s.setSlowMotion(Number(e.target.value))}>
            <option value={1}>real speed</option>
            <option value={3}>3× slower</option>
            <option value={8}>8× slower</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={s.xray} onChange={(e) => s.setXray(e.target.checked)} /> See-through wheel arches
        </label>
        <p className="muted small">Drag a wheel up or down in the picture, or use the slider.</p>
      </div>
      <div className="pedals suspension">
        <div className="susp-pick">
          <div className="susp-wheels" role="radiogroup" aria-label="Wheel to move">
            {WHEELS.map((w) => (
              <button key={w.pick} role="radio" aria-checked={s.pick === w.pick} className={picked.includes(w.pick as never) ? 'current' : ''}
                title={w.label} onClick={() => s.setPick(w.pick)}>
                {w.pick} <kbd>{w.key}</kbd>
              </button>
            ))}
          </div>
          <div className="engine-speed" role="radiogroup" aria-label="Wheels together">
            {GROUPS.map((g) => (
              <button key={g.pick} role="radio" aria-checked={s.pick === g.pick} className={s.pick === g.pick ? 'current' : ''}
                onClick={() => s.setPick(g.pick)}>
                {g.label} <kbd>{g.key}</kbd>
              </button>
            ))}
          </div>
          <div className="engine-speed driving" role="group" aria-label="Drive over">
            <span className="muted small">Drive over</span>
            {SCENARIOS.map((x) => (
              <button key={x.kind} className={s.scenario === x.kind ? 'current' : ''} onClick={() => s.play(x.kind)}>
                {x.label} <kbd>{x.key}</kbd>
              </button>
            ))}
          </div>
        </div>
        <div className="pedal">
          <div
            ref={track}
            className="pedal-track susp-track"
            role="slider"
            tabIndex={0}
            aria-label="Wheel travel"
            aria-valuemin={-REBOUND * 1000}
            aria-valuemax={BUMP * 1000}
            aria-valuenow={Math.round(travel * 1000)}
            aria-valuetext={`${(travel * 1000).toFixed(0)} mm ${travel >= 0 ? 'up' : 'down'}`}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              fromPointer(e.clientY)
            }}
            onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && fromPointer(e.clientY)}
          >
            <div className="susp-rest" style={{ top: `${restAt}%` }} />
            <div className="susp-fill" style={{ top: `${Math.min(at, restAt)}%`, height: `${Math.abs(at - restAt)}%` }} />
            <div className="susp-knob" style={{ top: `${at}%` }} />
          </div>
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd>
          </span>
          <strong>{travel >= 0 ? '+' : ''}{(travel * 1000).toFixed(0)} mm</strong>
          <button onClick={s.centre}>
            Centre <kbd>C</kbd>
          </button>
        </div>
      </div>
    </div>
  )
}
