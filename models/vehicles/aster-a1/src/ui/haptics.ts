import { EngineHum } from '../sim/feel.ts'
import { CAN_BUZZ, TOUCH } from './touchPrefs.ts'

/**
 * The phone's vibration motor. There is one, and each call to `navigator.vibrate` cuts off the one before, so everything
 * that vibrates goes through here: single buzzes come first and the engine's beat waits for them.
 */
const hum = new EngineHum()
const phone = CAN_BUZZ && typeof matchMedia === 'function' && matchMedia(TOUCH).matches

/** One buzz: a knock, or the clutch starting to bite. */
export function buzzOnce(ms: number) {
  if (!CAN_BUZZ) return
  navigator.vibrate(ms)
  hum.hold(performance.now(), ms)
}

/** Each frame while the engine's beat is wanted. Browsers allow vibration only after the first touch. */
export function engineBeat(rpm: number, throttle: number, timeScale: number) {
  if (!phone || navigator.userActivation?.hasBeenActive === false) return
  const run = hum.next(performance.now(), rpm, throttle, timeScale)
  if (run) navigator.vibrate(run)
}

/** The engine's beat is not wanted (paused, a replay, switched off, the view closed). Leaves a single buzz alone. */
export function stopEngineBeat() {
  if (phone && hum.stop(performance.now())) navigator.vibrate(0)
}
