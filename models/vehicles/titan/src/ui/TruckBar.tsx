import { tap, type Keymap } from '@openteardown/core/controls'
import BarButton from '@openteardown/drive/ui/BarButton.tsx'
import * as Shared from '@openteardown/drive/ui/barParts.tsx'
import { lastTab } from '@openteardown/drive/ui/SettingsFrame.tsx'
import { Segmented } from '@openteardown/drive/ui/settingsParts.tsx'
import { ASSIST_NAMES, ASSIST_ORDER } from '../sim/assists.ts'
import { gearName } from '../sim/driveHand.ts'
import { REPLAY_SECONDS } from '../sim/driveRecord.ts'
import { CAMERA_LABELS, currentDriver, currentTruck, DRIVING_CAMERAS, SYSTEM_CAMERAS, useDrive } from '../sim/driveStore.ts'
import { HEAD_SWITCH, headAt, LAMP } from '../sim/lamps.ts'
import DashHud, { Tells } from './Hud.tsx'
import { LampSymbol, type LampSymbolId } from './lampSymbols.tsx'
import { useLitLamps, useLive } from './useLive.ts'

const td = () => useDrive.getState()
const dr = currentDriver

/** The switches as latched now. */
const useLamps = () => useLive((_, d) => ({ lamps: d.sw.lamps }), { lamps: LAMP.auto as number }).lamps

const engineNow = () => {
  const t = currentTruck()
  return t?.engine.running ? 'running' : t && t.drive.key === 2 ? 'cranking' : 'off'
}

function EngineButton({ hotkey }: { hotkey?: string }) {
  const { engine } = useLive(() => ({ engine: engineNow() }), { engine: 'off' })
  return <Shared.EngineButton engine={engine} hotkey={hotkey} onClick={() => dr().startStop(!!currentTruck()?.engine.running)} />
}

function DayNightButton() {
  const night = useDrive((s) => s.night)
  return <Shared.DayNightButton night={night} onClick={() => td().setNight(!night)} />
}

function HazardButton({ hotkey }: { hotkey?: string }) {
  const lamps = useLamps(), lit = useLitLamps()
  return <Shared.HazardButton on={(lamps & LAMP.hazards) !== 0} lit={lit.turnL} hotkey={hotkey} onClick={() => dr().toggleLamp(LAMP.hazards)} />
}

/** The lamps with a switch of their own, in the tray: what each needs to light is in its words. */
const MORE: { bit: number; symbol: LampSymbolId; label: string; note: string; tone: string }[] = [
  { bit: LAMP.driving, symbol: 'driving', label: 'Driving', note: 'on the bull bar, with the main beam', tone: 'blue' },
  { bit: LAMP.roof, symbol: 'roof', label: 'Roof', note: 'with the main beam, instead of the bull bar’s', tone: 'blue' },
  { bit: LAMP.fog, symbol: 'fogFront', label: 'Front fog', note: 'with the side lamps or the dipped beam', tone: 'green' },
  { bit: LAMP.rearFog, symbol: 'fogRear', label: 'Rear fog', note: 'with the dipped beam or front fog', tone: 'amber' },
  { bit: LAMP.work, symbol: 'work', label: 'Work', note: 'behind the cab', tone: 'amber' },
  { bit: LAMP.beacon, symbol: 'beacon', label: 'Beacons', note: '', tone: 'orange' },
  { bit: LAMP.cab, symbol: 'cab', label: 'Cab', note: '', tone: 'amber' },
]

/** One button for every lamp: the head switch, main beam, and the rest in a panel under it. Its own symbol is the head switch's. */
function LampsButton({ keys }: { keys?: Keymap }) {
  const lamps = useLamps(), lit = useLitLamps()
  const at = headAt(lamps), head = HEAD_SWITCH[at].id
  const on = lit.main ? 'main lit' : lit.dipped || lit.position ? 'lit' : ''
  const k = (id: string) => keys?.name(id)
  const has = (bit: number) => (lamps & bit) !== 0
  return (
    <Shared.BarPop symbol={<><LampSymbol id={lit.main ? 'main' : head === 'side' ? 'side' : 'dipped'} />{head === 'auto' && <span className="lamp-badge" aria-hidden>A</span>}</>}
      buttonClass={`lamp head-${head} ${on}`} className="tk-lamps-pop" label={`Lamps: ${HEAD_SWITCH[at].label}`} title="Lamps">
      {() => (
        <>
          <h4>Headlamps {k('headlamps') && <kbd>{k('headlamps')}</kbd>}</h4>
          <Segmented label="Headlamp switch" value={at} onChange={(v) => dr().setHead(v)} options={HEAD_SWITCH.map((h, i) => [i, h.label] as const)} />
          <div className="bar-pop-grid">
            <button aria-pressed={has(LAMP.main)} className="blue" {...tap(() => dr().toggleLamp(LAMP.main))}>
              <LampSymbol id="main" />Main beam {k('mainBeam') && <kbd>{k('mainBeam')}</kbd>}</button>
            <button className="blue" aria-label="Flash the main beam (while held)" aria-pressed={has(LAMP.flash)}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); dr().flash(true) }} onLostPointerCapture={() => dr().flash(false)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); dr().flash(true) } }} onKeyUp={() => dr().flash(false)} onBlur={() => dr().flash(false)}>
              <LampSymbol id="main" />Flash (hold) {k('flash') && <kbd>{k('flash')}</kbd>}</button>
            <button aria-pressed={has(LAMP.hazards)} className="red" {...tap(() => dr().toggleLamp(LAMP.hazards))}>
              <LampSymbol id="hazard" />Hazards {k('hazardLamps') && <kbd>{k('hazardLamps')}</kbd>}</button>
          </div>
          <h4>More lamps</h4>
          <div className="bar-pop-grid">
            {MORE.map((m) => (
              <button key={m.bit} aria-pressed={has(m.bit)} className={m.tone} title={m.note ? `${m.label}: ${m.note}` : m.label} {...tap(() => dr().toggleLamp(m.bit))}>
                <LampSymbol id={m.symbol} />{m.label}</button>
            ))}
          </div>
        </>
      )}
    </Shared.BarPop>
  )
}

/** The speed, gear and revs between the indicator arrows, with what is lit or on under them (a phone); a laptop has the whole dashboard there. */
function Middle({ touch, compact, keys }: { touch?: boolean; compact: boolean; keys?: Keymap }) {
  const lamps = useLamps(), lit = useLitLamps()
  const now = useLive((t) => ({ kmh: Math.abs(Math.round(t.speedKmh)), gear: gearName(t.gearbox.gear), rpm: Math.round(t.rpm / 50) * 50 }), { kmh: 0, gear: 'N', rpm: 0 })
  const arrow = (side: 'left' | 'right') => {
    const bit = side === 'left' ? LAMP.left : LAMP.right
    return <Shared.TurnArrow side={side} lit={side === 'left' ? lit.turnL : lit.turnR} set={(lamps & bit) !== 0} onPress={() => dr().toggleLamp(bit)}
      hotkey={keys?.name(side === 'left' ? 'indicateLeft' : 'indicateRight')} />
  }
  return (
    <div className="td-cluster touch">
      {arrow('left')}
      <div className="td-cluster-mid">
        {touch ? <Shared.Hud touch speed={now.kmh} gear={now.gear} rpm={now.rpm} /> : <DashHud compact={compact} />}
        <Tells touch={touch} lit={lit} />
      </div>
      {arrow('right')}
    </div>
  )
}

/**
 * The truck's top bar (TRUCK_REVAMP.md 4.7), the car's with the truck's own things in it: settings; the speed and gear between
 * the indicator arrows; the engine, every lamp behind one button, the hazards, day or night; the camera, the replay and the reset.
 * On a narrow phone day or night, the hazards and the replay give way (they are also in Settings and behind the lamps' button).
 */
export default function TruckBar({ touch, compact, keys }: { touch?: boolean; compact: boolean; keys?: Keymap }) {
  const paused = useDrive((s) => s.paused)
  const menu = useDrive((s) => s.menu)
  const replay = useDrive((s) => !!s.replay)
  const scale = useDrive((s) => s.timeScale)
  const assist = useDrive((s) => s.assist)
  const camera = useDrive((s) => s.camera.mode)
  const k = (id: string) => keys?.name(id)
  return (
    <div className={`td-bar tk-tbar${touch ? ' touch' : ''}`} role="toolbar" aria-label="Test drive">
      <div className="td-bar-group" role="group" aria-label="Menu">
        <BarButton icon="settings" label="Settings" expanded={!!menu} onClick={() => td().setMenu(menu ? null : lastTab())} />
        {!touch && <BarButton icon={paused ? 'play' : 'pause'} label={paused ? 'Resume' : 'Pause'} hotkey={k('pause')} pressed={paused} className="pause" onClick={() => td().togglePause()} />}
        {!touch && <BarButton icon="keyboard" label="Keys and controller" className="keys" onClick={() => td().setMenu('controls')} />}
        {!touch && <button className="tk-btn tk-assist" title={`Mode: ${ASSIST_NAMES[assist]} (tap for the next; Realistic and Ultra Realistic change standing still in neutral)`}
          onClick={() => td().setAssist(ASSIST_ORDER[(ASSIST_ORDER.findIndex((a) => a === assist) + 1) % ASSIST_ORDER.length])}>{ASSIST_NAMES[assist]}</button>}
      </div>
      <div className="td-bar-hud"><Middle touch={touch} compact={compact} keys={keys} /></div>
      <div className="td-bar-group" role="group" aria-label="Engine and lamps">
        <EngineButton hotkey={k('ignition')} />
        <LampsButton keys={keys} />
        <HazardButton hotkey={k('hazardLamps')} />
        <DayNightButton />
      </div>
      <div className="td-bar-group" role="group" aria-label="View and replay">
        <Shared.CameraButton mode={camera} labels={CAMERA_LABELS} driving={DRIVING_CAMERAS} parts={SYSTEM_CAMERAS} onPick={(c) => td().pickCamera(c)} hotkey={k('driving')} />
        {!touch && <Shared.TimeScaleButton scale={scale} hotkey={k('slow')} onClick={() => td().cycleTimeScale()} />}
        <BarButton icon={replay ? 'play' : 'replay'} hotkey={k('replay')} pressed={replay} className="td-replay-button"
          onClick={() => (td().replay ? td().stopReplay() : td().startReplay())} label={replay ? 'Drive on' : `Replay the last ${REPLAY_SECONDS} s`} />
        <BarButton icon="reset" hotkey={k('recover')} className="td-reset" onClick={() => td().recover()} label="Reset: back on its wheels where it is" />
      </div>
    </div>
  )
}

