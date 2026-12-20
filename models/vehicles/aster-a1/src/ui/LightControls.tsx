import { Dock, Looks, Pedal, Select, Toggle, useKeys, type Action } from '@openteardown/core/controls'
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

/** The car's lamp switches, its brake pedal, reverse and key, and the garage's own light. */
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

  return (
    <Dock
      keys={keys}
      settings={
        <>
          <Looks looks={LIGHT_LOOKS} value={s.look} onChange={s.setLook} />
          <Toggle label="Cover the left headlamp" checked={s.covered.left} onChange={(v) => s.cover('left', v)} />
          <Toggle label="Cover the right headlamp" checked={s.covered.right} onChange={(v) => s.cover('right', v)} />
          <Select label="Rear indicators" value={s.failed === 'left' ? 1 : s.failed === 'right' ? 2 : 0}
            onChange={(v) => s.fail(v === 1 ? 'left' : v === 2 ? 'right' : null)} options={[[0, 'both work'], [1, 'left one failed'], [2, 'right one failed']]} />
          <Select label="Motion" value={s.slowMotion} onChange={s.setSlowMotion} options={[[1, 'real speed'], [4, '4× slower'], [10, '10× slower']]} />
        </>
      }
    >
      <button className={`ignition ${s.engine}`} onClick={s.turnKey}>
        {s.engine === 'off' ? 'Turn the key' : s.engine === 'cranking' ? 'Cranking…' : 'Key off'} <kbd>{keys.name('key')}</kbd>
      </button>
      <div className="lights-group">
        <div className="choices" role="radiogroup" aria-label="Headlamp switch">
          {HEAD_SWITCH.map((h) => (
            <button key={h} role="radio" aria-checked={lights.head === h} className={lights.head === h ? 'current' : ''} onClick={() => s.setHead(h)}>{HEAD_LABELS[h]}</button>
          ))}
          <kbd>{keys.name('head')}</kbd>
        </div>
        <div className="choices" role="group" aria-label="Lamps">
          <button aria-pressed={lights.main} disabled={!!blocked} title={blocked} onClick={() => s.setMain(!lights.main)}>Main <kbd>{keys.name('main')}</kbd></button>
          <button aria-pressed={lights.flash} onPointerDown={() => s.flash(true)} onPointerUp={() => s.flash(false)} onPointerLeave={() => s.flash(false)}
            onPointerCancel={() => s.flash(false)}>Flash <kbd>{keys.name('flash')}</kbd></button>
          <button aria-pressed={lights.fog} disabled={!!blocked} title={blocked} onClick={() => s.setFog(!lights.fog)}>Rear fog <kbd>{keys.name('fog')}</kbd></button>
          <button aria-pressed={lights.cabin} onClick={() => s.setCabin(!lights.cabin)}>Cabin <kbd>{keys.name('cabin')}</kbd></button>
        </div>
      </div>
      <div className="lights-turn">
        {arrow('left')}
        <button aria-pressed={lights.hazards} className={lights.hazards ? 'hazard on' : 'hazard'} onClick={s.toggleHazards}>△ Hazards <kbd>{keys.name('hazards')}</kbd></button>
        {arrow('right')}
      </div>
      <Pedal label="Brake" hotkey={keys.name('brake')} tone="brake" value={s.brake} set={s.setBrake} />
      <div className="lights-group">
        <button aria-pressed={s.reverse} onClick={() => s.setReverse(!s.reverse)}>Reverse gear <kbd>{keys.name('reverse')}</kbd></button>
        <button aria-pressed={!s.night} onClick={() => s.setNight(!s.night)}>Garage lights <kbd>{keys.name('night')}</kbd></button>
      </div>
    </Dock>
  )
}
