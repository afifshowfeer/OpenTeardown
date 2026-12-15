import { Dock, Pedal, Select, Stick, Toggle, useKeys, type Action } from '@openteardown/core/controls'
import {
  CAMERA_LABELS, DRIVING_CAMERAS, isSystemCamera, replayMoment, SPOTS, SYSTEM_CAMERAS, useTestDrive, type CameraMode,
  type Held,
} from '../sim/testDriveStore.ts'
import { TIME_SCALES } from '../sim/testDriveLogic.ts'
import Shifter from './Shifter.tsx'
import { ChallengeCard, ChallengeHud } from './ChallengeCard.tsx'
import SteerPad from './SteerPad.tsx'
import { PIP } from '../scene/PictureInPicture.tsx'

const SPOT_IDS = Object.keys(SPOTS)
const td = () => useTestDrive.getState()
const hold = (control: keyof Held) => (down: boolean) => td().hold(control, down)

/**
 * Keys (TEST_DRIVE 7, with task 2's choices where the views share an action): W/S or ↑/↓ for accelerator and
 * brake and A/D or ←/→ to steer, Shift for the clutch, E/Q to change gear as in the Drive view, with R and N; Space
 * the handbrake. The number row puts the car at a place (1 to 9), so gears have no number keys here.
 */
const ACTIONS: Action[] = [
  { id: 'throttle', label: 'Accelerate', keys: ['KeyW', 'ArrowUp'], hold: hold('throttle') },
  { id: 'brake', label: 'Brake', keys: ['KeyS', 'ArrowDown'], hold: hold('brake') },
  { id: 'clutch', label: 'Clutch', keys: ['ShiftLeft', 'ShiftRight'], hold: hold('clutch') },
  { id: 'left', label: 'Steer left', keys: ['KeyA', 'ArrowLeft'], hold: hold('left') },
  { id: 'right', label: 'Steer right', keys: ['KeyD', 'ArrowRight'], hold: hold('right') },
  { id: 'handbrake', label: 'Handbrake', keys: ['Space'], hold: hold('handbrake') },
  { id: 'ignition', label: 'Start or stop the engine', keys: ['KeyI'], press: () => td().ignition() },
  { id: 'up', label: 'Gear up', keys: ['KeyE'], press: () => td().shift(1) },
  { id: 'down', label: 'Gear down', keys: ['KeyQ'], press: () => td().shift(-1) },
  { id: 'reverse', label: 'Reverse', keys: ['KeyR'], press: () => td().selectGear('R') },
  { id: 'neutral', label: 'Neutral', keys: ['KeyN', 'Digit0'], press: () => td().selectGear('N') },
  { id: 'release', label: 'Let go of all pedals', keys: ['KeyX'], press: () => td().releaseAll() },
  { id: 'abs', label: 'ABS on or off', keys: ['KeyL'], press: () => td().setAbs(!td().abs) },
  { id: 'driving', label: 'Driving camera (chase, bonnet, orbit)', keys: ['KeyV'], press: () => td().cycleDriving() },
  { id: 'system', label: 'System camera (next)', keys: ['KeyC'], press: () => td().cycleSystem() },
  { id: 'slow', label: 'Slow motion (1, ¼, 1/10)', keys: ['KeyT'], press: () => td().cycleTimeScale() },
  { id: 'pause', label: 'Pause', keys: ['KeyP'], press: () => td().togglePause() },
  { id: 'pip', label: 'Picture in picture (system camera in the corner)', keys: ['KeyB'], press: () => td().togglePip() },
  { id: 'swap', label: 'Swap the picture-in-picture windows', keys: ['Tab'], press: () => td().swapPip() },
  { id: 'replay', label: 'Replay the last 12 s (again to drive on)', keys: ['KeyZ'], press: () => td().toggleReplay() },
  { id: 'recover', label: 'Back on the road', keys: ['Backspace'], press: () => td().recover() },
  { id: 'yard', label: 'Back to the yard', keys: ['Home'], press: () => td().jumpTo('yard') },
  ...SPOT_IDS.map((id, i) => ({
    id, label: `Go to ${SPOTS[id].label}`, keys: [`Digit${i + 1}`], press: () => td().jumpTo(id),
  })),
]

const SCALE_NAMES: Record<number, string> = { 1: 'real speed', 0.25: '¼ speed', 0.1: '1/10 speed' }

/** Driving controls for the test drive: pedals, steering, the gear lever, ignition and handbrake, cameras and time. */
export default function TestDriveControls() {
  const world = useTestDrive((s) => s.world)
  const simState = useTestDrive((s) => s.sim)
  const mode = useTestDrive((s) => s.camera.mode)
  const pointer = useTestDrive((s) => s.pointer)
  const readout = useTestDrive((s) => s.readout)
  const messages = useTestDrive((s) => s.messages)
  const abs = useTestDrive((s) => s.abs)
  const antiStall = useTestDrive((s) => s.antiStall)
  const xray = useTestDrive((s) => s.xray)
  const timeScale = useTestDrive((s) => s.timeScale)
  const paused = useTestDrive((s) => s.paused)
  const moments = useTestDrive((s) => s.moments)
  const replay = useTestDrive((s) => s.replay)
  const pip = useTestDrive((s) => s.pip)
  const keys = useKeys('testdrive', ACTIONS)
  const { setPointer } = td()
  const engine = readout?.engine ?? 'off'
  const gear = readout?.gear ?? 'N'
  const pedals = readout?.pedals ?? { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }
  const system = isSystemCamera(mode)
  const status = world.message || (simState.state !== 'ready' ? simState.message : '')

  return (
    <>
      <div className="td-messages" aria-live="polite">
        <ChallengeHud />
        {status && <p className="warn">{status}</p>}
        {readout?.message && <p>{readout.message}</p>}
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
        <div className="td-pip-label" style={{ top: PIP.top, right: PIP.right, width: `${PIP.width * 100}%` }}>
          <span>{CAMERA_LABELS[pip.inset.mode]}</span>
          <button onClick={() => td().swapPip()}>Swap <kbd>{keys.name('swap')}</kbd></button>
          <button onClick={() => td().togglePip()} aria-label="Close picture in picture">✕</button>
        </div>
      )}
      <ChallengeCard />
      <Dock
        keys={keys}
        note="Drag on the view to look round the car; the wheel or a pinch zooms. Gears change with the clutch down."
        settings={
          <>
            <div className="choices" role="group" aria-label="Driving cameras">
              {DRIVING_CAMERAS.map((c) => <CameraButton key={c} mode={c} current={mode} />)}
            </div>
            <div className="choices" role="group" aria-label="System cameras">
              {SYSTEM_CAMERAS.map((c) => <CameraButton key={c} mode={c} current={mode} />)}
            </div>
            <div className="choices" role="group" aria-label="Places">
              {SPOT_IDS.map((id) => (
                <button key={id} onClick={() => td().jumpTo(id)}>{SPOTS[id].label} <kbd>{keys.name(id)}</kbd></button>
              ))}
            </div>
            <Select label="Time" value={timeScale} onChange={(v) => td().setTimeScale(v)}
              options={TIME_SCALES.map((s) => [s, SCALE_NAMES[s] ?? `${s}×`] as [number, string])} />
            <Toggle label="Moments (explain events, with a replay)" checked={moments} onChange={(v) => td().setMoments(v)} />
            <Toggle label="ABS" checked={abs} onChange={(v) => td().setAbs(v)} />
            <Toggle label="Clutch anti-stall" checked={antiStall} onChange={(v) => td().setAntiStall(v)} />
            <Toggle label="See-through body" checked={xray} onChange={(v) => td().setXray(v)} />
          </>
        }
      >
        <div className="hud">
          <span><strong>{Math.round(Math.abs(readout?.speedKmh ?? 0))}</strong> km/h</span>
          <span><strong>{Math.round((readout?.rpm ?? 0) / 50) * 50}</strong> rpm</span>
          <span>gear <strong>{gear}</strong></span>
        </div>
        <button className={`ignition ${engine}`} onClick={() => td().ignition()}>
          {engine === 'off' ? 'Start engine' : engine === 'cranking' ? 'Cranking…' : 'Stop engine'} <kbd>{keys.name('ignition')}</kbd>
        </button>
        <Pedal label="Clutch" hotkey={keys.name('clutch')} tone="clutch" value={Math.max(pointer.clutch, pedals.clutch)}
          set={(v) => setPointer('clutch', v)} />
        <Stick value={pedals.throttle - pedals.brake} up="Accelerate" down="Brake"
          onChange={(v) => {
            setPointer('throttle', Math.max(0, v))
            setPointer('brake', Math.max(0, -v))
          }} />
        <SteerPad value={pointer.steer ?? 0} onChange={(v) => setPointer('steer', v)} hotkeys={[keys.name('left'), keys.name('right')]} />
        <Shifter gear={gear} onSelect={(g) => td().selectGear(g)} hotkeys={[keys.name('down'), keys.name('up')]} />
        <div className="choices td-buttons" role="group" aria-label="Car and camera">
          <button
            aria-pressed={pedals.handbrake > 0.5}
            onPointerDown={() => setPointer('handbrake', 1)}
            onPointerUp={() => setPointer('handbrake', 0)}
            onPointerLeave={() => setPointer('handbrake', 0)}
          >
            Handbrake <kbd>{keys.name('handbrake')}</kbd>
          </button>
          <button onClick={() => td().cycleDriving()}>{system ? 'Driving camera' : CAMERA_LABELS[mode]} <kbd>{keys.name('driving')}</kbd></button>
          <button aria-pressed={system} onClick={() => td().cycleSystem()}>{system ? CAMERA_LABELS[mode] : 'System camera'} <kbd>{keys.name('system')}</kbd></button>
          <button aria-pressed={timeScale !== 1} onClick={() => td().cycleTimeScale()}>
            {SCALE_NAMES[timeScale] ?? timeScale} <kbd>{keys.name('slow')}</kbd>
          </button>
          <button aria-pressed={paused} onClick={() => td().togglePause()}>{paused ? 'Resume' : 'Pause'} <kbd>{keys.name('pause')}</kbd></button>
          <button aria-pressed={pip.on} onClick={() => td().togglePip()}>Picture in picture <kbd>{keys.name('pip')}</kbd></button>
          <button aria-pressed={!!replay} onClick={() => td().toggleReplay()}>{replay ? 'Drive on' : 'Replay'} <kbd>{keys.name('replay')}</kbd></button>
          <button onClick={() => td().recover()}>Back on the road <kbd>{keys.name('recover')}</kbd></button>
        </div>
      </Dock>
    </>
  )
}

function CameraButton({ mode, current }: { mode: CameraMode; current: CameraMode }) {
  return <button aria-pressed={mode === current} onClick={() => td().pickCamera(mode)}>{CAMERA_LABELS[mode]}</button>
}
