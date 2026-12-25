import { useState, useSyncExternalStore } from 'react'
import { Icon, useKeys } from '@openteardown/core/controls'
import { CAMERA_LABELS, useDrive } from '../sim/driveStore.ts'
import { ASSIST_NAMES } from '../sim/assists.ts'
import { REPLAY_SECONDS } from '../sim/driveRecord.ts'
import { ACTIONS } from './driveActions.ts'
import Hud from './Hud.tsx'
import HGate, { PlusMinus, RangeSplit } from './HGate.tsx'
import TouchDrive, { TouchParts } from './TouchDrive.tsx'
import Switches from './Switches.tsx'
import DriveMenu from './DriveMenu.tsx'
import TruckPerformance from './TruckPerformance.tsx'
import { useLap } from './truckLap.ts'

/** A touch screen with no mouse (as the car's touchPrefs.ts says it). */
export const TOUCH = '(hover: none) and (pointer: coarse)'

function useMedia(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', onChange)
      return () => m.removeEventListener('change', onChange)
    },
    () => window.matchMedia(query).matches,
  )
}

const td = () => useDrive.getState()

/**
 * The truck's test drive over the road (TRUCK.md phase 9): the top bar (menu, the help level, camera, replay, slow motion,
 * pause), the dashboard, the messages, and the controls: on a touch screen the two-thumb layout (TouchDrive); with a mouse
 * the gear lever's gate, + and −, the switches and (folded away) pedals and steering at the bottom.
 */
export default function DriveControls() {
  const keys = useKeys('titan-drive', ACTIONS)
  const touch = useMedia(TOUCH)
  const compact = useMedia('(max-width: 900px), (max-height: 480px)')
  const world = useDrive((s) => s.world)
  const sim = useDrive((s) => s.sim)
  const messages = useDrive((s) => s.messages)
  const paused = useDrive((s) => s.paused)
  const lapRunning = useLap((l) => l.running)
  const replay = useDrive((s) => s.replay)
  const timeScale = useDrive((s) => s.timeScale)
  const assist = useDrive((s) => s.assist)
  const camera = useDrive((s) => s.camera.mode)
  const menu = useDrive((s) => s.menu)
  const failed = world.state === 'missing' || world.state === 'error' ? world.message : sim.state === 'error' ? sim.message : ''
  const busy = !failed && (world.state === 'loading' || sim.state === 'loading')

  return (
    <>
      {busy && <span className="tk-busy" role="status" aria-label="Loading" title="Loading" />}
      <div className="tk-bar">
        <div className="tk-group">
          <button className="tk-btn" aria-label="Menu" title="Menu: help level, load, places, keys, pad" aria-expanded={menu}
            onClick={() => td().setMenu(!menu)}><Icon name="settings" /></button>
          <button className="tk-btn tk-assist" title={`Help: ${ASSIST_NAMES[assist]} (tap for the next)`}
            onClick={() => td().setAssist((assist + 1) % 3)}>{ASSIST_NAMES[assist]}</button>
        </div>
        <Hud compact={compact} />
        <div className="tk-group">
          <button className="tk-btn" aria-label={`Camera: ${CAMERA_LABELS[camera]}`} title={`Camera: ${CAMERA_LABELS[camera]} (${keys.name('camera')})`}
            onClick={() => td().cycleCamera(1)}><Icon name="camera" /></button>
          <button className="tk-btn" aria-label="Replay" aria-pressed={!!replay} title={`Replay the last ${REPLAY_SECONDS} s (${keys.name('replay')})`}
            onClick={() => (replay ? td().stopReplay() : td().startReplay())}><Icon name="replay" /></button>
          {!compact && <button className="tk-btn" aria-label="Slow motion" aria-pressed={timeScale !== 1} title={`Slow motion (${keys.name('slow')})`}
            onClick={() => td().cycleTimeScale()}><Icon name="slow" /></button>}
          <button className="tk-btn" aria-label={paused ? 'Play' : 'Pause'} aria-pressed={paused} title={`Pause (${keys.name('pause')})`}
            onClick={() => td().togglePause()}><Icon name={paused ? 'play' : 'pause'} /></button>
        </div>
      </div>
      <div className="tk-messages" aria-live="polite">
        {failed && <p className="warn">{failed}</p>}
        {paused && !replay && !lapRunning && <p className="warn">Paused</p>}
        {timeScale !== 1 && <p>Slow motion: {timeScale === 0.25 ? '¼' : '1/10'}</p>}
        {messages.map((m) => <p key={m.id}>{m.text}</p>)}
      </div>
      <TruckPerformance />
      {replay && <ReplayBar />}
      {touch ? <TouchDrive /> : <DesktopDrive rangeKey={keys.name('range')} splitKey={keys.name('split')} />}
      {menu && <DriveMenu keys={keys} touch={touch} />}
    </>
  )
}

function ReplayBar() {
  const replay = useDrive((s) => s.replay)!
  const paused = useDrive((s) => s.paused)
  return (
    <div className="tk-replay" role="group" aria-label="Replay">
      <strong>Replay</strong>
      <button className="tk-btn" aria-label={paused ? 'Play' : 'Pause'} onClick={() => td().togglePause()}><Icon name={paused ? 'play' : 'pause'} /></button>
      <input type="range" aria-label="Replay time" min={replay.start} max={replay.end} step={0.05} value={replay.t}
        onChange={(e) => {
          td().scrubReplay(Number(e.target.value))
          if (!td().paused) td().togglePause()
        }} />
      <span>{(replay.t - replay.end).toFixed(1)} s</span>
      <button className="tk-replay-done" onClick={() => td().stopReplay()}>Drive on</button>
    </div>
  )
}

/** With a mouse: the gate (drag the knob), + and −, the switches, and pedals and steering when unfolded. */
function DesktopDrive(names: { rangeKey: string; splitKey: string }) {
  const [switches, setSwitches] = useState(false)
  const [pedals, setPedals] = useState(false)
  return (
    <div className="tk-desk">
      <div className="tk-desk-left">
        <button className="tk-btn tk-wide" aria-expanded={switches} onClick={() => setSwitches((s) => !s)}>Switches</button>
        <button className="tk-btn tk-wide" aria-expanded={pedals} onClick={() => setPedals((s) => !s)}><Icon name="pedals" /> Mouse pedals</button>
      </div>
      {pedals && <MousePedals />}
      <div className="tk-gatebox desk">
        <PlusMinus />
        <RangeSplit {...names} />
        <HGate />
      </div>
      {switches && <Switches onClose={() => setSwitches(false)} />}
    </div>
  )
}

/** The touch layout's pedals and steering, for the mouse (the keys do the same). */
function MousePedals() {
  return (
    <div className="tk-mouse-pedals">
      <TouchParts />
    </div>
  )
}
