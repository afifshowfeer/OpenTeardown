import type { ReactNode } from 'react'
import { useTestDrive } from '../sim/testDriveStore.ts'
import { HEAD_LABELS, HEAD_SWITCH, newOutput, unpackLamps, type LampOutput, type Side } from '../sim/lights.ts'

const td = () => useTestDrive.getState()
const lamps: LampOutput = newOutput()

/** The symbols of a car's instruments for its lamps, drawn on a 24 by 16 grid. */
const SYMBOLS: Record<string, { label: string; colour: string; draw: ReactNode }> = {
  side: { label: 'Side lamps on', colour: '#5fd38d', draw: <>
    <path d="M10 4.5a4 4 0 0 0 0 7zM14 4.5a4 4 0 0 1 0 7z" /><path d="M5 4 2 2.5M4.3 8H1M5 12l-3 1.5M19 4l3-1.5M19.7 8H23M19 12l3 1.5" /></> },
  dipped: { label: 'Dipped headlamps on', colour: '#5fd38d', draw: <>
    <path d="M13 2.5c5 0 8 2.4 8 5.5s-3 5.5-8 5.5c1.6-3.5 1.6-7.5 0-11z" /><path d="m10 3-7 2M10.6 6.5l-7 2M10.6 9.5l-7 2M10 13l-7 2" /></> },
  main: { label: 'Main beam on', colour: '#5aa9ff', draw: <>
    <path d="M13 2.5c5 0 8 2.4 8 5.5s-3 5.5-8 5.5c1.6-3.5 1.6-7.5 0-11z" /><path d="M10 3.5H3M10.6 6.5H3M10.6 9.5H3M10 12.5H3" /></> },
  fog: { label: 'Rear fog lamp on', colour: '#ffb02e', draw: <>
    <path d="M11 2.5C6 2.5 3 4.9 3 8s3 5.5 8 5.5c-1.6-3.5-1.6-7.5 0-11z" /><path d="M13.5 4H21M13.5 8H21M13.5 12H21M17 2c-1.2 2 1.2 4 0 6s1.2 4 0 6" /></> },
}

/** One telltale, lit or (unless `hideOff`) a faint outline keeping its place. */
export function Telltale({ id, on, hideOff }: { id: keyof typeof SYMBOLS; on: boolean; hideOff?: boolean }) {
  const s = SYMBOLS[id]
  if (!on && hideOff) return null
  return (
    <svg className={on ? 'telltale on' : 'telltale'} viewBox="0 0 24 16" role="img" aria-label={on ? s.label : undefined} aria-hidden={!on}
      style={on ? { color: s.colour } : undefined}>{s.draw}</svg>
  )
}

/** An indicator's arrow: a button that moves the stalk, green while that side's lamps are lit. */
export function TurnArrow({ side, lit, set, onPress, hotkey }: { side: Side; lit: boolean; set: boolean; onPress: () => void; hotkey?: string }) {
  return (
    <button className={`turn-arrow ${side}${lit ? ' lit' : ''}`} aria-pressed={set} aria-label={`Indicate ${side}`} title={`Indicate ${side}`} onClick={onPress}>
      <svg viewBox="0 0 20 16" aria-hidden><path d="M1 8 10 1v4h9v6h-9v4z" /></svg>
      {hotkey && <kbd>{hotkey}</kbd>}
    </button>
  )
}

/** The speed between the two indicator arrows, with the symbols of the lamps that are on. */
export function Cluster({ children, touch, hotkeys }: { children: ReactNode; touch?: boolean; hotkeys?: [string, string] }) {
  const lights = useTestDrive((s) => s.lights)
  const o = unpackLamps(lights.bits, lamps)
  const arrow = (side: Side) => (
    <TurnArrow side={side} lit={(side === 'left' ? o.LitTurnL : o.LitTurnR) > 0} set={lights.indicator === side}
      onPress={() => td().indicate(side)} hotkey={hotkeys?.[side === 'left' ? 0 : 1]} />
  )
  return (
    <div className={touch ? 'td-cluster touch' : 'td-cluster'}>
      {arrow('left')}
      <div className="td-cluster-mid">
        {children}
        <span className="telltales">
          <Telltale id="side" on={o.LitTail > 0 && !o.LitDipped} hideOff={touch} />
          <Telltale id="dipped" on={o.LitDipped > 0} hideOff={touch} />
          <Telltale id="main" on={o.LitMain > 0} hideOff={touch} />
          <Telltale id="fog" on={o.LitFog > 0} hideOff={touch} />
        </span>
      </div>
      {arrow('right')}
    </div>
  )
}

/** Every lamp switch: in the settings, and in the touch layout's Lights panel. `name` gives a key's hint. */
export function LightSwitchPanel({ name, flash }: { name?: (id: string) => string; flash?: boolean }) {
  const lights = useTestDrive((s) => s.lights)
  const night = useTestDrive((s) => s.night)
  const kbd = (id: string) => (name ? <kbd>{name(id)}</kbd> : null)
  return (
    <>
      <div className="choices" role="radiogroup" aria-label="Time of day">
        {([[false, 'Day'], [true, 'Night']] as const).map(([dark, label]) => (
          <button key={label} role="radio" aria-checked={night === dark} aria-pressed={night === dark} onClick={() => td().setNight(dark)}>{label}</button>
        ))}
      </div>
      <div className="choices" role="radiogroup" aria-label="Headlamp switch">
        {HEAD_SWITCH.map((h) => (
          <button key={h} role="radio" aria-checked={lights.head === h} aria-pressed={lights.head === h} onClick={() => td().setHeadlamps(h)}>{HEAD_LABELS[h]}</button>
        ))}
        {kbd('headlamps')}
      </div>
      <div className="td-row">
        <button aria-pressed={lights.main} onClick={() => td().setMainBeam(!lights.main)}>Main beam {kbd('mainBeam')}</button>
        {flash && (
          <button aria-pressed={lights.flash} onPointerDown={() => td().flashMain(true)} onPointerUp={() => td().flashMain(false)}
            onPointerLeave={() => td().flashMain(false)} onPointerCancel={() => td().flashMain(false)}>Flash</button>
        )}
        <button aria-pressed={lights.hazards} className={lights.hazards ? 'hazard on' : 'hazard'} onClick={() => td().toggleHazards()}>△ Hazards {kbd('hazards')}</button>
        <button aria-pressed={lights.fog} onClick={() => td().setFogLamp(!lights.fog)}>Rear fog lamp</button>
      </div>
      <p className="muted">Auto: daytime lamps by day, dipped headlamps by night, once the engine is started. Brake and reversing lamps follow the pedal and the gear lever.</p>
    </>
  )
}
