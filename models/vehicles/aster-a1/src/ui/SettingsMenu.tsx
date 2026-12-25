import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Icon, KeysPanel, type IconName, type Keymap } from '@openteardown/core/controls'
import { CAMERA_LABELS, DRIVING_CAMERAS, SPOTS, SYSTEM_CAMERAS, useTestDrive, type CameraMode } from '../sim/testDriveStore.ts'
import { TIME_SCALES } from '../sim/testDriveLogic.ts'
import { HEAD_LABELS, HEAD_SWITCH } from '../sim/lights.ts'
import { chip, chipOf, currentGraphics, plainName, useGraphicsPrefs, type GraphicsChoice } from '../scene/graphics.ts'
import PadPanel from './PadPanel.tsx'
import { Row, SCALE_NAMES, Segmented, Switch } from './settingsParts.tsx'
import { useFound } from '../sim/found.ts'
import { askForTilt, centreTilt } from './tilt.ts'
import { CAN_BUZZ, useTouchPrefs } from './touchPrefs.ts'
import { runLap, useLap } from './phoneLap.ts'
import { BUG_RECORDER, save as saveBug, useBugs } from './bugReport.ts'

const td = () => useTestDrive.getState()

export type MenuTab = 'driving' | 'camera' | 'world' | 'display' | 'controls'

/** The menu's pages, in the order a player looks for them: how the car drives, what is seen, where and when, how it looks and sounds, the keys. */
const TABS: { id: MenuTab; label: string; icon: IconName }[] = [
  { id: 'driving', label: 'Driving', icon: 'wheel' },
  { id: 'camera', label: 'Camera', icon: 'camera' },
  { id: 'world', label: 'World', icon: 'map' },
  { id: 'display', label: 'Display & sound', icon: 'display' },
  { id: 'controls', label: 'Controls', icon: 'gamepad' },
]

const GRAPHICS: [GraphicsChoice, string][] = [['auto', 'Auto'], ['full', 'Full'], ['medium', 'Medium'], ['light', 'Light']]
const SCALE_SHORT: Record<number, string> = { 1: 'Real', 0.25: '¼', 0.1: '1/10' }

let opened: MenuTab = 'driving'
/** The page the menu was last left on, this visit. */
export const lastTab = () => opened

/**
 * The test drive's settings as a game's options menu (2026-12-22, replacing the long list of groups): a rail of pages
 * at the left (Driving, Camera, World, Display & sound, Controls), each a column of settings with the name at the
 * left and the control at the right; pause or resume, and on a phone how to drive, at the top. The same menu on a
 * laptop (over the middle of the view) and a phone (filling the height).
 */
export default function SettingsMenu({ tab, onTab, onClose, touch, keys, onHelp }: {
  tab: MenuTab
  onTab: (tab: MenuTab) => void
  onClose: () => void
  touch?: boolean
  keys?: Keymap
  onHelp?: () => void
}) {
  const paused = useTestDrive((s) => s.paused)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    opened = tab
  }, [tab])
  // The focus goes into the menu, so the keyboard works it straight away.
  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
  }, [])
  const onTabKey = (e: ReactKeyboardEvent) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const i = (TABS.findIndex((t) => t.id === tab) + step + TABS.length) % TABS.length
    onTab(TABS[i].id)
    panel.current?.querySelector<HTMLElement>(`#td-tab-${TABS[i].id}`)?.focus()
  }
  const k = (id: string) => keys?.name(id)

  // At the top of the page, over everything (the explorer's own buttons included); in full screen too, since the
  // whole page is.
  return createPortal(
    <div className={touch ? 'td-menu-backdrop touch' : 'td-menu-backdrop'} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="td-menu" role="dialog" aria-modal="true" aria-label="Settings" ref={panel}>
        <header className="td-menu-head">
          <Icon name="settings" />
          <h2>Settings</h2>
          <span className="td-menu-crumb">{TABS.find((t) => t.id === tab)?.label}</span>
          <span className="td-menu-spacer" />
          <button className="td-menu-action" aria-pressed={paused} onClick={() => td().togglePause()}>
            <Icon name={paused ? 'play' : 'pause'} />{paused ? 'Resume' : 'Pause'}{k('pause') && <kbd>{k('pause')}</kbd>}
          </button>
          {onHelp && (
            <button className="td-menu-action" onClick={onHelp} aria-label="How to drive"><Icon name="help" /><span className="label-long">How to drive</span></button>
          )}
          <button className="icon-button td-menu-close" aria-label="Close settings" title="Close settings" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="td-menu-tabs" role="tablist" aria-orientation="vertical" aria-label="Settings pages" onKeyDown={onTabKey}>
          {TABS.map((t) => (
            <button key={t.id} id={`td-tab-${t.id}`} role="tab" aria-selected={tab === t.id} aria-controls="td-tab-page"
              tabIndex={tab === t.id ? 0 : -1} onClick={() => onTab(t.id)} title={t.label}>
              <Icon name={t.icon} /><span>{t.label}</span>
            </button>
          ))}
        </div>
        <div className="td-menu-page" id="td-tab-page" role="tabpanel" aria-labelledby={`td-tab-${tab}`} key={tab}>
          {tab === 'driving' && <DrivingPage touch={touch} k={k} />}
          {tab === 'camera' && <CameraPage k={k} />}
          {tab === 'world' && <WorldPage k={k} />}
          {tab === 'display' && <DisplayPage touch={touch} k={k} onClose={onClose} />}
          {tab === 'controls' && <ControlsPage keys={keys} onHelp={onHelp} />}
        </div>
      </div>
    </div>
  , document.body)
}

type Hint = (id: string) => string | undefined

function DrivingPage({ touch, k }: { touch?: boolean; k: Hint }) {
  const abs = useTestDrive((s) => s.abs)
  const antiStall = useTestDrive((s) => s.antiStall)
  const carLoad = useTestDrive((s) => s.carLoad)
  const timeScale = useTestDrive((s) => s.timeScale)
  const replay = useTestDrive((s) => !!s.replay)
  const moments = useTestDrive((s) => s.moments)
  const steer = useTouchPrefs((s) => s.steer)
  const reverse = useTouchPrefs((s) => s.reverse)
  const [tiltRefused, setTiltRefused] = useState(false)
  return (
    <>
      {touch && (
        <section>
          <h3>Steering</h3>
          <Row label="Steer with" hint={tiltRefused ? <span className="warn">This browser did not allow reading the tilt.</span> : 'The on-screen wheel turns 450° each way'}>
            <Segmented label="Steer with" value={steer} options={[['wheel', 'Wheel'], ['tilt', 'Tilt']]} onChange={async (v) => {
              if (v === 'wheel') return useTouchPrefs.getState().setSteer('wheel')
              const ok = await askForTilt()
              setTiltRefused(!ok)
              if (ok) useTouchPrefs.getState().setSteer('tilt')
            }} />
          </Row>
          {steer === 'tilt' && (
            <>
              <Row label="Straight ahead" hint="Hold the phone as it is now, then tap"><button onClick={centreTilt}>Centre</button></Row>
              <Row label="Reverse tilt" hint="For phones that report it mirrored">
                <Switch label="Reverse tilt" checked={reverse} onChange={(v) => useTouchPrefs.getState().setReverse(v)} />
              </Row>
            </>
          )}
        </section>
      )}
      <section>
        <h3>Driving aids</h3>
        <Row label="ABS" hotkey={k('abs')} hint="Keeps the wheels turning under hard braking">
          <Switch label="ABS" checked={abs} onChange={(v) => td().setAbs(v)} />
        </Row>
        <Row label="Clutch anti-stall" hint="Helps the clutch up; off, it is all yours">
          <Switch label="Clutch anti-stall" checked={antiStall} onChange={(v) => td().setAntiStall(v)} />
        </Row>
        <Row label="Load" hint="Who rides along: heavier, the car sits lower, leans more and stops longer">
          <Segmented label="Load" value={carLoad} onChange={(v) => td().setCarLoad(v)}
            options={[['driver', 'Driver'], ['passenger', '+ passenger'], ['full', 'Full + luggage']]} />
        </Row>
      </section>
      <section>
        <h3>Time and replay</h3>
        <Row label="Game speed" hotkey={k('slow')} hint="Slow motion, to watch the parts work">
          <Segmented label="Game speed" value={timeScale} onChange={(v) => td().setTimeScale(v)}
            options={TIME_SCALES.map((s) => [s, SCALE_SHORT[s] ?? SCALE_NAMES[s] ?? `${s}×`] as const)} />
        </Row>
        <Row label="Replay" hotkey={k('replay')} hint="The last 12 seconds, from any camera">
          <button aria-pressed={replay} onClick={() => td().toggleReplay()}>
            <Icon name={replay ? 'play' : 'replay'} />{replay ? 'Drive on' : 'Replay'}
          </button>
        </Row>
        <Row label="Moments" hint="Jumps, slides and knocks, listed under Readouts">
          <Switch label="Moments" checked={moments} onChange={(v) => td().setMoments(v)} />
        </Row>
      </section>
    </>
  )
}

function CameraPage({ k }: { k: Hint }) {
  const mode = useTestDrive((s) => s.camera.mode)
  const pip = useTestDrive((s) => s.pip)
  const xray = useTestDrive((s) => s.xray)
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
      </section>
      <section>
        <h3>Corner window</h3>
        <Row label="Shows" hotkey={k('pip')} hint="A second camera in the corner while you drive">
          <select aria-label="Camera in the corner window" value={pip.on ? pip.inset.mode : ''}
            onChange={(e) => td().setPip(e.target.value ? (e.target.value as CameraMode) : null)}>
            <option value="">Off</option>
            <optgroup label="Parts">{SYSTEM_CAMERAS.map((c) => <option key={c} value={c}>{CAMERA_LABELS[c]}</option>)}</optgroup>
            <optgroup label="Driving">{DRIVING_CAMERAS.map((c) => <option key={c} value={c}>{CAMERA_LABELS[c]}</option>)}</optgroup>
          </select>
        </Row>
        {pip.on && (
          <Row label="Swap" hotkey={k('swap')} hint="The corner's camera in the main view, and back">
            <button onClick={() => td().swapPip()}><Icon name="swap" />Swap</button>
          </Row>
        )}
        <Row label="See-through body" hint="The body drawn faintly, the parts inside solid">
          <Switch label="See-through body" checked={xray} onChange={(v) => td().setXray(v)} />
        </Row>
      </section>
    </>
  )
}

function WorldPage({ k }: { k: Hint }) {
  const night = useTestDrive((s) => s.night)
  const lights = useTestDrive((s) => s.lights)
  return (
    <>
      <section>
        <h3>Time of day</h3>
        <Segmented label="Time of day" value={night} onChange={(v) => td().setNight(v)}
          options={[[false, <><Icon name="sun" />Day</>], [true, <><Icon name="moon" />Night</>]]} />
      </section>
      <section>
        <h3>Lamps</h3>
        <Row label="Headlamp switch" hotkey={k('headlamps')} hint="Auto: daytime lamps by day, dipped by night, with the engine running" wide>
          <Segmented label="Headlamp switch" value={lights.head} onChange={(v) => td().setHeadlamps(v)}
            options={HEAD_SWITCH.map((h) => [h, HEAD_LABELS[h]] as const)} />
        </Row>
        <Row label="Main beam" hotkey={k('mainBeam')} hint="Needs the dipped headlamps on">
          <Switch label="Main beam" checked={lights.main} onChange={(v) => td().setMainBeam(v)} />
        </Row>
        <Row label="Hazard lamps" hotkey={k('hazards')}>
          <Switch label="Hazard lamps" checked={lights.hazards} onChange={() => td().toggleHazards()} />
        </Row>
        <Row label="Rear fog lamp">
          <Switch label="Rear fog lamp" checked={lights.fog} onChange={(v) => td().setFogLamp(v)} />
        </Row>
      </section>
      <section>
        <h3>Places</h3>
        <div className="td-tiles places">
          {Object.entries(SPOTS).map(([id, s]) => (
            <button key={id} onClick={() => td().jumpTo(id)}>
              <Icon name="flag" />{s.label}{k(id) && <kbd>{k(id)}</kbd>}
            </button>
          ))}
        </div>
        <Row label="Reset the car" hotkey={k('recover')} hint="On a road: back on its wheels where it is; off it, to the nearest road">
          <button onClick={() => td().recover()}><Icon name="reset" />Reset</button>
        </Row>
      </section>
      <SightsFound />
    </>
  )
}

/** The sights found (task 10 phase 3, provisional): the card on or off, and starting again. */
function SightsFound() {
  const on = useFound((s) => s.on)
  const count = useFound((s) => s.seen.length)
  const total = useFound((s) => s.sights.length)
  return (
    <section>
      <h3>Sights</h3>
      <Row label="Card when a sight is found" hint={total ? `${count} of ${total} found` : 'Drive near the ruins, the lighthouse, the wrecks and the rest'}>
        <Switch label="Card when a sight is found" checked={on} onChange={(v) => useFound.getState().setOn(v)} />
      </Row>
      {count > 0 && (
        <Row label="Forget the sights found">
          <button onClick={() => useFound.getState().forget()}>Forget</button>
        </Row>
      )}
    </section>
  )
}

function DisplayPage({ touch, k, onClose }: { touch?: boolean; k: Hint; onClose: () => void }) {
  const graphics = useGraphicsPrefs((s) => s.graphics)
  useGraphicsPrefs((s) => s.learned) // a level Auto has gone down to shows here as well
  const showPerformance = useGraphicsPrefs((s) => s.showPerformance)
  const lapRunning = useLap((s) => s.running)
  const bugs = useBugs()
  const sound = useTestDrive((s) => s.sound)
  const buzz = useTouchPrefs((s) => s.buzz)
  const engineBuzz = useTouchPrefs((s) => s.engineBuzz)
  const builtIn = chipOf(chip()) === 'built-in'
  return (
    <>
      <section>
        <h3>Graphics</h3>
        <Row label="Quality" wide hint={<>Medium suits a laptop&rsquo;s built-in graphics, Light a phone. The sharpness follows the frame rate;
          leaves and textures change the next time the drive is opened.</>}>
          <Segmented label="Graphics quality" value={graphics} onChange={(v) => useGraphicsPrefs.getState().setGraphics(v)}
            options={GRAPHICS.map(([v, label]) => [v, v === 'auto' ? <>{label} <small>({currentGraphics('auto').level})</small></> : label] as const)} />
        </Row>
        <Row label="Show performance" hint="What each frame costs, in the corner">
          <Switch label="Show performance" checked={showPerformance} onChange={(v) => useGraphicsPrefs.getState().setShowPerformance(v)} />
        </Row>
        {showPerformance && (
          <Row label="Phone report" wide hint={<>Drives every road by itself (about 4 minutes) and sends the figures to the computer this page
            came from. The 10 minute run shows whether the device slows as it warms.</>}>
            <div className="td-menu-buttons">
              <button disabled={lapRunning} onClick={() => { onClose(); void runLap() }}>Run the lap</button>
              <button disabled={lapRunning} onClick={() => { onClose(); void runLap(10) }}>10 minutes</button>
            </div>
          </Row>
        )}
        {BUG_RECORDER && (
          <Row label="Report a bug" hint={<>Saves the last 15 to 20 seconds of the drive on the computer, to be played back exactly{bugs.last && <><br />{bugs.last}</>}</>}>
            <button onClick={() => void saveBug('report')}>Report a bug</button>
          </Row>
        )}
        {chip() && <p className="td-menu-note">Drawn by {plainName(chip())}{!touch && builtIn && ', built into the processor'}.</p>}
        {!touch && builtIn && (
          <details className="td-menu-note">
            <summary>This computer has a graphics card too?</summary>
            A web page cannot choose it, but Windows can: Settings, System, Display, Graphics; add your browser, choose
            High performance, and restart the browser. &ldquo;Drawn by&rdquo; then names the card.
          </details>
        )}
      </section>
      <section>
        <h3>Sound and feel</h3>
        <Row label="Sound" hotkey={k('sound')} hint="The engine, tyres and knocks">
          <Switch label="Sound" checked={sound} onChange={(v) => td().setSound(v)} />
        </Row>
        {touch && CAN_BUZZ && (
          <>
            <Row label="Buzz on hard knocks" hint="The phone buzzes when the car bottoms out">
              <Switch label="Buzz on hard knocks" checked={buzz} onChange={(v) => useTouchPrefs.getState().setBuzz(v)} />
            </Row>
            <Row label="Engine vibration" hint="Follows the revs">
              <Switch label="Engine vibration" checked={engineBuzz} onChange={(v) => useTouchPrefs.getState().setEngineBuzz(v)} />
            </Row>
          </>
        )}
      </section>
    </>
  )
}

const KEYS_NOTE = 'Drag on the view (or the corner window) to look round; the mouse wheel zooms; double-click puts the camera back. Gears change with the clutch down. Handbrake: a tap puts it on or off, held it works only while held.'

function ControlsPage({ keys, onHelp }: { keys?: Keymap; onHelp?: () => void }) {
  return (
    <>
      {onHelp && (
        <section>
          <h3>Touch</h3>
          <Row label="How to drive" hint="The thumbs' layout, and pulling away">
            <button onClick={onHelp}><Icon name="help" />Show</button>
          </Row>
        </section>
      )}
      {keys && (
        <section>
          <h3>Keyboard</h3>
          <KeysPanel keymap={keys} note={KEYS_NOTE} />
        </section>
      )}
      <section>
        <h3>Gamepad, wheel or pedals</h3>
        <PadPanel />
      </section>
    </>
  )
}
