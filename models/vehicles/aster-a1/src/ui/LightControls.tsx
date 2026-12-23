import { Dock, Icon, Pedal, Section, Segmented, Select, Switch, Toggle, useKeys, type Action } from '@openteardown/core/controls'
import { HEAD_LABELS, HEAD_SWITCH, newOutput, unpackLamps, type Side } from '../sim/lights.ts'
import { useLights } from '../sim/lightStore.ts'
import { LIGHT_LOOKS } from '../sim/lightView.ts'
import { TurnArrow } from './TestDriveLights.tsx'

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

/**
 * The lamps, grouped as a driver finds their switches (2026-12-23): the key; the headlamp switch with main beam and
 * flash; the indicators either side of the hazard button; what lights at the back (brake pedal, reverse, rear fog);
 * and inside (the cabin lamp, and the garage's own lights). Each switch lights in its tell-tale's colour.
 */
export default function LightControls() {
  const s = useLights()
  const { lights } = s
  const o = unpackLamps(lights.bits, lamps)
  const keys = useKeys('lights', ACTIONS)
  const arrow = (side: Side) => (
    <TurnArrow side={side} lit={(side === 'left' ? o.LitTurnL : o.LitTurnR) > 0} set={lights.indicator === side}
      onPress={() => s.indicate(side)} hotkey={keys.name(side)} />
  )
  // Main beam and the fog lamp do nothing without the dipped beam, as in the car.
  const blocked = o.LitDipped > 0 || lights.main || lights.fog ? undefined : 'Needs the dipped beam: turn the switch to Dipped, with the key on'
  const flash = (on: boolean) => () => s.flash(on)

  return (
    <Dock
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
      <Section title="Key">
        <Switch on={s.engine !== 'off'} tone="green" icon={<Icon name="key" />} hotkey={keys.name('key')} onToggle={s.turnKey}
          label={s.engine === 'off' ? 'Key off' : s.engine === 'cranking' ? 'Cranking…' : 'Engine on'}
          title="Turn the key: most lamps need it on" />
      </Section>
      <Section title="Headlamps" className="stacked">
        <div className="with-key">
          <Segmented label="Headlamp switch" value={lights.head} onChange={s.setHead}
            choices={HEAD_SWITCH.map((h) => ({ value: h, label: HEAD_LABELS[h] }))} />
          <kbd title="Steps the switch round">{keys.name('head')}</kbd>
        </div>
        <div className="dock-row">
          <Switch on={lights.main} label="Main beam" icon={<Icon name="lights" />} tone="blue" hotkey={keys.name('main')}
            disabled={!!blocked} title={blocked} onToggle={() => s.setMain(!lights.main)} />
          <button className="switch tone-blue" aria-pressed={lights.flash} title="Flash the main beam while held"
            onPointerDown={flash(true)} onPointerUp={flash(false)} onPointerLeave={flash(false)} onPointerCancel={flash(false)}>
            <Icon name="lights" />
            <span className="switch-label">Flash</span>
            <kbd>{keys.name('flash')}</kbd>
          </button>
        </div>
      </Section>
      <Section title="Indicators">
        {arrow('left')}
        <Switch on={lights.hazards} label="Hazards" icon={<Icon name="hazard" />} tone="red" hotkey={keys.name('hazards')} onToggle={s.toggleHazards} />
        {arrow('right')}
      </Section>
      <Section title="Rear">
        <Pedal label="Brake" hotkey={keys.name('brake')} tone="brake" value={s.brake} set={s.setBrake} />
        <div className="dock-column">
          <Switch on={s.reverse} label="Reverse gear" icon={<Icon name="reverse" />} hotkey={keys.name('reverse')}
            onToggle={() => s.setReverse(!s.reverse)} title="In reverse the white reversing lamps light" />
          <Switch on={lights.fog} label="Rear fog" icon={<Icon name="fog" />} tone="amber" hotkey={keys.name('fog')}
            disabled={!!blocked} title={blocked} onToggle={() => s.setFog(!lights.fog)} />
        </div>
      </Section>
      <Section title="Inside" className="stacked">
        <Switch on={lights.cabin} label="Cabin lamp" icon={<Icon name="cabin" />} hotkey={keys.name('cabin')} onToggle={() => s.setCabin(!lights.cabin)} />
        <Switch on={!s.night} label="Garage lights" icon={<Icon name={s.night ? 'moon' : 'sun'} />} hotkey={keys.name('night')}
          onToggle={() => s.setNight(!s.night)} title="The garage's own lights: off to see the lamps in the dark" />
      </Section>
    </Dock>
  )
}
