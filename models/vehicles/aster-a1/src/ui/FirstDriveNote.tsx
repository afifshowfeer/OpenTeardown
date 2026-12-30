import { useTestDrive } from '../sim/testDriveStore.ts'
import { TOUCH, useTouchPrefs } from './touchPrefs.ts'
import './firstDrive.css'

/**
 * A first drive has the anti-stall on (testDriveStore.ts `firstDrive`), since the clutch is the first hurdle of a car like
 * this for many. One line among the messages says so and switches it off, and goes once the car is under way (on a phone it
 * waits until the card that explains the controls is gone). The clutch stays the driver's to press, and so do the gears;
 * later drives start without the help unless it was chosen.
 */
export function FirstDriveNote() {
  const show = useTestDrive((s) => s.firstDrive && !s.replay && s.sim.state === 'ready' && s.world.state === 'ready')
  const coached = useTouchPrefs((s) => s.coached)
  if (!show || (!coached && window.matchMedia(TOUCH).matches)) return null
  return (
    <p className="td-first-drive">
      First drive: anti-stall eases the clutch up when you let go.
      <button onClick={() => useTestDrive.getState().setAntiStall(false)}>Switch it off</button>
    </p>
  )
}
