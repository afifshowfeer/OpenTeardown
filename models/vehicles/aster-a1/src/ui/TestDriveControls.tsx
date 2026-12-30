import { useEffect, useSyncExternalStore } from 'react'
import { Dock, Icon, Pedal, Stick, useKeys } from '@openteardown/core/controls'
import { replayMoment, useTestDrive } from '../sim/testDriveStore.ts'
import { PipBar, PipTip } from './PipControls.tsx'
import { OffCourse } from './OffCourse.tsx'
import { FoundCard } from './FoundCard.tsx'
import { FirstDriveNote } from './FirstDriveNote.tsx'
import Shifter from './Shifter.tsx'
import { ChallengeCard, ChallengeHud } from './ChallengeCard.tsx'
import { Performance } from './Performance.tsx'
import SteerPad from './SteerPad.tsx'
import { pipBox } from '../scene/PictureInPicture.tsx'
import { ACTIONS } from './testDriveActions.ts'
import { SCALE_NAMES } from '@openteardown/drive/ui/settingsParts.tsx'
import TouchDrive from './TouchDrive.tsx'
import TestDriveBar from './TestDriveBar.tsx'
import BarButton from '@openteardown/drive/ui/BarButton.tsx'
import IslandCover, { failureOf, useOpened } from '@openteardown/drive/ui/IslandCover.tsx'
import { TOUCH } from './touchPrefs.ts'
import { startBugRecorder } from './bugReport.ts'
import { LoadingPanel } from './LoadingPanel.tsx'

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
 * Driving controls for the test drive: on a touch screen the touch layout (TouchDrive); otherwise the top bar
 * (TestDriveBar: menu, speed, engine and lamps, cameras and replay) and, folded away until wanted, the dock with the
 * pedals, steering, gear lever and handbrake for the mouse.
 */
export default function TestDriveControls() {
  // The bug recorder and watchdog (dev builds and ?debug only).
  useEffect(startBugRecorder, [])
  // Narrow selectors: the readout changes ten times a second and the world's figures twice, and this draws the
  // whole layout (TouchDrive and DesktopDock subscribe to the figures they show themselves).
  const worldMessage = useTestDrive((s) => s.world.message)
  const worldState = useTestDrive((s) => s.world.state)
  const world = { state: worldState, message: worldMessage }
  const sim = useTestDrive((s) => s.sim)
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
  // Until the island and the physics are in there is nothing to drive: the cover says how far it is.
  const opened = useOpened(world, sim)
  const failed = failureOf(world, sim)
  const cover = <IslandCover key="cover" opened={opened} world={world} sim={sim} drive={useTestDrive} />
  // More about it after a long wait.
  const panel = <LoadingPanel key="panel" busy={!opened && !failed} />
  if (!opened) return <>{cover}{panel}</>

  return (
    <>
      {cover}
      {panel}
      <Performance />
      <div className="td-messages" aria-live="polite">
        <ChallengeHud />
        {failed && <p className="warn">{failed}</p>}
        <OffCourse />
        <FirstDriveNote />
        <FoundCard />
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
          <BarButton icon="replay" label="Back to the start" onClick={() => td().scrubReplay(replay.start)} />
          <BarButton icon={paused ? 'play' : 'pause'} label={paused ? 'Play' : 'Pause'} hotkey={touch ? undefined : keys.name('pause')}
            onClick={() => td().togglePause()} />
          <input type="range" aria-label="Replay time" min={replay.start} max={replay.end} step={1 / 120} value={replay.t}
            onChange={(e) => {
              td().scrubReplay(Number(e.target.value))
              if (!td().paused) td().togglePause()
            }} />
          <span className="muted">{(replay.t - replay.end).toFixed(1)} s</span>
          <BarButton icon="slow" label={`Speed: ${SCALE_NAMES[timeScale] ?? timeScale}. Tap for slower`} pressed={timeScale !== 1}
            hotkey={touch ? undefined : keys.name('slow')} onClick={() => td().cycleTimeScale()}>
            {timeScale !== 1 && <span className="lamp-badge wide" aria-hidden>{timeScale === 0.25 ? '¼' : '⅒'}</span>}
          </BarButton>
          <button className="td-replay-done" onClick={() => td().stopReplay()} title={touch ? undefined : `Drive on (${keys.name('replay')})`}>
            <Icon name="car" />Drive on
          </button>
        </div>
      )}
      {pip.on && (
        <div className="td-pip-label" style={{ top: box.top, right: box.right, width: `${box.width * 100}%` }}>
          <PipBar swapKey={touch ? undefined : keys.name('swap')} />
        </div>
      )}
      <ChallengeCard />
      <PipTip />
      {touch ? <TouchDrive /> : <DesktopDrive keys={keys} />}
    </>
  )
}

/**
 * On a laptop: the top bar, and the dock along the bottom with what the mouse drives with (clutch, accelerator and
 * brake, steering, gear lever, handbrake), folded away at first since the keys do the same; clutch and lever stay
 * faint at the sides while it is folded.
 */
function DesktopDrive({ keys }: { keys: ReturnType<typeof useKeys> }) {
  const pointer = useTestDrive((s) => s.pointer)
  const gear = useTestDrive((s) => s.readout?.gear ?? 'N')
  const pedals = useTestDrive((s) => s.readout?.pedals) ?? { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }
  const { setPointer } = td()
  const clutch = (
    <Pedal label="Clutch" hotkey={keys.name('clutch')} tone="clutch" value={Math.max(pointer.clutch, pedals.clutch)}
      set={(v) => setPointer('clutch', v)} />
  )
  const shifter = <Shifter gear={gear} onSelect={(g) => td().selectGear(g)} hotkeys={[keys.name('down'), keys.name('up')]} />
  return (
    <>
      <TestDriveBar keys={keys} />
      <Dock keys={keys} noKeys fold="testdrive" foldIcon={<Icon name="pedals" />} folded={[clutch, shifter]}>
        {clutch}
        <Stick value={pedals.throttle - pedals.brake} up="Accelerate" down="Brake"
          onChange={(v) => {
            setPointer('throttle', Math.max(0, v))
            setPointer('brake', Math.max(0, -v))
          }} />
        <SteerPad value={pointer.steer ?? 0} onChange={(v) => setPointer('steer', v)} hotkeys={[keys.name('left'), keys.name('right')]} />
        {shifter}
        <BarButton icon="handbrake" className="td-handbrake-desk" label="Handbrake: a tap puts it on or off; held, only while held"
          hotkey={keys.name('handbrake')} pressed={pedals.handbrake > 0.5}
          onPointerDown={() => setPointer('handbrake', 1)}
          onPointerUp={() => setPointer('handbrake', 0)}
          onPointerLeave={() => setPointer('handbrake', 0)} />
      </Dock>
    </>
  )
}
