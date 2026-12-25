import { useState } from 'react'
import { Icon } from '@openteardown/core/controls'
import { clutchEngagement } from '../sim/drivetrain.ts'
import { setTilt, useTestDrive } from '../sim/testDriveStore.ts'
import Shifter from './Shifter.tsx'
import SteeringWheel from '@openteardown/drive/ui/SteeringWheel.tsx'
import TestDriveBar from './TestDriveBar.tsx'
import TouchClutch from '@openteardown/drive/ui/TouchClutch.tsx'
import TouchFoot from '@openteardown/drive/ui/TouchFoot.tsx'
import { SteerChoice, TiltBar, TurnPhone } from '@openteardown/drive/ui/SteerRows.tsx'
import { useTilt } from '@openteardown/drive/ui/tilt.ts'
import { useTouchPrefs } from './touchPrefs.ts'

const td = () => useTestDrive.getState()

/** Where the clutch starts to bite and where it is fully up (pedal travel, 1 = down): drivetrain.clutchEngagement. */
const BITE = { start: 0.9, full: 0.3 }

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
 * Along the top, the bar shared with the laptop (TestDriveBar): settings, speed and gear, the engine and lamps, the
 * camera, the corner window, replay and reset, each a symbol that works while the thumbs hold the controls. A card
 * explains the layout the first time (and from Settings, How to drive).
 */
export default function TouchDrive() {
  // Primitives only, so the layout redraws when a figure it shows changes, not on every readout (ten a second).
  const gear = useTestDrive((s) => s.readout?.gear ?? 'N')
  const speed = useTestDrive((s) => Math.round(s.readout?.speedKmh ?? 0))
  const clutchDown = useTestDrive((s) => s.readout?.pedals.clutch ?? 0)
  const handbrakeOn = useTestDrive((s) => (s.readout?.pedals.handbrake ?? 0) > 0.5)
  const brake = useTestDrive((s) => s.readout?.pedals.brake ?? 0)
  const throttle = useTestDrive((s) => s.readout?.pedals.throttle ?? 0)
  const steer = useTestDrive((s) => s.readout?.pedals.steer ?? 0)
  const pointer = useTestDrive((s) => s.pointer)
  const steerMode = useTouchPrefs((s) => s.steer)
  const reverse = useTouchPrefs((s) => s.reverse)
  const coached = useTouchPrefs((s) => s.coached)
  const [help, setHelp] = useState(false)
  useTilt(steerMode === 'tilt', reverse, setTilt)
  const { setPointer } = td()
  const tilt = steerMode === 'tilt'

  const clutch = (
    <TouchClutch value={Math.max(pointer.clutch, clutchDown)} onChange={(v) => setPointer('clutch', v)} onRelease={() => td().letGoClutch()} bite={BITE} engagement={clutchEngagement} />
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
      aria-label="Handbrake"
    >
      <Icon name="handbrake" />
    </button>
  )

  return (
    <div className={`td-touch ${tilt ? 'tilt' : 'wheel'}`}>
      <TestDriveBar touch onHelp={() => setHelp(true)} />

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

      {tilt && <TiltBar steer={steer} />}

      {(help || !coached) && <Coach onClose={() => {
        setHelp(false)
        useTouchPrefs.getState().setCoached(true)
      }} />}

      <TurnPhone />
    </div>
  )
}

/** How to drive: the layout for each steering choice, pulling away, and the cameras. Shown once, and from "?". */
function Coach({ onClose }: { onClose: () => void }) {
  const steer = useTouchPrefs((s) => s.steer)
  const tilt = steer === 'tilt'
  return (
    <div className="td-coach" role="dialog" aria-label="How to drive">
      <div className="td-coach-card">
        <SteerChoice usePrefs={useTouchPrefs} />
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
          <b>Pulling away:</b> start the engine (<Icon name="power" className="inline" />), clutch down, drag to 1, a touch of
          accelerator, then slide the clutch down slowly until the car moves. {tilt && 'Hold the phone like a wheel; Settings can centre it.'}
        </p>
        <ul className="td-coach-keys">
          <li><Icon name="power" className="inline" /> Engine</li>
          <li><Icon name="pip" className="inline" /> A part (the suspension) in a corner window</li>
          <li><Icon name="camera" className="inline" /> Cameras</li>
          <li><Icon name="replay" className="inline" /> Replay the newest moment</li>
          <li><Icon name="reset" className="inline" /> Reset: on a road where it is, else to the nearest road</li>
          <li><Icon name="handbrake" className="inline" /> Handbrake: tap for on or off, hold for a moment&rsquo;s pull</li>
          <li><Icon name="settings" className="inline" /> Settings, pause and this card</li>
        </ul>
        <p className="td-coach-how">
          The lamp buttons each work with one tap: the headlamps step through Auto, Off, Side and Dipped; hold the main beam
          to flash it. Every button at the top works while your thumbs hold the pedals or the wheel. Drag in the view or the
          corner to look round (it stays, following the car); double-tap to put it back.
        </p>
        <button className="primary" onClick={onClose}>Drive</button>
      </div>
    </div>
  )
}
