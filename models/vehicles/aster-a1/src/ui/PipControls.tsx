import {
  CAMERA_LABELS, DRIVING_CAMERAS, SYSTEM_CAMERAS, useTestDrive, type CameraMode,
} from '../sim/testDriveStore.ts'
import { useTouchPrefs } from './touchPrefs.ts'

const td = () => useTestDrive.getState()

/** Opens or closes the corner window (picture in picture). Marked with a dot until it has been used once. */
export function PipButton({ hotkey }: { hotkey?: string }) {
  const on = useTestDrive((s) => s.pip.on)
  const used = useTouchPrefs((s) => s.pipUsed)
  return (
    <button
      className={used ? 'td-pip-button' : 'td-pip-button fresh'}
      aria-pressed={on}
      title="Show a part (the suspension at first) in a corner window while you drive"
      onClick={() => {
        td().togglePip()
        useTouchPrefs.getState().setPipUsed()
      }}
    >
      ⧉ {on ? 'Hide parts' : 'Watch parts'}{hotkey && <kbd>{hotkey}</kbd>}
    </button>
  )
}

/** The corner window's own bar: which camera it shows (a list), swap with the main view, close. */
export function PipBar({ swapKey }: { swapKey?: string }) {
  const inset = useTestDrive((s) => s.pip.inset.mode)
  return (
    <>
      <select aria-label="Camera in the corner window" value={inset} onChange={(e) => td().setPip(e.target.value as CameraMode)}>
        <optgroup label="Parts">
          {SYSTEM_CAMERAS.map((c) => <option key={c} value={c}>{CAMERA_LABELS[c]}</option>)}
        </optgroup>
        <optgroup label="Driving">
          {DRIVING_CAMERAS.map((c) => <option key={c} value={c}>{CAMERA_LABELS[c]}</option>)}
        </optgroup>
      </select>
      <span className="td-pip-hint" aria-hidden>drag to turn</span>
      <button onClick={() => td().swapPip()} title="Swap the main view and the corner window" aria-label="Swap the main view and the corner window">
        ⇄{swapKey && <kbd>{swapKey}</kbd>}
      </button>
      <button onClick={() => td().togglePip()} aria-label="Close the corner window">✕</button>
    </>
  )
}
