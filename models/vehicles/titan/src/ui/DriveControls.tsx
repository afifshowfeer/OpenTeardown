import { useState, useSyncExternalStore } from 'react'
import { Icon, useKeys } from '@openteardown/core/controls'
import IslandCover, { failureOf, useOpened } from '@openteardown/drive/ui/IslandCover.tsx'
import { useDrive } from '../sim/driveStore.ts'
import { ACTIONS } from './driveActions.ts'
import ModeCard from './ModeCard.tsx'
import ShiftDiagnostics, { ShiftHint } from './ShiftDiagnostics.tsx'
import HGate, { PlusMinus, RangeSplit } from './HGate.tsx'
import TouchDrive, { TouchParts } from './TouchDrive.tsx'
import Switches from './Switches.tsx'
import TruckBar from './TruckBar.tsx'
import TruckSettings from './TruckSettings.tsx'
import { TOUCH } from './touchPrefs.ts'
import TruckPerformance from './TruckPerformance.tsx'
import { useLap } from './truckLap.ts'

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
 * The truck's test drive over the road (TRUCK.md phase 9): the top bar (TruckBar), the messages, the settings
 * (TruckSettings) and the controls: on a touch screen the two-thumb layout (TouchDrive); with a mouse
 * the gear lever's gate, + and −, the switches and (folded away) pedals and steering at the bottom.
 */
export default function DriveControls() {
  const keys = useKeys('titan-drive', ACTIONS)
  const touch = useMedia(TOUCH)
  const compact = useMedia('(max-width: 1120px), (max-height: 480px)')
  const world = useDrive((s) => s.world)
  const sim = useDrive((s) => s.sim)
  const messages = useDrive((s) => s.messages)
  const paused = useDrive((s) => s.paused)
  const lapRunning = useLap((l) => l.running)
  const replay = useDrive((s) => s.replay)
  const timeScale = useDrive((s) => s.timeScale)
  const menu = useDrive((s) => s.menu)
  const askMode = useDrive((s) => s.askMode)
  const [help, setHelp] = useState(false)
  const failed = failureOf(world, sim)
  // Until the island and the physics are in there is nothing to drive: the cover says how far it is, and the first question can be answered.
  const opened = useOpened(world, sim)
  const cover = <IslandCover key="cover" opened={opened} world={world} sim={sim} drive={useDrive} />
  const question = askMode && !failed && <ModeCard key="question" />
  if (!opened) return <>{cover}{question}</>

  return (
    <>
      {cover}
      <TruckBar touch={touch} compact={compact} keys={touch ? undefined : keys} />
      <div className="tk-messages" aria-live="polite">
        {failed && <p className="warn">{failed}</p>}
        {paused && !replay && !lapRunning && <p className="warn">Paused</p>}
        {timeScale !== 1 && <p>Slow motion: {timeScale === 0.25 ? '¼' : '1/10'}</p>}
        {messages.map((m) => <p key={m.id}>{m.text}</p>)}
      </div>
      {!replay && !lapRunning && <><ShiftHint /><ShiftDiagnostics keyName={touch ? undefined : keys.name('diagnostics')} /></>}
      <TruckPerformance />
      {replay && <ReplayBar />}
      {touch ? !replay && <TouchDrive help={help} onHelp={setHelp} /> : <DesktopDrive rangeKey={keys.name('range')} splitKey={keys.name('split')} />}
      {question}
      {menu && <TruckSettings keys={keys} touch={touch} onHelp={touch ? () => { td().setMenu(null); setHelp(true) } : undefined} />}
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
        <button className="tk-btn tk-wide" data-opens="switches" aria-expanded={switches} onClick={() => setSwitches((s) => !s)}>Switches</button>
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
