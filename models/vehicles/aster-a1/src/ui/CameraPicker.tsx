import {
  CAMERA_LABELS, DRIVING_CAMERAS, SYSTEM_CAMERAS, useTestDrive, type CameraMode,
} from '../sim/testDriveStore.ts'

const td = () => useTestDrive.getState()

function Options() {
  return (
    <>
      <optgroup label="Driving">
        {DRIVING_CAMERAS.map((c) => <option key={c} value={c}>{CAMERA_LABELS[c]}</option>)}
      </optgroup>
      <optgroup label="Systems (through the body)">
        {SYSTEM_CAMERAS.map((c) => <option key={c} value={c}>{CAMERA_LABELS[c]}</option>)}
      </optgroup>
    </>
  )
}

/**
 * The cameras in two lists (TEST_DRIVE 5): the main camera, and the corner window (picture in picture) or none.
 * Every driving and system camera is in both. `keys` are the hints for the camera keys, where there are keys.
 */
export default function CameraPicker({ keys, compact }: { keys?: { main: string; corner: string; swap: string }; compact?: boolean }) {
  const mode = useTestDrive((s) => s.camera.mode)
  const pip = useTestDrive((s) => s.pip)
  return (
    <div className={compact ? 'td-cameras compact' : 'td-cameras'}>
      <label>
        <span>Camera{keys && <kbd>{keys.main}</kbd>}</span>
        <select value={mode} onChange={(e) => td().pickCamera(e.target.value as CameraMode)}>
          <Options />
        </select>
      </label>
      <label>
        <span>Corner{keys && <kbd>{keys.corner}</kbd>}</span>
        <select value={pip.on ? pip.inset.mode : ''} onChange={(e) => td().setPip(e.target.value ? (e.target.value as CameraMode) : null)}>
          <option value="">Off</option>
          <Options />
        </select>
      </label>
      {pip.on && (
        <button onClick={() => td().swapPip()} title="Swap the main camera and the corner window">
          ⇄ Swap{keys && <kbd>{keys.swap}</kbd>}
        </button>
      )}
    </div>
  )
}
