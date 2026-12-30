import { useEffect, useRef, useState } from 'react'
import { Icon, KeysPanel, tap, type Keymap } from '@openteardown/core/controls'
import SettingsFrame from '@openteardown/drive/ui/SettingsFrame.tsx'
import { Row, SCALE_NAMES, Segmented, Switch } from '@openteardown/drive/ui/settingsParts.tsx'
import { SteerRows } from '@openteardown/drive/ui/SteerRows.tsx'
import { chip, chipOf, currentGraphics, plainName, useGraphicsPrefs, type GraphicsChoice } from '../../../aster-a1/src/scene/graphics.ts'
import { ASSIST_HINTS, CAMERA_LABELS, currentDriver, DRIVING_CAMERAS, modeLock, SCALES, SPOTS, SYSTEM_CAMERAS, useDrive, type CameraMode } from '../sim/driveStore.ts'
import { Assist, ASSIST_NAMES, ASSIST_ORDER } from '../sim/assists.ts'
import { HEAD_SWITCH, headAt, LAMP } from '../sim/lamps.ts'
import { REPLAY_SECONDS } from '../sim/driveRecord.ts'
import { bindings, firstMoved, inputName, leverStick, PAD_AXES, PAD_LABELS, PAD_PEDALS, PAD_PRESSES, type PadAction, type PadRaw, usePadBindings } from '../sim/padBindings.ts'
import { firstPad } from './driveActions.ts'
import { CAN_BUZZ, useTouchPrefs } from './touchPrefs.ts'
import { runLap, useLap } from './truckLap.ts'

const td = () => useDrive.getState()
type Hint = (id: string) => string | undefined

const GRAPHICS: [GraphicsChoice, string][] = [['auto', 'Auto'], ['full', 'Full'], ['medium', 'Medium'], ['light', 'Light']]
const SCALE_SHORT: Record<number, string> = { 1: 'Real', 0.25: '¼', 0.1: '1/10' }

/**
 * The truck's settings (TRUCK_REVAMP.md 4.7): the car's five pages in the car's frame (packages/drive ui/), with the truck's rows.
 * The drive waits behind it.
 */
export default function TruckSettings({ keys, touch, onHelp }: { keys: Keymap; touch: boolean; onHelp?: () => void }) {
  const tab = useDrive((s) => s.menu)!
  const paused = useDrive((s) => s.paused)
  const k: Hint = (id) => (touch ? undefined : keys.name(id))
  const close = () => td().setMenu(null)
  return (
    <SettingsFrame tab={tab} onTab={(t) => td().setMenu(t)} onClose={close} touch={touch} paused={paused} onPause={() => td().togglePause()} pauseKey={k('pause')} onHelp={onHelp}>
      {tab === 'driving' && <DrivingPage touch={touch} k={k} onClose={close} />}
      {tab === 'camera' && <CameraPage k={k} />}
      {tab === 'world' && <WorldPage k={k} onClose={close} />}
      {tab === 'display' && <DisplayPage touch={touch} k={k} onClose={close} />}
      {tab === 'controls' && <ControlsPage keys={keys} touch={touch} onHelp={onHelp} />}
    </SettingsFrame>
  )
}

function DrivingPage({ touch, k, onClose }: { touch: boolean; k: Hint; onClose: () => void }) {
  const s = useDrive()
  // Said here as well: the road's messages are behind this page.
  const locked = ASSIST_ORDER.map(modeLock).find((l) => l !== '')
  const turns = <Row label="Real turns" hint="The wheel turns 5½ times from lock to lock, as the truck’s own; off, 2½ times">
    <Switch label="Real turns" checked={s.realTurns} onChange={s.setRealTurns} />
  </Row>
  return (
    <>
      {touch && (
        <section>
          <h3>Steering</h3>
          <SteerRows usePrefs={useTouchPrefs} hint="The on-screen wheel turns 450° each way" />
          {turns}
        </section>
      )}
      <section>
        <h3>Gearbox</h3>
        <Row label="Mode" wide hint={`${ASSIST_NAMES[s.assist]}: ${ASSIST_HINTS[s.assist]}`}>
          <Segmented label="Mode" value={s.assist} onChange={s.setAssist} options={ASSIST_ORDER.map((a) => [a, ASSIST_NAMES[a]] as const)} />
        </Row>
        {locked && <p className="td-menu-note" role="status">{locked}</p>}
        <Row label="Shift diagnostics" hotkey={k('diagnostics')} hint="At Ultra Realistic: the speed each gear needs, how far out you are, and how the last shift was done">
          <Switch label="Shift diagnostics" checked={s.diagnostics} onChange={s.setDiagnostics} />
        </Row>
        <Row label="Anti-stall" hint="At Realistic and Ultra Realistic: the clutch is held at the bite before the engine stalls">
          <Switch label="Anti-stall" checked={s.antiStall} onChange={s.setAntiStall} />
        </Row>
        {!touch && turns}
      </section>
      <section>
        <h3>The truck (a change starts a new drive)</h3>
        <Row label="Load" hint="Empty 14.2 t, half 22.2 t, full 30.2 t">
          <Segmented label="Load" value={s.ballast} onChange={s.setBallast} options={[[0, 'Empty'], [1, 'Half'], [2, 'Full']]} />
        </Row>
        <Row label="Guards" hint="Bull bar with driving lamps, stone, sump and side guards, rack">
          <Switch label="Guards" checked={s.guards} onChange={s.setGuards} />
        </Row>
        <Row label="Start cold" hint="The air tanks empty: the engine fills them in about five minutes">
          <Switch label="Start cold" checked={s.startCold} onChange={s.setStartCold} />
        </Row>
      </section>
      <section>
        <h3>Time and replay</h3>
        <Row label="Game speed" hotkey={k('slow')} hint="Slow motion, to watch the parts work">
          <Segmented label="Game speed" value={s.timeScale} onChange={(v) => useDrive.setState({ timeScale: v })}
            options={SCALES.map((v) => [v, SCALE_SHORT[v] ?? SCALE_NAMES[v] ?? `${v}×`] as const)} />
        </Row>
        <Row label="Replay" hotkey={k('replay')} hint={`The last ${REPLAY_SECONDS} seconds, from any camera`}>
          <button aria-pressed={!!s.replay} onClick={() => {
            if (s.replay) s.stopReplay()
            else s.startReplay()
            onClose()
          }}><Icon name={s.replay ? 'play' : 'replay'} />{s.replay ? 'Drive on' : 'Replay'}</button>
        </Row>
      </section>
    </>
  )
}

function CameraPage({ k }: { k: Hint }) {
  const mode = useDrive((s) => s.camera.mode)
  const tile = (c: CameraMode) => (
    <button key={c} role="radio" aria-checked={mode === c} onClick={() => td().pickCamera(c)}>{CAMERA_LABELS[c]}</button>
  )
  return (
    <>
      <section>
        <h3>Driving cameras {k('driving') && <kbd>{k('driving')}</kbd>}</h3>
        <div className="td-tiles" role="radiogroup" aria-label="Driving camera">{DRIVING_CAMERAS.map(tile)}</div>
      </section>
      <section>
        <h3>Parts, seen through the body {k('system') && <kbd>{k('system')}</kbd>}</h3>
        <div className="td-tiles" role="radiogroup" aria-label="Parts camera">{SYSTEM_CAMERAS.map(tile)}</div>
        <p className="td-menu-note">Drag on the road to look round; the mouse wheel, or two fingers, move in and out.</p>
      </section>
    </>
  )
}

/** The lamps' switches as the driver left them, drawn again after each press (the drive waits, so nothing else moves them). */
function useLampSwitches() {
  const [, again] = useState(0)
  const d = currentDriver()
  const act = (fn: () => void) => () => {
    fn()
    again((n) => n + 1)
  }
  return { lamps: d.sw.lamps, d, act }
}

function WorldPage({ k, onClose }: { k: Hint; onClose: () => void }) {
  const night = useDrive((s) => s.night)
  const spot = useDrive((s) => s.spot)
  const { lamps, d, act } = useLampSwitches()
  const lamp = (label: string, bit: number, key?: string, hint?: string) => (
    <Row label={label} hotkey={key ? k(key) : undefined} hint={hint}>
      <Switch label={label} checked={(lamps & bit) !== 0} onChange={act(() => d.toggleLamp(bit))} />
    </Row>
  )
  return (
    <>
      <section>
        <h3>Time of day</h3>
        <Segmented label="Time of day" value={night} onChange={(v) => td().setNight(v)}
          options={[[false, <><Icon name="sun" />Day</>], [true, <><Icon name="moon" />Night</>]]} />
      </section>
      <section>
        <h3>Lamps</h3>
        <Row label="Headlamp switch" hotkey={k('headlamps')} hint="Auto: daytime strips by day, dipped by night" wide>
          <Segmented label="Headlamp switch" value={headAt(lamps)} onChange={(v) => act(() => d.setHead(v))()} options={HEAD_SWITCH.map((h, i) => [i, h.label] as const)} />
        </Row>
        {lamp('Main beam', LAMP.main, 'mainBeam', 'Needs the dipped headlamps on')}
        {lamp('Hazard lamps', LAMP.hazards, 'hazardLamps')}
        <p className="td-menu-note">The driving, roof, fog, work and cab lamps and the beacons are under the lamps’ button at the top.</p>
      </section>
      <section>
        <h3>Places</h3>
        <div className="td-tiles places">
          {Object.entries(SPOTS).map(([id, p]) => (
            <button key={id} aria-pressed={spot === id} onClick={() => { td().goTo(id); onClose() }}><Icon name="flag" />{p.label}{k('home') && id === 'yard' && <kbd>{k('home')}</kbd>}</button>
          ))}
        </div>
        <Row label="Reset the truck" hotkey={k('recover')} hint="Back on its wheels where it is">
          <button onClick={() => { td().recover(); onClose() }}><Icon name="reset" />Reset</button>
        </Row>
      </section>
    </>
  )
}

function DisplayPage({ touch, k, onClose }: { touch: boolean; k: Hint; onClose: () => void }) {
  const graphics = useGraphicsPrefs((s) => s.graphics)
  useGraphicsPrefs((s) => s.learned) // a level Auto has gone down to shows here as well
  const lap = useLap()
  const sound = useDrive((s) => s.sound), volume = useDrive((s) => s.volume)
  const buzz = useTouchPrefs((s) => s.buzz), engineBuzz = useTouchPrefs((s) => s.engineBuzz)
  const builtIn = chipOf(chip()) === 'built-in'
  return (
    <>
      <section>
        <h3>Graphics</h3>
        <Row label="Quality" wide hint={<>Auto measures how fast this device draws, and follows the frame rate from there. The sharpness adapts at every level;
          leaves and textures change the next time the drive is opened. The Aster A1 uses the same choice.</>}>
          <Segmented label="Graphics quality" value={graphics} onChange={(v) => useGraphicsPrefs.getState().setGraphics(v)}
            options={GRAPHICS.map(([v, label]) => [v, v === 'auto' ? <>{label} <small>({currentGraphics('auto').level})</small></> : label] as const)} />
        </Row>
        <Row label="Show performance" hint="What each frame costs, in the corner">
          <Switch label="Show performance" checked={lap.show} onChange={(show) => useLap.setState({ show })} />
        </Row>
        {lap.show && (
          <Row label="Phone report" wide hint="Carries the truck round every road by itself (about 4 minutes) and sends the figures to the computer this page came from; a hosted copy shares them.">
            <div className="td-menu-buttons"><button disabled={lap.running} onClick={() => { onClose(); void runLap() }}>Run the lap</button></div>
          </Row>
        )}
        {chip() && <p className="td-menu-note">Drawn by {plainName(chip())}{!touch && builtIn && ', built into the processor'}.</p>}
      </section>
      <section>
        <h3>Sound and feel</h3>
        <Row label="Sound" hotkey={k('sound')} hint="The engine, gearbox, air and tyres">
          <Switch label="Sound" checked={sound} onChange={(v) => td().setSound(v)} />
        </Row>
        <Row label="Volume">
          <input type="range" min={0} max={1} step={0.05} value={volume} disabled={!sound} aria-label="Volume" onChange={(e) => td().setVolume(Number(e.target.value))} />
        </Row>
        {touch && CAN_BUZZ && (
          <>
            <Row label="Buzz on knocks" hint="The phone buzzes as a gear grinds or goes in">
              <Switch label="Buzz on knocks" checked={buzz} onChange={(v) => useTouchPrefs.getState().setBuzz(v)} />
            </Row>
            <Row label="Engine vibration" hint="Follows the revs">
              <Switch label="Engine vibration" checked={engineBuzz} onChange={(v) => useTouchPrefs.getState().setEngineBuzz(v)} />
            </Row>
          </>
        )}
        <p className="td-menu-note">The air brakes&rsquo; hiss: <a href="https://freesound.org/people/InspectorJ/sounds/361546/" target="_blank" rel="noreferrer">&ldquo;Bus, Air Brake, A&rdquo;</a> by
          InspectorJ (Freesound), <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>, cut and with its low end removed.</p>
      </section>
    </>
  )
}

const KEYS_NOTE = 'Drag on the view to look round; the mouse wheel moves in and out. Pressing a key another control has takes it from that control.'

function ControlsPage({ keys, touch, onHelp }: { keys: Keymap; touch: boolean; onHelp?: () => void }) {
  const assist = useDrive((s) => s.assist)
  return (
    <>
      <section>
        <h3>How to drive</h3>
        {onHelp && (
          <Row label="The thumbs’ layout" hint="Where everything is, and pulling away"><button {...tap(onHelp)}><Icon name="help" />Show</button></Row>
        )}
        <Help assist={assist} touch={touch} />
      </section>
      {!touch && (
        <section>
          <h3>Keyboard</h3>
          <KeysPanel keymap={keys} note={KEYS_NOTE} />
        </section>
      )}
      <section>
        <h3>Gamepad</h3>
        <PadPanel />
      </section>
    </>
  )
}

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
  const input = (a: PadAction) => (
    <>
      <button className={waiting === a ? 'waiting' : ''} aria-label={`${PAD_LABELS[a]}: ${waiting === a ? 'press or push' : inputName(map[a])}`} onClick={() => setWaiting(waiting === a ? null : a)}>
        {waiting === a ? 'press or push…' : inputName(map[a])}
      </button>
      {map[a] && <button className="tk-unbind" aria-label={`No input for ${PAD_LABELS[a]}`} onClick={() => usePadBindings.getState().set(a, null)}>×</button>}
    </>
  )
  const row = (a: PadAction) => <div key={a}><dt>{PAD_LABELS[a]}</dt><dd>{input(a)}</dd></div>
  return (
    <>
    <Row label="Gear lever stick" hint="The knob on the screen follows this stick. If the steering is on it, the steering moves to the other one">
      <Segmented label="Gear lever stick" value={leverStick(map)} onChange={(v) => usePadBindings.getState().setLeverStick(v)} options={[[0, 'Left'], [1, 'Right']]} />
    </Row>
    <Row label="Camera on the same stick" hint="Hold this button and the stick looks round until you let go; click it and the stick stays the camera’s until the next click">
      <div className="td-menu-buttons">{input('stickCamera')}</div>
    </Row>
    <div className="dock-keys tk-pad">
      <p>{connected ? 'A pad is connected.' : 'No pad found: connect one and press a button on it.'} Press a control's input, then the
        button, trigger or stick direction you want for it.</p>
      <dl>
        {[...PAD_PEDALS, ...PAD_AXES, ...PAD_PRESSES.filter((p) => p !== 'stickCamera')].map(row)}
      </dl>
      <button disabled={Object.keys(chosen).length === 0} onClick={() => usePadBindings.getState().reset()}>Reset to defaults</button>
    </div>
    </>
  )
}

function Help({ assist, touch }: { assist: number; touch: boolean }) {
  return (
    <div className="tk-help">
      <p>The Titan has an 18-speed range-splitter gearbox: a lever with six slots (R, L and four that are 1 to 4 or 5 to 8) and two switches
        you set beforehand. <b>Range</b>{touch ? '' : <> (<kbd>Z</kbd>)</>} picks LOW (L, 1 to 4) or HIGH (5 to 8) and goes over as the lever passes
        neutral. <b>Split</b>{touch ? '' : <> (<kbd>X</kbd>)</>} picks L or H, the low or high half, in any gear and goes over as you ease the accelerator; it needs
        no clutch. A switch pulses while the gearbox has yet to follow. 3H is third, high half.</p>
      <ol>
        <li>It starts parked on its spring brakes: {touch ? 'tap (P) under the gate to release them' : <><kbd>Space</kbd> releases them</>}.</li>
        {assist === Assist.automatic && <li>Automatic: the lever is the selector. {touch ? 'Tap + or drag the knob up to D' : <>Press <kbd>1</kbd> or <kbd>E</kbd> for drive</>}, then
          accelerate; {touch ? 'R' : <kbd>R</kbd>} reverses. + and − ask for one gear up or down.</li>}
        {assist === Assist.helped && <li>Helped: {touch ? 'tap +' : <>press <kbd>E</kbd> (+)</>} for a starting gear, then accelerate; the clutch
          lets in by itself. + and − step through the 18 gears; you may also move the lever and press Range and Split yourself.</li>}
        {assist === Assist.real && <li>Realistic: clutch down ({touch ? 'hold its strip, slide down to let it up' : <>hold <kbd>Shift</kbd></>}), lever to 1
          ({touch ? 'tap + or drag it' : <><kbd>E</kbd> or <kbd>1</kbd></>}), then let the clutch up with a little accelerator. Every main shift is the same: clutch down, next slot
          ({touch ? '+ or −' : <><kbd>E</kbd> up, <kbd>Q</kbd> down, or <kbd>1</kbd> to <kbd>5</kbd></>}), clutch up; the revs are matched for you. From 4 to 5, set Range to HIGH while still
          in 4, then shift; from 5 to 4, set it to LOW. To split, set Split and lift off the accelerator for a moment. Press the clutch before you stop, or
          the engine stalls.</li>}
        {assist === Assist.ultra && <li>Ultra Realistic: clutch to the floor ({touch ? 'hold its strip, slide down to let it up' : <kbd>Shift</kbd>}), lever into a slot ({touch ? 'drag the knob' : <>
          <kbd>1</kbd> to <kbd>5</kbd>, <kbd>R</kbd></>}), and let the clutch up slowly with a little accelerator. To change up: accelerator off, clutch, neutral
          {touch ? '' : <> (<kbd>N</kbd>)</>}, clutch up, let the revs fall to the new gear&rsquo;s, clutch, into the slot, clutch up. To change down, blip the accelerator in
          neutral instead of waiting. Or float it, as drivers do: ease off, lever out without the clutch, and in as the revs meet. Too far out it grinds or is
          kicked back, and that wears the teeth. On the move, keep the clutch off the floor: there the clutch brake stops the input shaft.
          {touch ? ' Shift diagnostics, in Driving,' : <> <kbd>;</kbd></>} shows the figures.</li>}
        <li>Off road: the locks ({touch ? 'the ↕ button' : <kbd>J</kbd>}) and front drive ({touch ? 'the same' : <kbd>O</kbd>}) go
          in at a crawl or standing still. Take them out on firm roads.</li>
        <li>Down hills: the engine brake ({touch ? 'EB' : <kbd>B</kbd>}) saves the drums.</li>
      </ol>
    </div>
  )
}
