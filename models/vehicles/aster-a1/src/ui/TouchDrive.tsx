import { useState } from 'react'
import { CAMERA_LABELS, DRIVING_CAMERAS, SYSTEM_CAMERAS, useTestDrive, type CameraMode } from '../sim/testDriveStore.ts'
import { PipButton } from './PipControls.tsx'
import { ReplayButton, ResetButton } from './OffCourse.tsx'
import Shifter from './Shifter.tsx'
import SteeringWheel from './SteeringWheel.tsx'
import TestDriveSettings from './TestDriveSettings.tsx'
import TouchClutch from './TouchClutch.tsx'
import TouchFoot from './TouchFoot.tsx'
import { Cluster, LightSwitchPanel } from './TestDriveLights.tsx'
import { askForTilt, useTilt } from './tilt.ts'
import { useTouchPrefs } from './touchPrefs.ts'

const td = () => useTestDrive.getState()

/**
 * The test drive on a touch screen (TEST_DRIVE 7), landscape only, held in two hands with the thumbs on the screen
 * the way a car is driven with two feet and two hands:
 *
 * - **Tilt** (the phone is the wheel): the left thumb has the clutch alone, at the left edge, with the handbrake
 *   beside it; the right thumb has the brake and accelerator side by side at the right edge, and the gear lever
 *   just inside them. Clutch and accelerator are under different thumbs, so pulling away, slipping the clutch on a
 *   hill and changing gear all work by hand, as with the feet (no automatic clutch needed).
 * - **Wheel** (the on-screen 900° wheel): the left thumb steers, with the clutch at the very edge beside the wheel
 *   to slide across to (the wheel stays turned while stopped); the right thumb has the brake and accelerator, the
 *   gear lever and the handbrake.
 *
 * Along the top: speed, revs and gear, the engine, the camera, the corner window, help and the settings. A card
 * explains the layout the first time (and from the ? button).
 */
export default function TouchDrive() {
  // Primitives only, so the layout redraws when a figure it shows changes, not on every readout (ten a second).
  const engine = useTestDrive((s) => s.readout?.engine ?? 'off')
  const gear = useTestDrive((s) => s.readout?.gear ?? 'N')
  const speed = useTestDrive((s) => Math.round(s.readout?.speedKmh ?? 0))
  const rpm = useTestDrive((s) => Math.round((s.readout?.rpm ?? 0) / 100) * 100)
  const clutchDown = useTestDrive((s) => s.readout?.pedals.clutch ?? 0)
  const handbrakeOn = useTestDrive((s) => (s.readout?.pedals.handbrake ?? 0) > 0.5)
  const brake = useTestDrive((s) => s.readout?.pedals.brake ?? 0)
  const throttle = useTestDrive((s) => s.readout?.pedals.throttle ?? 0)
  const steer = useTestDrive((s) => s.readout?.pedals.steer ?? 0)
  const pointer = useTestDrive((s) => s.pointer)
  const mode = useTestDrive((s) => s.camera.mode)
  const steerMode = useTouchPrefs((s) => s.steer)
  const reverse = useTouchPrefs((s) => s.reverse)
  const coached = useTouchPrefs((s) => s.coached)
  const [sheet, setSheet] = useState(false)
  const [help, setHelp] = useState(false)
  const [lamps, setLamps] = useState(false)
  useTilt(steerMode === 'tilt', reverse)
  const { setPointer } = td()
  const tilt = steerMode === 'tilt'

  const clutch = (
    <TouchClutch value={Math.max(pointer.clutch, clutchDown)} onChange={(v) => setPointer('clutch', v)} onRelease={() => td().letGoClutch()} />
  )
  const handbrake = (
    <button
      className="td-handbrake"
      aria-pressed={handbrakeOn}
      title="Tap: on or off. Hold: on only while held"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        setPointer('handbrake', 1)
      }}
      onLostPointerCapture={() => setPointer('handbrake', 0)}
    >
      Hand&shy;brake
    </button>
  )

  return (
    <div className={`td-touch ${tilt ? 'tilt' : 'wheel'}`}>
      <div className="td-touch-top">
        <Cluster touch>
          <span className="td-touch-hud">
            <strong>{Math.abs(speed)}</strong> km/h
            <strong>{rpm}</strong> rpm
            <strong className="gear">{gear}</strong>
          </span>
        </Cluster>
        <button className={`ignition ${engine}`} onClick={() => td().ignition()}>
          {engine === 'off' ? 'Start engine' : engine === 'cranking' ? 'Cranking…' : 'Stop'}
        </button>
        <ResetButton />
        <ReplayButton />
        <select className="td-touch-camera" aria-label="Camera" value={mode} onChange={(e) => td().pickCamera(e.target.value as CameraMode)}>
          <optgroup label="Driving">
            {DRIVING_CAMERAS.map((c) => <option key={c} value={c}>{CAMERA_LABELS[c]}</option>)}
          </optgroup>
          <optgroup label="Parts (through the body)">
            {SYSTEM_CAMERAS.map((c) => <option key={c} value={c}>{CAMERA_LABELS[c]}</option>)}
          </optgroup>
        </select>
        <PipButton />
        <button aria-expanded={lamps} onClick={() => { setLamps(!lamps); setSheet(false) }}>Lights</button>
        <button onClick={() => setHelp(true)} aria-label="How to drive">?</button>
        <button aria-expanded={sheet} onClick={() => { setSheet(!sheet); setLamps(false) }} aria-label="Settings">⚙</button>
      </div>

      <div className="td-touch-left">
        {tilt ? (
          <>
            {clutch}
            {handbrake}
          </>
        ) : (
          <>
            {clutch}
            <SteeringWheel value={steer} onChange={(v) => td().setWheel(v)} speedKmh={speed} />
          </>
        )}
      </div>

      <div className="td-touch-right">
        <div className="td-touch-gears">
          {!tilt && handbrake}
          <Shifter gear={gear} onSelect={(g) => td().selectGear(g)} hotkeys={['', '']} />
        </div>
        <TouchFoot brake={brake} throttle={throttle} onChange={(p, v) => setPointer(p, v)} />
      </div>

      {tilt && (
        <div className="td-tilt" aria-live="off">
          <div className="td-tilt-bar"><span style={{ left: `${50 - steer * 50}%` }} /></div>
          Tilt to steer
        </div>
      )}

      {lamps && (
        <div className="td-lights" role="dialog" aria-label="Lights">
          <LightSwitchPanel flash />
        </div>
      )}

      {sheet && (
        <div className="td-sheet" role="dialog" aria-label="Settings">
          <button className="td-sheet-close" onClick={() => setSheet(false)} aria-label="Close settings">✕</button>
          <TestDriveSettings touch />
        </div>
      )}

      {(help || !coached) && <Coach onClose={() => {
        setHelp(false)
        useTouchPrefs.getState().setCoached(true)
      }} />}

      <div className="td-portrait" role="alert">
        <div className="td-portrait-phone" aria-hidden />
        <p>Turn your phone sideways to drive.</p>
      </div>
    </div>
  )
}

/** How to drive: the layout for each steering choice, pulling away, and the cameras. Shown once, and from "?". */
function Coach({ onClose }: { onClose: () => void }) {
  const steer = useTouchPrefs((s) => s.steer)
  const [refused, setRefused] = useState(false)
  const tilt = steer === 'tilt'
  return (
    <div className="td-coach" role="dialog" aria-label="How to drive">
      <div className="td-coach-card">
        <div className="td-coach-choice choices" role="group" aria-label="Steer with">
          <span>Steer with</span>
          <button aria-pressed={!tilt} onClick={() => useTouchPrefs.getState().setSteer('wheel')}>The wheel</button>
          <button aria-pressed={tilt} onClick={async () => {
            const ok = await askForTilt()
            setRefused(!ok)
            if (ok) useTouchPrefs.getState().setSteer('tilt')
          }}>Tilting the phone</button>
        </div>
        {refused && <p className="warn">This browser did not allow reading the tilt; the wheel it is.</p>}
        <div className="td-coach-hands">
          <div>
            <h3>Left thumb</h3>
            {tilt ? (
              <p><b>Clutch</b> at the edge: hold it and it is down; slide your thumb <b>down</b> to let it up. It bites in the blue band.</p>
            ) : (
              <p><b>Wheel</b>: turn it round, 450° each way. The <b>clutch</b> is the strip beside it: hold it and it is down, slide down to let it up through the blue band.</p>
            )}
          </div>
          <div>
            <h3>Right thumb</h3>
            <p><b>Brake | Accelerate</b> side by side: higher up for more, rock across to change. Drag the <b>gear lever</b> with the clutch down.</p>
          </div>
        </div>
        <p className="td-coach-how">
          <b>Pulling away:</b> Start engine, clutch down, drag to 1, a touch of accelerator, then slide the clutch down slowly
          until the car moves. {tilt && 'Hold the phone like a wheel; Settings can centre it.'}
        </p>
        <p className="td-coach-how">
          <b>⧉ Watch parts</b> shows the suspension (or any part) in a corner while you drive. Drag in the view or the
          corner to look round (it stays, following the car); double-tap to put it back. <b>Handbrake</b>: tap for on or
          off, hold for a moment's pull. <b>↺</b> resets the car: on a road, where it is; off it, to the nearest road. <b>⏪</b> replays the newest moment.
        </p>
        <button className="primary" onClick={onClose}>Drive</button>
      </div>
    </div>
  )
}
