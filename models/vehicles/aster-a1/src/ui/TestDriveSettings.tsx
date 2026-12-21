import { useState } from 'react'
import { Select, Toggle } from '@openteardown/core/controls'
import { SPOTS, useTestDrive } from '../sim/testDriveStore.ts'
import { TIME_SCALES } from '../sim/testDriveLogic.ts'
import CameraPicker from './CameraPicker.tsx'
import PadPanel from './PadPanel.tsx'
import { LightSwitchPanel } from './TestDriveLights.tsx'
import { askForTilt, centreTilt } from './tilt.ts'
import { CAN_BUZZ, useTouchPrefs } from './touchPrefs.ts'
import { chip, chipOf, currentGraphics, plainName, useGraphicsPrefs, type GraphicsChoice } from '../scene/graphics.ts'

const td = () => useTestDrive.getState()
const GRAPHICS_CHOICES: [GraphicsChoice, string][] = [['auto', 'Auto'], ['full', 'Full'], ['medium', 'Medium'], ['light', 'Light']]
export const SCALE_NAMES: Record<number, string> = { 1: 'real speed', 0.25: '¼ speed', 0.1: '1/10 speed' }

/**
 * The test drive's settings, in groups (TEST_DRIVE 7): cameras, steering on a touch screen, time and replay,
 * places, driving aids, sound and display, and the controller. The same panel serves the desktop dock's Settings
 * drawer and the touch layout's side sheet. `name` gives a key's hint, where there is a keyboard.
 */
export default function TestDriveSettings({ name, touch }: { name?: (id: string) => string; touch?: boolean }) {
  const timeScale = useTestDrive((s) => s.timeScale)
  const paused = useTestDrive((s) => s.paused)
  const replay = useTestDrive((s) => s.replay)
  const moments = useTestDrive((s) => s.moments)
  const abs = useTestDrive((s) => s.abs)
  const antiStall = useTestDrive((s) => s.antiStall)
  const sound = useTestDrive((s) => s.sound)
  const xray = useTestDrive((s) => s.xray)
  const graphics = useGraphicsPrefs((s) => s.graphics)
  // A level Auto has gone down to shows here as well.
  useGraphicsPrefs((s) => s.learned)
  const showPerformance = useGraphicsPrefs((s) => s.showPerformance)
  const buzz = useTouchPrefs((s) => s.buzz)
  const engineBuzz = useTouchPrefs((s) => s.engineBuzz)
  const steer = useTouchPrefs((s) => s.steer)
  const reverse = useTouchPrefs((s) => s.reverse)
  const [padOpen, setPadOpen] = useState(false)
  const [tiltRefused, setTiltRefused] = useState(false)
  const kbd = (id: string) => (name ? <kbd>{name(id)}</kbd> : null)

  return (
    <div className="td-settings">
      <section>
        <h4>Camera</h4>
        <CameraPicker keys={name ? { main: `${name('driving')} ${name('system')}`, corner: name('pip'), swap: name('swap') } : undefined} />
      </section>

      {touch && (
        <section>
          <h4>Steering</h4>
          <div className="choices" role="group" aria-label="Steer with">
            <button aria-pressed={steer === 'wheel'} onClick={() => useTouchPrefs.getState().setSteer('wheel')}>Wheel (900°)</button>
            <button aria-pressed={steer === 'tilt'} onClick={async () => {
              const ok = await askForTilt()
              setTiltRefused(!ok)
              if (ok) useTouchPrefs.getState().setSteer('tilt')
            }}>Tilt the phone</button>
          </div>
          {tiltRefused && <p className="warn">This browser did not allow reading the tilt.</p>}
          {steer === 'tilt' && (
            <div className="td-row">
              <button onClick={centreTilt}>Centre: straight ahead is now</button>
              <Toggle label="Reverse tilt" checked={reverse} onChange={(v) => useTouchPrefs.getState().setReverse(v)} />
            </div>
          )}
        </section>
      )}

      <section>
        <h4>Time and replay</h4>
        <div className="td-row">
          <button aria-pressed={paused} onClick={() => td().togglePause()}>{paused ? 'Resume' : 'Pause'} {kbd('pause')}</button>
          <button aria-pressed={!!replay} onClick={() => td().toggleReplay()}>{replay ? 'Drive on' : 'Replay last 12 s'} {kbd('replay')}</button>
          <Select label="Speed" value={timeScale} onChange={(v) => td().setTimeScale(v)}
            options={TIME_SCALES.map((s) => [s, SCALE_NAMES[s] ?? `${s}×`] as [number, string])} />
        </div>
        <Toggle label="Moments (listed under Readouts)" checked={moments} onChange={(v) => td().setMoments(v)} />
      </section>

      <section>
        <h4>Places</h4>
        <div className="td-row">
          <label className="td-select">
            <span>Go to</span>
            <select value="" onChange={(e) => e.target.value && td().jumpTo(e.target.value)}>
              <option value="">Choose a place…</option>
              {Object.entries(SPOTS).map(([id, s], i) => <option key={id} value={id}>{s.label}{name ? ` (${i + 1})` : ''}</option>)}
            </select>
          </label>
          <button onClick={() => td().recover()} title="On a road: back on its wheels where it is; off the course: to the nearest road">↺ Reset {kbd('recover')}</button>
        </div>
      </section>

      <section>
        <h4>Lights</h4>
        <LightSwitchPanel name={name} />
      </section>

      <section>
        <h4>Driving aids</h4>
        <Toggle label="ABS" checked={abs} onChange={(v) => td().setAbs(v)} />
        <Toggle label="Clutch anti-stall (helps the clutch up; off: all yours)" checked={antiStall} onChange={(v) => td().setAntiStall(v)} />
      </section>

      <section>
        <h4>Sound and display</h4>
        <Toggle label="Sound" checked={sound} onChange={(v) => td().setSound(v)} />
        {touch && CAN_BUZZ && <Toggle label="Buzz on hard knocks" checked={buzz} onChange={(v) => useTouchPrefs.getState().setBuzz(v)} />}
        {touch && CAN_BUZZ && <Toggle label="Engine vibration (follows the revs)" checked={engineBuzz} onChange={(v) => useTouchPrefs.getState().setEngineBuzz(v)} />}
        <Toggle label="See-through body" checked={xray} onChange={(v) => td().setXray(v)} />
        <div className="choices" role="group" aria-label="Graphics">
          <span>Graphics</span>
          {GRAPHICS_CHOICES.map(([value, label]) => (
            <button key={value} aria-pressed={graphics === value} onClick={() => useGraphicsPrefs.getState().setGraphics(value)}>
              {value === 'auto' ? `${label} (${currentGraphics('auto').level} here)` : label}
            </button>
          ))}
        </div>
        <p className="muted">
          Medium is for a laptop&rsquo;s built-in graphics, Light for phones. On all three the sharpness follows the frame rate.
          Leaves and textures change the next time the drive is opened.
        </p>
        {chip() && <p className="muted">Drawn by: {plainName(chip())}{!touch && chipOf(chip()) === 'built-in' && ', built into the processor'}</p>}
        {!touch && chipOf(chip()) === 'built-in' && (
          <details className="muted">
            <summary>This computer has a graphics card too?</summary>
            A web page cannot choose it, but Windows can: Settings, System, Display, Graphics; add your browser, choose
            High performance, and restart the browser. &ldquo;Drawn by&rdquo; then names the card.
          </details>
        )}
        <Toggle label="Show performance" checked={showPerformance} onChange={(v) => useGraphicsPrefs.getState().setShowPerformance(v)} />
      </section>

      <section className="td-wide">
        <h4>Controller</h4>
        <button aria-expanded={padOpen} onClick={() => setPadOpen(!padOpen)}>
          {padOpen ? 'Hide' : 'Set up'} a gamepad, wheel or pedals
        </button>
        {padOpen && <PadPanel />}
      </section>
    </div>
  )
}
