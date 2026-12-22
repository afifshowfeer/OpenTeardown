import { useSyncExternalStore } from 'react'
import { Dock, Pedal, Stick, useKeys } from '@openteardown/core/controls'
import { replayMoment, useTestDrive } from '../sim/testDriveStore.ts'
import { PipBar, PipButton, PipTip } from './PipControls.tsx'
import { OffCourse, ReplayButton, ResetButton } from './OffCourse.tsx'
import Shifter from './Shifter.tsx'
import { ChallengeCard, ChallengeHud } from './ChallengeCard.tsx'
import { Performance } from './Performance.tsx'
import SteerPad from './SteerPad.tsx'
import { pipBox } from '../scene/PictureInPicture.tsx'
import { ACTIONS } from './testDriveActions.ts'
import CameraPicker from './CameraPicker.tsx'
import TestDriveSettings, { SCALE_NAMES } from './TestDriveSettings.tsx'
import TouchDrive from './TouchDrive.tsx'
import { Cluster } from './TestDriveLights.tsx'
import { TOUCH } from './touchPrefs.ts'

const td = () => useTestDrive.getState()

/** Whether a media query matches now, kept up to date. */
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

/**
 * Driving controls for the test drive: on a touch screen the touch layout (TouchDrive); otherwise the dock with the
 * pedals, steering, gear lever, ignition and handbrake, the camera lists, and the settings in groups.
 */
export default function TestDriveControls() {
  // Narrow selectors: the readout changes ten times a second and the world's figures twice, and this draws the
  // whole layout (TouchDrive and DesktopDock subscribe to the figures they show themselves).
  const worldMessage = useTestDrive((s) => s.world.message)
  const worldState = useTestDrive((s) => s.world.state)
  const simState = useTestDrive((s) => s.sim)
  const readoutMessage = useTestDrive((s) => s.readout?.message)
  const messages = useTestDrive((s) => s.messages)
  const timeScale = useTestDrive((s) => s.timeScale)
  const paused = useTestDrive((s) => s.paused)
  const replay = useTestDrive((s) => s.replay)
  const pip = useTestDrive((s) => s.pip)
  const keys = useKeys('testdrive', ACTIONS)
  const touch = useMedia(TOUCH)
  useMedia('(max-width: 920px)') // the corner window moves on a narrow phone: redraw its bar
  const box = pipBox()
  // Loading (the island, the physics' ground, the warm-up) is not worth words over the road (2026-12-16): a small
  // spinner in the corner says it; only what goes wrong (an island missing or failing, no physics) is written out.
  const failed = worldState === 'missing' || worldState === 'error' ? worldMessage : simState.state === 'error' ? simState.message : ''
  const busy = !failed && (worldState === 'loading' || simState.state === 'loading')
  const status = failed

  return (
    <>
      {busy && <span className="td-busy" role="status" aria-label="Loading" title="Loading" />}
      <Performance />
      <div className="td-messages" aria-live="polite">
        <ChallengeHud />
        {status && <p className="warn">{status}</p>}
        <OffCourse />
        {readoutMessage && <p>{readoutMessage}</p>}
        {!replay && messages.map((m) => (
          <p key={m.id} className={m.replay ? 'moment' : undefined}>
            {m.text}
            {m.replay && <button onClick={() => replayMoment(m)}>Replay</button>}
          </p>
        ))}
        {paused && !replay && <p className="warn">Paused <kbd>{keys.name('pause')}</kbd></p>}
      </div>
      {replay && (
        <div className="td-replay" role="group" aria-label="Replay">
          <strong>Replay</strong>
          <button onClick={() => td().togglePause()}>{paused ? 'Play' : 'Pause'} <kbd>{keys.name('pause')}</kbd></button>
          <button onClick={() => td().scrubReplay(replay.start)} aria-label="Back to the start">⏮</button>
          <input type="range" aria-label="Replay time" min={replay.start} max={replay.end} step={1 / 120} value={replay.t}
            onChange={(e) => {
              td().scrubReplay(Number(e.target.value))
              if (!td().paused) td().togglePause()
            }} />
          <span className="muted">{(replay.t - replay.end).toFixed(1)} s</span>
          <button onClick={() => td().cycleTimeScale()}>{SCALE_NAMES[timeScale] ?? timeScale} <kbd>{keys.name('slow')}</kbd></button>
          <button onClick={() => td().stopReplay()}>Drive on <kbd>{keys.name('replay')}</kbd></button>
        </div>
      )}
      {pip.on && (
        <div className="td-pip-label" style={{ top: box.top, right: box.right, width: `${box.width * 100}%` }}>
          <PipBar swapKey={touch ? undefined : keys.name('swap')} />
        </div>
      )}
      <ChallengeCard />
      <PipTip />
      {touch ? <TouchDrive /> : <DesktopDock keys={keys} timeScale={timeScale} paused={paused} replay={!!replay} />}
    </>
  )
}

/** The desktop dock: pedals, steering, gear lever, ignition, handbrake, cameras, time, and the settings. */
function DesktopDock({ keys, timeScale, paused, replay }: { keys: ReturnType<typeof useKeys>; timeScale: number; paused: boolean; replay: boolean }) {
  const pointer = useTestDrive((s) => s.pointer)
  const readout = useTestDrive((s) => s.readout)
  const { setPointer } = td()
  const engine = readout?.engine ?? 'off'
  const gear = readout?.gear ?? 'N'
  const pedals = readout?.pedals ?? { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }
  // Also kept, faint, at the sides while the dock is folded: the two a gear change needs.
  const clutch = (
    <Pedal label="Clutch" hotkey={keys.name('clutch')} tone="clutch" value={Math.max(pointer.clutch, pedals.clutch)}
      set={(v) => setPointer('clutch', v)} />
  )
  const shifter = <Shifter gear={gear} onSelect={(g) => td().selectGear(g)} hotkeys={[keys.name('down'), keys.name('up')]} />
  return (
    <Dock
      keys={keys}
      note="Drag on the view (or the corner window) to look round; the mouse wheel zooms; double-click puts the camera back. A look round stays and follows the car; double-click goes back to the camera it came from. Gears change with the clutch down. Handbrake: a tap puts it on or off, held it works only while held."
      settings={<TestDriveSettings name={keys.name} />}
      fold="testdrive"
      folded={[clutch, shifter]}
      summary={
        <>
          <strong>{Math.round(Math.abs(readout?.speedKmh ?? 0))}</strong> km/h
          <span className="muted"> · {Math.round((readout?.rpm ?? 0) / 50) * 50} rpm · gear </span><strong>{gear}</strong>
          {engine === 'off' && <span className="muted"> · engine off <kbd>{keys.name('ignition')}</kbd></span>}
        </>
      }
    >
      <Cluster hotkeys={[keys.name('indicateLeft'), keys.name('indicateRight')]}>
        <span className="td-speed"><strong>{Math.round(Math.abs(readout?.speedKmh ?? 0))}</strong> km/h</span>
        <span className="td-revs"><strong>{Math.round((readout?.rpm ?? 0) / 50) * 50}</strong> rpm, gear <strong>{gear}</strong></span>
      </Cluster>
      <button className={`ignition ${engine}`} onClick={() => td().ignition()}>
        {engine === 'off' ? 'Start engine' : engine === 'cranking' ? 'Cranking…' : 'Stop engine'} <kbd>{keys.name('ignition')}</kbd>
      </button>
      {clutch}
      <Stick value={pedals.throttle - pedals.brake} up="Accelerate" down="Brake"
        onChange={(v) => {
          setPointer('throttle', Math.max(0, v))
          setPointer('brake', Math.max(0, -v))
        }} />
      <SteerPad value={pointer.steer ?? 0} onChange={(v) => setPointer('steer', v)} hotkeys={[keys.name('left'), keys.name('right')]} />
      {shifter}
      <PipButton hotkey={keys.name('pip')} />
      <CameraPicker keys={{ main: `${keys.name('driving')} ${keys.name('system')}`, corner: keys.name('pip'), swap: keys.name('swap') }} />
      <div className="choices td-buttons" role="group" aria-label="Car and time">
        <button
          aria-pressed={pedals.handbrake > 0.5}
          title="A tap puts it on or off; held, it works only while held"
          onPointerDown={() => setPointer('handbrake', 1)}
          onPointerUp={() => setPointer('handbrake', 0)}
          onPointerLeave={() => setPointer('handbrake', 0)}
        >
          Handbrake <kbd>{keys.name('handbrake')}</kbd>
        </button>
        <button aria-pressed={timeScale !== 1} onClick={() => td().cycleTimeScale()}>
          {SCALE_NAMES[timeScale] ?? timeScale} <kbd>{keys.name('slow')}</kbd>
        </button>
        <button aria-pressed={paused} onClick={() => td().togglePause()}>{paused ? 'Resume' : 'Pause'} <kbd>{keys.name('pause')}</kbd></button>
        <ReplayButton hotkey={keys.name('replay')} />
        <ResetButton hotkey={keys.name('recover')} />
      </div>
    </Dock>
  )
}
