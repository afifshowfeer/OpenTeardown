import { Dock, Looks, Select, Toggle, useKeys, type Action } from '@openteardown/core/controls'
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

/** Steps the stalk up one position, and back to off from high. */
function step(by: number) {
  const { mode, setMode } = useWipers.getState()
  const at = POSITIONS.findIndex((p) => p.mode === mode)
  setMode(POSITIONS[(at + by + POSITIONS.length) % POSITIONS.length].mode)
}

const ACTIONS: Action[] = [
  ...POSITIONS.map((p) => ({ id: p.mode, label: p.name, keys: [`Digit${p.key}`], press: () => useWipers.getState().setMode(p.mode) })),
  { id: 'up', label: 'Stalk up', keys: ['KeyW', 'ArrowUp'], press: () => step(1) },
  { id: 'down', label: 'Stalk down', keys: ['KeyS', 'ArrowDown'], press: () => step(-1) },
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

  const keys = useKeys('wipers', ACTIONS)

  return (
    <Dock
      settings={
        <>
          <Looks looks={WIPER_LOOKS} value={look} onChange={setLook} />
          <Select label="Motion" value={slowMotion} onChange={setSlowMotion}
            options={[[1, 'real speed'], [4, '4× slower'], [10, '10× slower'], [30, '30× slower']]} />
          <Toggle label="See-through hood and gearbox" checked={xray} onChange={setXray} />
        </>
      }
      keys={keys}
    >
      <div className="choices stalk" role="radiogroup" aria-label="Wiper switch">
        {POSITIONS.map((p) => (
          <button key={p.mode} role="radio" aria-checked={mode === p.mode} className={mode === p.mode ? 'current' : ''}
            title={p.name} onClick={() => setMode(p.mode)}>
            <strong>{p.label}</strong> <kbd>{keys.name(p.mode)}</kbd>
          </button>
        ))}
      </div>
    </Dock>
  )
}
