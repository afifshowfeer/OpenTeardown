import { useRef } from 'react'
import { Dock, Looks, Select, Toggle, useKeys, type Action } from '@openteardown/core/controls'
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

/** Moves the picked wheel one step up or down. */
function nudge(by: number) {
  const { target, pick, setTravel } = useSusp.getState()
  setTravel(Math.max(-REBOUND, Math.min(BUMP, target[PICKED[pick][0]] + by)))
}

const ACTIONS: Action[] = [
  ...[...WHEELS, ...GROUPS].map((w) => ({ id: w.pick, label: w.label, keys: [`Digit${w.key}`], press: () => useSusp.getState().setPick(w.pick) })),
  { id: 'up', label: 'Push the wheel up', keys: ['KeyW', 'ArrowUp'], repeat: () => nudge(STEP) },
  { id: 'down', label: 'Pull the wheel down', keys: ['KeyS', 'ArrowDown'], repeat: () => nudge(-STEP) },
  ...SCENARIOS.map((x) => ({ id: x.kind, label: x.label, keys: [`Key${x.key}`], press: () => useSusp.getState().play(x.kind) })),
  { id: 'centre', label: 'Centre', keys: ['KeyC'], press: () => useSusp.getState().centre() },
]

/** Controls for the suspension view: which wheel, how far up or down, and roads to drive over. */
export default function SuspControls() {
  const s = useSusp()
  const track = useRef<HTMLDivElement>(null)
  const picked = PICKED[s.pick]
  // While a road plays, the slider shows where the road has pushed the wheel.
  const travel = s.scenario && s.readout ? s.readout.corners[picked[0]].travel : s.target[picked[0]]

  const keys = useKeys('suspension', ACTIONS)

  /** The track runs from full bump at the top to full rebound at the bottom. */
  const fromPointer = (clientY: number) => {
    const box = track.current!.getBoundingClientRect()
    const t = Math.max(0, Math.min(1, (clientY - box.top) / box.height))
    s.setTravel(BUMP - t * (BUMP + REBOUND))
  }
  const restAt = (BUMP / (BUMP + REBOUND)) * 100
  const at = ((BUMP - travel) / (BUMP + REBOUND)) * 100

  return (
    <Dock
      settings={
        <>
          <Looks looks={SUSP_LOOKS} value={s.look} onChange={s.setLook} />
          <Select label="Roads" value={s.slowMotion} onChange={s.setSlowMotion}
            options={[[1, 'real speed'], [3, '3× slower'], [8, '8× slower']]} />
          <Toggle label="See-through wheel arches" checked={s.xray} onChange={s.setXray} />
        </>
      }
      keys={keys}
    >
        <div className="susp-pick">
          <div className="susp-wheels" role="radiogroup" aria-label="Wheel to move">
            {WHEELS.map((w) => (
              <button key={w.pick} role="radio" aria-checked={s.pick === w.pick} className={picked.includes(w.pick as never) ? 'current' : ''}
                title={w.label} onClick={() => s.setPick(w.pick)}>
                {w.pick} <kbd>{keys.name(w.pick)}</kbd>
              </button>
            ))}
          </div>
          <div className="engine-speed" role="radiogroup" aria-label="Wheels together">
            {GROUPS.map((g) => (
              <button key={g.pick} role="radio" aria-checked={s.pick === g.pick} className={s.pick === g.pick ? 'current' : ''}
                onClick={() => s.setPick(g.pick)}>
                {g.label} <kbd>{keys.name(g.pick)}</kbd>
              </button>
            ))}
          </div>
          <div className="engine-speed driving" role="group" aria-label="Drive over">
            <span className="muted small">Drive over</span>
            {SCENARIOS.map((x) => (
              <button key={x.kind} className={s.scenario === x.kind ? 'current' : ''} onClick={() => s.play(x.kind)}>
                {x.label} <kbd>{keys.name(x.kind)}</kbd>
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
            <kbd>{keys.name('up')}</kbd> <kbd>{keys.name('down')}</kbd>
          </span>
          <strong>{travel >= 0 ? '+' : ''}{(travel * 1000).toFixed(0)} mm</strong>
          <button onClick={s.centre}>
            Centre <kbd>{keys.name('centre')}</kbd>
          </button>
        </div>
    </Dock>
  )
}
