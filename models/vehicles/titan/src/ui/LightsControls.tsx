import { Choices, Pill, Select, useKeys, ViewBar, ViewButton, type Action } from '@openteardown/core/controls'
import { MAIN_R } from '../sim/gearbox.ts'
import { HEAD_SWITCH, headAt, LAMP, LAMP_KINDS, lampLevels, newLevels, type LampKind } from '../sim/lamps.ts'
import { lightsView } from '../sim/viewStores.ts'
import { LIGHTS_LOOKS } from '../scene/benchRoles.ts'
import { ELECTRICS } from '../spec.ts'
import { actionsFor, CommonSettings, driverOf, KeyButton } from './BenchControls.tsx'
import { LampSymbol, type LampSymbolId } from './lampSymbols.tsx'

/** The Lights view (task 13 phase 7): every lamp of the truck on its own switch, and why each is lit or not. */

const dr = () => driverOf(lightsView)
const toggle = (bit: number) => () => { dr()?.toggleLamp(bit); lightsView.useStore.getState().publish() }
const reverse = () => {
  const d = dr(), t = lightsView.bench()?.truck
  if (d && t) d.slot(t.gearbox.gear < 0 ? 0 : MAIN_R, t)
}
const night = () => { const s = lightsView.useStore.getState(); s.setOption('night', !s.options.night) }

const MORE: { id: string; label: string; symbol: LampSymbolId; bit: number; key: string; tone: 'blue' | 'green' | 'amber' | 'orange' }[] = [
  { id: 'driving', label: 'Driving lamps on the bull bar (with main beam)', symbol: 'driving', bit: LAMP.driving, key: 'KeyO', tone: 'blue' },
  { id: 'roof', label: 'Driving lamps on the roof (with main beam, instead of the bull bar’s)', symbol: 'roof', bit: LAMP.roof, key: 'KeyV', tone: 'blue' },
  { id: 'fog', label: 'Front fog lamps', symbol: 'fogFront', bit: LAMP.fog, key: 'KeyJ', tone: 'green' },
  { id: 'rearFog', label: 'Rear fog lamps (with the dipped beam or front fog)', symbol: 'fogRear', bit: LAMP.rearFog, key: 'KeyL', tone: 'amber' },
  { id: 'work', label: 'Work lamps behind the cab', symbol: 'work', bit: LAMP.work, key: 'KeyB', tone: 'amber' },
  { id: 'beacon', label: 'Beacons', symbol: 'beacon', bit: LAMP.beacon, key: 'KeyU', tone: 'orange' },
  { id: 'cab', label: 'Cab lamp', symbol: 'cab', bit: LAMP.cab, key: 'KeyC', tone: 'amber' },
]

const ACTIONS: Action[] = [
  { id: 'head', label: 'Headlamp switch (Auto, Off, Side, Dipped)', keys: ['KeyH'], press: () => dr()?.cycleLamps() },
  { id: 'main', label: 'Main beam', keys: ['KeyF'], press: toggle(LAMP.main) },
  { id: 'flash', label: 'Flash the main beam (while held)', keys: ['KeyG'], hold: (down) => dr()?.flash(down) },
  { id: 'left', label: 'Indicate left (again to cancel)', keys: ['Comma'], press: toggle(LAMP.left) },
  { id: 'right', label: 'Indicate right (again to cancel)', keys: ['Period'], press: toggle(LAMP.right) },
  { id: 'hazards', label: 'Hazard lamps', keys: ['KeyK'], press: toggle(LAMP.hazards) },
  { id: 'brake', label: 'Brake pedal (while held)', keys: ['KeyS', 'ArrowDown'], hold: (down) => { const d = dr(); if (d) d.keys.brake = down } },
  { id: 'reverse', label: 'Reverse gear', keys: ['KeyR'], press: reverse },
  ...MORE.map((m) => ({ id: m.id, label: m.label, keys: [m.key], press: toggle(m.bit) })),
  { id: 'night', label: 'Yard dark or lit', keys: ['KeyN'], press: night },
  ...actionsFor(lightsView, { key: true }),
]

const SHORT: Record<string, LampSymbolId | null> = { auto: null, off: null, side: 'side', dipped: 'dipped' }

export function LightsControls() {
  const s = lightsView.useStore()
  const keys = useKeys('titan-lights', ACTIONS)
  const r = s.readout, l = r?.lamps ?? 0
  const on = (bit: number) => (l & bit) !== 0
  const lit = r?.lit
  const arrow = (side: 'L' | 'R') => {
    const bit = side === 'L' ? LAMP.left : LAMP.right
    return <ViewButton symbol={<LampSymbol id={`arrow${side}`} />} tone="green" pressed={on(bit)} className={lit?.[`turn${side}`] ? 'lamp-lit' : undefined}
      hotkey={keys.name(side === 'L' ? 'left' : 'right')} label={`Indicate ${side === 'L' ? 'left' : 'right'}`} onClick={toggle(bit)} />
  }
  return (
    <ViewBar looks={{ looks: LIGHTS_LOOKS, value: s.look, onChange: s.setLook }} keys={keys} status={s.note || undefined}
      settings={<CommonSettings s={s}>
        <Select label="Guards" value={s.options.guards ? 1 : 0} onChange={(v) => s.setOption('guards', v === 1)} options={[[1, 'fitted'], [0, 'off: no driving lamps on the bull bar']]} />
      </CommonSettings>}>
      <Pill label="Key"><KeyButton view={lightsView} hotkey={keys.name('key')} /></Pill>
      <Choices label={`Headlamp switch (${keys.name('head')} steps it round)`} value={headAt(l)} onChange={(v) => { dr()?.setHead(v); s.publish() }}
        options={HEAD_SWITCH.map((h, i) => ({ value: i, label: `Headlamps: ${h.label}`, ...(SHORT[h.id] ? { symbol: <LampSymbol id={SHORT[h.id]!} /> } : { text: h.id === 'auto' ? 'AUTO' : '0' }) }))} />
      <Pill label="Main beam">
        <ViewButton symbol={<LampSymbol id="main" />} tone="blue" pressed={on(LAMP.main)} hotkey={keys.name('main')} label="Main beam (with the dipped beam)" onClick={toggle(LAMP.main)} />
        <ViewButton symbol={<LampSymbol id="main" />} tone="blue" className="vb-flash" pressed={on(LAMP.flash)} hotkey={keys.name('flash')} label="Flash the main beam (while held)"
          onHold={(down) => { dr()?.flash(down); s.publish() }} />
      </Pill>
      <Pill label="Indicators">
        {arrow('L')}
        <ViewButton symbol={<LampSymbol id="hazard" />} tone="red" pressed={on(LAMP.hazards)} hotkey={keys.name('hazards')} label="Hazard lamps: they work with the key off" onClick={toggle(LAMP.hazards)} />
        {arrow('R')}
      </Pill>
      <Pill label="More lamps">
        {MORE.map((m) => <ViewButton key={m.id} symbol={<LampSymbol id={m.symbol} />} tone={m.tone} pressed={on(m.bit)} hotkey={keys.name(m.id)} label={m.label} onClick={toggle(m.bit)} />)}
      </Pill>
      <Pill label="Pedal, gear and yard">
        <ViewButton icon="brake" tone="red" pressed={(r?.brake ?? 0) > 0.02} hotkey={keys.name('brake')} label="Brake pedal (while held)" onHold={(down) => { const d = dr(); if (d) d.keys.brake = down }} />
        <ViewButton icon="reverse" tone="orange" pressed={(r?.gear ?? 0) < 0} hotkey={keys.name('reverse')} label="Reverse gear" onClick={reverse} />
        <ViewButton icon={s.options.night ? 'moon' : 'sun'} pressed={!s.options.night} hotkey={keys.name('night')} label={s.options.night ? 'Yard dark: light it' : 'Yard lit: darken it'} onClick={night} />
      </Pill>
    </ViewBar>
  )
}

/** Each kind: its name, how many there are, watts for each at full, and what it wants. LED lamps' usual figures. *Provisional.* */
const ROWS: [LampKind[], string, number, number, string][] = [
  [['position'], 'Position and daytime strips', 2, 12, 'side lamps, or the engine running by day'],
  [['dipped'], 'Dipped beam', 2, 35, 'key on, switch at Dipped (or Auto in the dark)'],
  [['main'], 'Main beam', 2, 45, 'the dipped beam, or a flash'],
  [['driving'], 'Driving lamps, bull bar', 2, 45, 'main beam, the guards fitted'],
  [['roof'], 'Driving lamps, roof', 2, 45, 'main beam: they take over from the bull bar’s'],
  [['fog'], 'Front fog', 2, 20, 'side lamps or dipped beam'],
  [['turnL', 'turnR'], 'Indicators', 4, 12, 'key on; hazards need no key'],
  [['sideL', 'sideR'], 'Side lamps, amber', 8, 1, 'side lamps; they blink on the side that indicates'],
  [['marker'], 'Roof markers', 4, 1, 'side lamps'],
  [['tail'], 'Tail lamps', 4, 3, 'side lamps'],
  [['plate'], 'Number plate', 1, 3, 'side lamps'],
  [['brake'], 'Brake lamps', 2, 12, 'the pedal'],
  [['rearFog'], 'Rear fog', 2, 8, 'dipped beam or front fog'],
  [['reverse'], 'Reversing', 2, 15, 'reverse gear, key on'],
  [['work'], 'Work lamps', 2, 40, 'their switch'],
  [['beacon'], 'Beacons', 2, 18, 'their switch'],
  [['cab'], 'Cab lamp', 1, 10, 'its switch'],
]

const wanted = newLevels()

export function LightsReadouts() {
  const s = lightsView.useStore()
  const r = s.readout
  if (!r?.lit) return <p className="muted">Starting the truck…</p>
  // Asked of the switches with the flashers at their lit moment, so a blinking lamp does not make the table blink.
  const t = lightsView.bench()?.truck
  if (t) lampLevels({ lamps: r.lamps, time: 0, key: t.drive.key > 0, running: r.running, brake: r.brake > 0.02, reverse: r.gear < 0, dark: s.options.night, guards: s.options.guards }, wanted)
  let watts = 0
  const rows = ROWS.map(([kinds, name, count, each, needs]) => {
    const level = kinds.reduce((m, k) => Math.max(m, wanted[k]), 0)
    const share = kinds.reduce((m, k) => m + wanted[k], 0) / kinds.length
    const w = share * count * each
    watts += w
    return { name, count, on: level > 0, w, needs }
  })
  return (
    <div className="tk-readouts">
      <h2>Lights</h2>
      <section>
        <h3>Lamps</h3>
        <table className="tk-table tk-lamp-table">
          <tbody>
            {rows.map((x) => <tr key={x.name} className={x.on ? 'on' : undefined}><th>{x.name} ({x.count})</th><td>{x.on ? `${Math.round(x.w)} W` : 'off'}</td><td className="muted">{x.needs}</td></tr>)}
          </tbody>
        </table>
        <p className="muted">All lit now: {Math.round(watts)} W, {(watts / ELECTRICS.volts).toFixed(1)} A from the {ELECTRICS.volts} V batteries{r.running ? ', made good by the engine’s alternator' : ': the engine is off, so they run down'}.</p>
      </section>
      <section>
        <p className="muted">
          Indicators and side lamps flash 90 times a minute, all together. No more than two pairs of main beams burn at once. The number of lamps, their places and these
          rules follow UN Regulation 48, the usual one for trucks in Europe; the headlamps sit under the cab because it allows them no higher than 1.5 m. {LAMP_KINDS.length} kinds in all.
        </p>
      </section>
    </div>
  )
}

