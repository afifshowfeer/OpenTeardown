import { Dock, Looks, Select, Toggle, useKeys, type Action } from '@openteardown/core/controls'
import { useCool, type CoolLook } from '../sim/coolStore.ts'
import { COOL_LOOKS } from '../sim/coolView.ts'
import { DRIVING, type Driving } from '../sim/cooling.ts'

const ORDER: Driving[] = ['off', 'idle', 'town', 'motorway', 'hill']

const ACTIONS: Action[] = [
  ...ORDER.map((driving, i) => ({ id: driving, label: DRIVING[driving].label, keys: [`Digit${i}`], press: () => useCool.getState().set({ driving }) })),
  { id: 'heater', label: 'Heater', keys: ['KeyH'], press: () => useCool.getState().set({ heater: !useCool.getState().heater }) },
]

/** Controls for the cooling view: what the car is doing, the weather, the heater, and the clock. */
export default function CoolControls() {
  const s = useCool()
  const set = s.set

  const keys = useKeys('cooling', ACTIONS)

  return (
    <Dock
      settings={
        <>
          <Looks looks={COOL_LOOKS} value={s.look} onChange={(look) => set({ look })} />
          <label className="stack">
            <span>
              Outside air <strong>{s.outside} °C</strong>
            </span>
            <input type="range" min={-15} max={45} step={1} value={s.outside} onChange={(e) => set({ outside: Number(e.target.value) })} />
          </label>
          <Select label="Parts" value={s.slowMotion} onChange={(slowMotion) => set({ slowMotion })}
            options={[[1, 'real speed'], [5, '5× slower'], [10, '10× slower'], [30, '30× slower']]} />
          <Select label="Clock" value={s.timeScale} onChange={(timeScale) => set({ timeScale })}
            options={[[1, 'real time'], [10, '10× faster'], [60, '60× faster']]} />
          <Toggle label="See-through casings" checked={s.xray} onChange={(xray) => set({ xray })} />
          <button onClick={s.restart}>Start again from cold</button>
        </>
      }
      keys={keys}
    >
        <div className="engine-speed driving" role="radiogroup" aria-label="What the car is doing">
          <span className="muted small">Car</span>
          {ORDER.map((d, i) => (
            <button key={d} role="radio" aria-checked={s.driving === d} className={s.driving === d ? 'current' : ''}
              onClick={() => set({ driving: d })}>
              {DRIVING[d].label} <kbd>{keys.name(d)}</kbd>
            </button>
          ))}
        </div>
        <button className={s.heater ? 'ac-button heat on' : 'ac-button heat'} aria-pressed={s.heater} onClick={() => set({ heater: !s.heater })}>
          Heater <kbd>{keys.name('heater')}</kbd>
        </button>
    </Dock>
  )
}
