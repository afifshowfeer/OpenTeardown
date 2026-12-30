import { Choices, Select, Slider, Toggle, useKeys, ViewBar, ViewButton, type Action, type IconName } from '@openteardown/core/controls'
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
  { id: 'bar', label: 'Anti-roll bar on or off', keys: ['KeyB'], press: () => { const s = useSusp.getState(); s.setBar(!s.bar) } },
]

const ROAD: Record<Scenario, IconName> = { hump: 'hump', pothole: 'pothole', corner: 'corner', rough: 'rough' }

/**
 * The suspension as one slim bar, left to right as the test goes (2026-12-23): pick a wheel (FL FR RL RR, or both
 * front, both rear, all four), push it up or down on the travel slider, or else drive over a road and watch.
 */
export default function SuspControls() {
  const s = useSusp()
  const picked = PICKED[s.pick]
  // While a road plays, the slider shows where the road has pushed the wheel.
  const travel = s.scenario && s.readout ? s.readout.corners[picked[0]].travel : s.target[picked[0]]
  const mm = Math.round(travel * 1000)

  const keys = useKeys('suspension', ACTIONS)

  return (
    <ViewBar
      looks={{ looks: SUSP_LOOKS, value: s.look, onChange: (look: SuspLook) => s.setLook(look) }}
      settings={
        <>
          <Select label="Slow motion (roads)" value={s.slowMotion} onChange={s.setSlowMotion}
            options={[[1, 'off'], [3, '3× slower'], [8, '8× slower']]} />
          <Toggle label="See-through wheel arches" checked={s.xray} onChange={s.setXray} />
          <Toggle label="Anti-roll bar hooked up" checked={s.bar} onChange={s.setBar} />
        </>
      }
      keys={keys}
    >
      <Choices label="Wheel to move" lead="wheel" value={s.pick} onChange={s.setPick}
        options={[...WHEELS, ...GROUPS].map((w) => ({
          value: w.pick,
          label: w.label,
          text: w.pick.length === 2 ? w.pick : w.pick === 'all' ? 'All' : w.pick === 'front' ? 'F' : 'R',
          hotkey: keys.name(w.pick),
        }))} />
      <Slider icon="updown" label={`Wheel travel, up is bump (${keys.name('up')} and ${keys.name('down')})`} value={travel}
        min={-REBOUND} max={BUMP} step={0.001} width="6rem" onChange={s.setTravel}
        show={<>{mm > 0 ? '+' : ''}{mm} <small>mm</small></>}
        marks={[{ value: 0, label: 'Where it rests', hotkey: keys.name('centre') }]}>
        <ViewButton icon="centre" label="Back to where it rests" hotkey={keys.name('centre')} onClick={s.centre} />
      </Slider>
      <Choices label="Drive over" lead="road" value={s.scenario ?? null} onChange={(kind: Scenario) => s.play(kind)}
        options={SCENARIOS.map((x) => ({ value: x.kind, label: x.label, icon: ROAD[x.kind], hotkey: keys.name(x.kind) }))} />
    </ViewBar>
  )
}
