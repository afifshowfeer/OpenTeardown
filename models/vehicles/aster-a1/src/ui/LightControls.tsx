import { Choices, Pill, Select, Toggle, useKeys, ViewBar, ViewButton, type Action } from '@openteardown/core/controls'
import { HEAD_LABELS, HEAD_SWITCH, newOutput, unpackLamps, type Side } from '../sim/lights.ts'
import { useLights } from '../sim/lightStore.ts'
import { LIGHT_LOOKS } from '../sim/lightView.ts'
import { LampSymbol } from './TestDriveLights.tsx'

const at = () => useLights.getState()
const lamps = newOutput()

// The same keys as in the test drive, where it has them.
const ACTIONS: Action[] = [
  { id: 'key', label: 'Turn the key (engine on or off)', keys: ['KeyI'], press: () => at().turnKey() },
  { id: 'head', label: 'Headlamp switch (Auto, Off, Side, Dipped)', keys: ['KeyH'],
    press: () => at().setHead(HEAD_SWITCH[(HEAD_SWITCH.indexOf(at().lights.head) + 1) % HEAD_SWITCH.length]) },
  { id: 'main', label: 'Main beam', keys: ['KeyF'], press: () => at().setMain(!at().lights.main) },
  { id: 'flash', label: 'Flash the main beam (while held)', keys: ['KeyG'], hold: (down) => at().flash(down) },
  { id: 'left', label: 'Indicate left (again to cancel)', keys: ['Comma'], press: () => at().indicate('left') },
  { id: 'right', label: 'Indicate right (again to cancel)', keys: ['Period'], press: () => at().indicate('right') },
  { id: 'hazards', label: 'Hazard lamps', keys: ['KeyK'], press: () => at().toggleHazards() },
  { id: 'brake', label: 'Brake pedal (while held)', keys: ['KeyS', 'ArrowDown'], hold: (down) => at().setBrake(down ? 0.6 : 0) },
  { id: 'reverse', label: 'Reverse gear', keys: ['KeyR'], press: () => at().setReverse(!at().reverse) },
  { id: 'fog', label: 'Rear fog lamp', keys: ['KeyO'], press: () => at().setFog(!at().lights.fog) },
  { id: 'cabin', label: 'Cabin lamp', keys: ['KeyC'], press: () => at().setCabin(!at().lights.cabin) },
  { id: 'night', label: 'Garage lights on or off', keys: ['KeyN'], press: () => at().setNight(!at().night) },
]

/** An indicator's arrow, as on the dashboard. */
const arrowSymbol = (side: Side) => (
  <svg className={`vb-arrow ${side}`} viewBox="0 0 20 16" aria-hidden focusable="false"><path d="M1 8 10 1v4h9v6h-9v4z" /></svg>
)

/**
 * The lamps as one slim bar (2026-12-23), grouped as a driver finds their switches and drawn with the car's own
 * tell-tale symbols: the key; the headlamp switch (AUTO, 0, side lamps, dipped) with main beam and flash; the
 * indicators either side of the hazard button, blinking green with the lamps; what lights at the back (brake pedal,
 * reverse, rear fog); and inside (the cabin lamp, the garage's own lights).
 */
export default function LightControls() {
  const s = useLights()
  const { lights } = s
  const o = unpackLamps(lights.bits, lamps)
  const keys = useKeys('lights', ACTIONS)
  // Main beam and the fog lamp do nothing without the dipped beam, as in the car.
  const blocked = !(o.LitDipped > 0 || lights.main || lights.fog)
  const needsDipped = ' (needs the dipped beam: switch to dipped with the key on)'
  const arrow = (side: Side) => {
    const lit = (side === 'left' ? o.LitTurnL : o.LitTurnR) > 0
    return (
      <ViewButton symbol={arrowSymbol(side)} tone="green" pressed={lights.indicator === side} className={lit ? 'lamp-lit' : undefined}
        label={`Indicate ${side}`} hotkey={keys.name(side)} onClick={() => s.indicate(side)} />
    )
  }

  return (
    <ViewBar
      keys={keys}
      looks={{ looks: LIGHT_LOOKS, value: s.look, onChange: s.setLook }}
      settings={
        <>
          <Toggle label="Cover the left headlamp" checked={s.covered.left} onChange={(v) => s.cover('left', v)} />
          <Toggle label="Cover the right headlamp" checked={s.covered.right} onChange={(v) => s.cover('right', v)} />
          <Select label="Rear indicators" value={s.failed === 'left' ? 1 : s.failed === 'right' ? 2 : 0}
            onChange={(v) => s.fail(v === 1 ? 'left' : v === 2 ? 'right' : null)} options={[[0, 'both work'], [1, 'left one failed'], [2, 'right one failed']]} />
          <Select label="Slow motion" value={s.slowMotion} onChange={s.setSlowMotion} options={[[1, 'off'], [4, '4× slower'], [10, '10× slower']]} />
        </>
      }
    >
      <Pill label="Key">
        <ViewButton icon="key" tone="green" pressed={s.engine !== 'off'} hotkey={keys.name('key')} onClick={s.turnKey}
          label={s.engine === 'off' ? 'Turn the key: most lamps need it on' : s.engine === 'cranking' ? 'Cranking…' : 'Engine on (press to switch off)'} />
      </Pill>
      <Choices label={`Headlamp switch (${keys.name('head')} steps it round)`} value={lights.head} onChange={s.setHead}
        options={HEAD_SWITCH.map((h) => ({
          value: h,
          label: `Headlamps: ${HEAD_LABELS[h]}`,
          ...(h === 'auto' ? { text: 'AUTO' } : h === 'off' ? { text: '0' } : { symbol: <LampSymbol id={h} /> }),
        }))} />
      <Pill label="Main beam">
        <ViewButton symbol={<LampSymbol id="main" />} tone="blue" pressed={lights.main} disabled={blocked} hotkey={keys.name('main')}
          label={`Main beam${blocked ? needsDipped : ''}`} onClick={() => s.setMain(!lights.main)} />
        <ViewButton symbol={<LampSymbol id="main" />} tone="blue" className="vb-flash" pressed={lights.flash} hotkey={keys.name('flash')}
          label="Flash the main beam (while held)" onHold={s.flash} />
      </Pill>
      <Pill label="Indicators">
        {arrow('left')}
        <ViewButton icon="hazard" tone="red" pressed={lights.hazards} hotkey={keys.name('hazards')} label="Hazard lamps" onClick={s.toggleHazards} />
        {arrow('right')}
      </Pill>
      <Pill label="At the back">
        <ViewButton icon="brake" tone="red" pressed={s.brake > 0} hotkey={keys.name('brake')} label="Brake pedal (while held): the brake lamps"
          onHold={(down) => s.setBrake(down ? 0.6 : 0)} />
        <ViewButton icon="reverse" tone="orange" pressed={s.reverse} hotkey={keys.name('reverse')} label="Reverse gear: the white reversing lamps"
          onClick={() => s.setReverse(!s.reverse)} />
        <ViewButton symbol={<LampSymbol id="fog" />} tone="amber" pressed={lights.fog} disabled={blocked} hotkey={keys.name('fog')}
          label={`Rear fog lamp${blocked ? needsDipped : ''}`} onClick={() => s.setFog(!lights.fog)} />
      </Pill>
      <Pill label="Inside">
        <ViewButton icon="cabin" pressed={lights.cabin} hotkey={keys.name('cabin')} label="Cabin lamp" onClick={() => s.setCabin(!lights.cabin)} />
        <ViewButton icon={s.night ? 'moon' : 'sun'} pressed={!s.night} hotkey={keys.name('night')}
          label={s.night ? 'Garage dark (press for its lights)' : "Garage lights on (press to see the lamps in the dark)"} onClick={() => s.setNight(!s.night)} />
      </Pill>
    </ViewBar>
  )
}
