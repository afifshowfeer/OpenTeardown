import { useState } from 'react'
import { Dock, Pedal, Select, Stick, Toggle, useKeys } from '@openteardown/core/controls'
import {
  CAMERA_LABELS, DRIVING_CAMERAS, isSystemCamera, replayMoment, SPOTS, SYSTEM_CAMERAS, useTestDrive, type CameraMode,
} from '../sim/testDriveStore.ts'
import { TIME_SCALES } from '../sim/testDriveLogic.ts'
import Shifter from './Shifter.tsx'
import { ChallengeCard, ChallengeHud } from './ChallengeCard.tsx'
import SteerPad from './SteerPad.tsx'
import { PIP } from '../scene/PictureInPicture.tsx'
import { ACTIONS } from './testDriveActions.ts'
import PadPanel from './PadPanel.tsx'

const SPOT_IDS = Object.keys(SPOTS)
const td = () => useTestDrive.getState()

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
  const sound = useTestDrive((s) => s.sound)
  const xray = useTestDrive((s) => s.xray)
  const timeScale = useTestDrive((s) => s.timeScale)
  const paused = useTestDrive((s) => s.paused)
  const moments = useTestDrive((s) => s.moments)
  const replay = useTestDrive((s) => s.replay)
  const pip = useTestDrive((s) => s.pip)
  const keys = useKeys('testdrive', ACTIONS)
  const [padOpen, setPadOpen] = useState(false)
  const { setPointer } = td()
  const engine = readout?.engine ?? 'off'
  const gear = readout?.gear ?? 'N'
  const pedals = readout?.pedals ?? { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }
  const system = isSystemCamera(mode)
  const status = world.message || (simState.state !== 'ready' ? simState.message : '')

  return (
    <>
      <div className="td-messages" aria-live="polite">
        <p className="td-rotate">Turn your phone sideways for more room to drive.</p>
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
            <Toggle label="Sound" checked={sound} onChange={(v) => td().setSound(v)} />
            <Toggle label="See-through body" checked={xray} onChange={(v) => td().setXray(v)} />
            <button aria-expanded={padOpen} onClick={() => setPadOpen(!padOpen)}>Controller (gamepad, wheel, pedals)</button>
            {padOpen && <PadPanel />}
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
