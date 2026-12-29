import { ASSIST_NAMES, Assist } from '../sim/assists.ts'
import { ASSIST_HINTS, useDrive } from '../sim/driveStore.ts'

/**
 * Asked before the first drive: how the gearbox is to be worked. The two manual modes first, then the two that help more. It is in
 * Settings, Driving afterwards, and on a computer in the bar.
 */
export default function ModeCard() {
  const choice = (level: number, main?: boolean) => (
    <button key={level} className={main ? 'tk-mode main' : 'tk-mode'} onClick={() => useDrive.getState().chooseMode(level)}>
      <strong>{ASSIST_NAMES[level]}</strong>
      <span>{ASSIST_HINTS[level]}</span>
    </button>
  )
  return (
    <div className="td-coach tk-modes" role="dialog" aria-modal aria-label="How do you want to shift?">
      <div className="td-coach-card">
        <h3>18-speed manual: how do you want to shift?</h3>
        <div className="tk-modes-row">{choice(Assist.real, true)}{choice(Assist.ultra, true)}</div>
        <p>Or let the truck do more:</p>
        <div className="tk-modes-row">{choice(Assist.helped)}{choice(Assist.automatic)}</div>
        <p>You can change it in Settings, standing still in neutral.</p>
      </div>
    </div>
  )
}
