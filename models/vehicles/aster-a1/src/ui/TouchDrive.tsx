import { useState } from 'react'
import { useTestDrive } from '../sim/testDriveStore.ts'
import CameraPicker from './CameraPicker.tsx'
import Shifter from './Shifter.tsx'
import SteeringWheel from './SteeringWheel.tsx'
import TestDriveSettings from './TestDriveSettings.tsx'
import TouchPedal from './TouchPedal.tsx'
import { useTilt } from './tilt.ts'
import { useTouchPrefs } from './touchPrefs.ts'

const td = () => useTestDrive.getState()

/**
 * The test drive on a touch screen (TEST_DRIVE 7), landscape only: the pedals under the left thumb (clutch, brake,
 * accelerator, with the key above), the gear lever over the steering wheel under the right thumb (or tilt to
 * steer), the handbrake beside the wheel. Along the top: speed, revs and gear, the cameras, and the settings,
 * which open as a sheet down the right side. Held upright, the phone is asked to turn sideways.
 */
export default function TouchDrive() {
  const readout = useTestDrive((s) => s.readout)
  const pointer = useTestDrive((s) => s.pointer)
  const steerMode = useTouchPrefs((s) => s.steer)
  const reverse = useTouchPrefs((s) => s.reverse)
  const [sheet, setSheet] = useState(false)
  useTilt(steerMode === 'tilt', reverse)
  const engine = readout?.engine ?? 'off'
  const gear = readout?.gear ?? 'N'
  const pedals = readout?.pedals ?? { throttle: 0, brake: 0, clutch: 0, handbrake: 0, steer: 0 }
  const { setPointer } = td()

  return (
    <div className="td-touch">
      <div className="td-touch-top">
        <span className="td-touch-hud">
          <strong>{Math.round(Math.abs(readout?.speedKmh ?? 0))}</strong> km/h
          <strong>{Math.round((readout?.rpm ?? 0) / 100) * 100}</strong> rpm
          <strong className="gear">{gear}</strong>
        </span>
        <CameraPicker compact />
        <button aria-expanded={sheet} onClick={() => setSheet(!sheet)}>⚙ Settings</button>
      </div>

      <div className="td-touch-left">
        <button className={`ignition ${engine}`} onClick={() => td().ignition()}>
          {engine === 'off' ? 'Start engine' : engine === 'cranking' ? 'Cranking…' : 'Stop engine'}
        </button>
        <div className="td-pedals">
          <TouchPedal label="Clutch" tone="clutch" value={Math.max(pointer.clutch, pedals.clutch)}
            onPress={(v) => setPointer('clutch', v)} onRelease={() => td().letGoClutch()} />
          <TouchPedal label="Brake" tone="brake" value={pedals.brake}
            onPress={(v) => setPointer('brake', v)} onRelease={() => setPointer('brake', 0)} />
          <TouchPedal label="Accelerate" tone="throttle" value={pedals.throttle}
            onPress={(v) => setPointer('throttle', v)} onRelease={() => setPointer('throttle', 0)} />
        </div>
      </div>

      <div className="td-touch-right">
        <Shifter gear={gear} onSelect={(g) => td().selectGear(g)} hotkeys={['', '']} />
        <div className="td-touch-steer">
          <button
            className="td-handbrake"
            aria-pressed={pedals.handbrake > 0.5}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              setPointer('handbrake', 1)
            }}
            onLostPointerCapture={() => setPointer('handbrake', 0)}
          >
            Hand&shy;brake
          </button>
          {steerMode === 'wheel' ? (
            <SteeringWheel value={pedals.steer} onChange={(v) => td().setWheel(v)} />
          ) : (
            <div className="td-tilt" aria-live="off">
              <div className="td-tilt-bar"><span style={{ left: `${50 - pedals.steer * 50}%` }} /></div>
              Tilt to steer
            </div>
          )}
        </div>
      </div>

      {sheet && (
        <div className="td-sheet" role="dialog" aria-label="Settings">
          <button className="td-sheet-close" onClick={() => setSheet(false)} aria-label="Close settings">✕</button>
          <TestDriveSettings touch />
        </div>
      )}

      <div className="td-portrait" role="alert">
        <div className="td-portrait-phone" aria-hidden />
        <p>Turn your phone sideways to drive.</p>
      </div>
    </div>
  )
}
