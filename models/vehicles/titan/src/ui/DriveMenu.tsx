import { useEffect, useRef, useState } from 'react'
import { KeysPanel, type Keymap } from '@openteardown/core/controls'
import { ASSIST_HINTS, CAMERA_LABELS, CAMERAS, SPOTS, useDrive } from '../sim/driveStore.ts'
import { ASSIST_NAMES } from '../sim/assists.ts'
import { bindings, firstMoved, inputName, PAD_AXES, PAD_LABELS, PAD_PEDALS, PAD_PRESSES, type PadAction, type PadRaw, usePadBindings } from '../sim/padBindings.ts'
import { firstPad } from './driveActions.ts'
import { runLap, useLap } from './truckLap.ts'

type Tab = 'drive' | 'camera' | 'keys' | 'pad' | 'help'

/**
 * The test drive's menu (the drive waits behind it): how much help, the load, a cold start, anti-stall, where to start, the
 * camera, the keys and the pad (every control can be given another key or pad input), and how to drive.
 */
export default function DriveMenu({ keys, touch }: { keys: Keymap; touch: boolean }) {
  const [tab, setTab] = useState<Tab>('drive')
  const s = useDrive()
  const lap = useLap()
  const close = () => s.setMenu(false)
  return (
    <div className="tk-menu" role="dialog" aria-label="Test drive menu">
      <div className="tk-menu-tabs" role="tablist">
        {(['drive', 'camera', 'keys', 'pad', 'help'] as Tab[]).filter((t) => !(touch && t === 'keys')).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{TAB_NAMES[t]}</button>
        ))}
        <span className="tk-menu-spacer" />
        <button className="tk-menu-close" onClick={close} aria-label="Close the menu">Drive on</button>
      </div>
      <div className="tk-menu-body">
        {tab === 'drive' && (
          <>
            <fieldset className="tk-choice">
              <legend>Help</legend>
              {ASSIST_NAMES.map((n, i) => (
                <label key={n}><input type="radio" name="assist" checked={s.assist === i} onChange={() => s.setAssist(i)} />
                  <b>{n}</b> <span>{ASSIST_HINTS[i]}</span></label>
              ))}
            </fieldset>
            <fieldset className="tk-choice">
              <legend>Load (a new drive)</legend>
              {['Empty', 'Half ballast', 'Full ballast'].map((n, i) => (
                <label key={n}><input type="radio" name="ballast" checked={s.ballast === i} onChange={() => s.setBallast(i)} /> {n}</label>
              ))}
            </fieldset>
            <label className="tk-check"><input type="checkbox" checked={s.guards} onChange={(e) => s.setGuards(e.target.checked)} />
              Guards: bull bar with driving lamps, stone, sump and side guards, rack (a new drive)</label>
            <label className="tk-check"><input type="checkbox" checked={s.night} onChange={(e) => s.setNight(e.target.checked)} />
              Night</label>
            <label className="tk-check"><input type="checkbox" checked={s.startCold} onChange={(e) => s.setStartCold(e.target.checked)} />
              Start cold: the air tanks empty (the engine fills them in about five minutes)</label>
            <label className="tk-check"><input type="checkbox" checked={s.antiStall} onChange={(e) => s.setAntiStall(e.target.checked)} />
              Anti-stall (at Real: the clutch held at the bite before the engine stalls)</label>
            <label className="tk-check"><input type="checkbox" checked={s.sound} onChange={(e) => s.setSound(e.target.checked)} />
              Sound</label>
            <label className="tk-check tk-volume">Volume
              <input type="range" min={0} max={1} step={0.05} value={s.volume} disabled={!s.sound} aria-label="Volume"
                onChange={(e) => s.setVolume(Number(e.target.value))} /></label>
            <fieldset className="tk-choice">
              <legend>Phone report</legend>
              <label className="tk-check"><input type="checkbox" checked={lap.show} onChange={(e) => useLap.setState({ show: e.target.checked })} />
                Show performance (frame time, draws, physics)</label>
              <button className="tk-run-lap" disabled={lap.running} onClick={() => { close(); void runLap() }}>
                Run the lap</button>
              <span className="tk-note"> The truck is carried round every road (about 4 minutes) and the figures go to the laptop, or
                Share report sends them from a hosted copy.</span>
            </fieldset>
            <fieldset className="tk-choice tk-places">
              <legend>Start from</legend>
              {Object.entries(SPOTS).map(([id, p]) => (
                <button key={id} aria-pressed={s.spot === id} onClick={() => { s.goTo(id); close() }}>{p.label}</button>
              ))}
            </fieldset>
          </>
        )}
        {tab === 'camera' && (
          <fieldset className="tk-choice tk-places">
            <legend>Camera</legend>
            {CAMERAS.map((c) => (
              <button key={c} aria-pressed={s.camera.mode === c} onClick={() => { s.setCamera({ mode: c, yaw: 0, pitch: 0, zoom: 1 }); close() }}>
                {CAMERA_LABELS[c]}
              </button>
            ))}
            <p className="tk-note">Drag on the road to look round; the mouse wheel moves in and out.</p>
          </fieldset>
        )}
        {tab === 'keys' && <KeysPanel keymap={keys} note="Pressing a key another control has takes it from that control." />}
        {tab === 'pad' && <PadPanel />}
        {tab === 'help' && <Help assist={s.assist} touch={touch} />}
      </div>
    </div>
  )
}

const TAB_NAMES: Record<Tab, string> = { drive: 'Drive', camera: 'Camera', keys: 'Keys', pad: 'Pad', help: 'How to drive' }

/** The pad's controls: press Change, then the button (or push the stick or trigger) wanted. */
function PadPanel() {
  const chosen = usePadBindings((s) => s.chosen)
  const map = bindings(chosen)
  const [waiting, setWaiting] = useState<PadAction | null>(null)
  const [connected, setConnected] = useState(!!firstPad())
  const rest = useRef<PadRaw | null>(null)
  useEffect(() => {
    const id = setInterval(() => setConnected(!!firstPad()), 500)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (!waiting) return
    let raf = 0
    const snap = (p: PadRaw) => ({ buttons: p.buttons.map((b) => ({ value: b.value, pressed: b.pressed })), axes: [...p.axes] })
    const p0 = firstPad()
    rest.current = p0 ? snap(p0) : null
    const look = () => {
      raf = requestAnimationFrame(look)
      const p = firstPad()
      if (!p) return
      const moved = firstMoved(p, rest.current)
      if (moved) {
        usePadBindings.getState().set(waiting, moved)
        setWaiting(null)
      }
    }
    raf = requestAnimationFrame(look)
    return () => cancelAnimationFrame(raf)
  }, [waiting])
  const row = (a: PadAction) => (
    <div key={a}>
      <dt>{PAD_LABELS[a]}</dt>
      <dd>
        <button className={waiting === a ? 'waiting' : ''} onClick={() => setWaiting(waiting === a ? null : a)}>
          {waiting === a ? 'press or push…' : inputName(map[a])}
        </button>
        {map[a] && <button className="tk-unbind" aria-label={`No input for ${PAD_LABELS[a]}`} onClick={() => usePadBindings.getState().set(a, null)}>×</button>}
      </dd>
    </div>
  )
  return (
    <div className="tk-pad">
      <p>{connected ? 'A pad is connected.' : 'No pad found: connect one and press a button on it.'} Press a control's input, then the
        button, trigger or stick direction you want for it.</p>
      <dl>
        {[...PAD_PEDALS, ...PAD_AXES, ...PAD_PRESSES].map(row)}
      </dl>
      <button disabled={Object.keys(chosen).length === 0} onClick={() => usePadBindings.getState().reset()}>Reset to defaults</button>
    </div>
  )
}

function Help({ assist, touch }: { assist: number; touch: boolean }) {
  return (
    <div className="tk-help">
      <p>The Titan is an 8x8 with an 18-speed range-splitter box: a lever with six slots (R, L and four that are 1 to 4 or 5 to 8),
        and two buttons beside it. Range{touch ? '' : <> (<kbd>Z</kbd>)</>} picks 1 to 4 or 5 to 8, and goes over as the lever passes neutral.
        Split{touch ? '' : <> (<kbd>X</kbd>)</>} picks the low or high half of any gear, and goes over as you ease the accelerator or dip the
        clutch. A button pulses while the gearbox has yet to follow. The gear reads as drivers say it: 3H is third, high split.</p>
      <ol>
        <li>It starts parked on its spring brakes: {touch ? 'Switches, then tap Parked to release them' : <><kbd>Space</kbd> releases them</>}.</li>
        {assist === 2 && <li>Automatic: the lever is the selector. {touch ? 'Drag the knob up to D' : <>Press <kbd>1</kbd> for drive</>}, then
          accelerate; {touch ? 'R' : <kbd>R</kbd>} reverses. + and − ask for one gear up or down.</li>}
        {assist === 1 && <li>Helped: {touch ? 'tap +' : <>press <kbd>E</kbd> (+)</>} for a starting gear, then accelerate; the clutch
          lets in by itself. + and − step through the 18 gears; you may also move the lever and press Range and Split yourself.</li>}
        {assist === 0 && <li>Real: clutch down ({touch ? 'the clutch bar' : <kbd>Shift</kbd>}), lever into a slot ({touch ? 'drag the knob' : <>
          <kbd>1</kbd> to <kbd>5</kbd>, <kbd>R</kbd></>}), let the clutch up slowly with a little accelerator. To change up:
          accelerator off, clutch, neutral, clutch up, let the revs fall to the new gear's, clutch, into the slot. Watch the
          match meter: in within its green window the collar slides in. Easier, as drivers do: accelerator off, lever to neutral
          without the clutch, and into the next slot as the revs fall.</li>}
        <li>Off road: the locks ({touch ? 'Switches' : <><kbd>L</kbd> and <kbd>K</kbd></>}) and front drive ({touch ? 'Switches' : <kbd>F</kbd>}) go
          in at a crawl or standing still. Take them out on firm roads.</li>
        <li>Down hills: the engine brake stalk ({touch ? 'Switches' : <><kbd>B</kbd> and <kbd>G</kbd></>}) saves the drums.</li>
      </ol>
    </div>
  )
}
