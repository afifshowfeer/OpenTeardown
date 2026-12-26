import { useEffect, useState } from 'react'
import {
  CAMERA_LABELS, DRIVING_CAMERAS, SYSTEM_CAMERAS, useTestDrive, type CameraMode,
} from '../sim/testDriveStore.ts'
import { useTouchPrefs } from './touchPrefs.ts'
import BarButton from '@openteardown/drive/ui/BarButton.tsx'

const td = () => useTestDrive.getState()

/** Opens or closes the corner window (picture in picture). Marked with a dot until it has been used once. */
export function PipButton({ hotkey }: { hotkey?: string }) {
  const on = useTestDrive((s) => s.pip.on)
  const used = useTouchPrefs((s) => s.pipUsed)
  return (
    <BarButton icon="pip" hotkey={hotkey} pressed={on} className={used ? 'td-pip-button' : 'td-pip-button fresh'}
      label={on ? 'Close the corner window' : 'Watch a part (the suspension at first) in a corner window'}
      onClick={() => {
        td().togglePip()
        useTouchPrefs.getState().setPipUsed()
      }} />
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

/** Roads where the suspension is worth watching, and the camera that shows it best (the town link's middle only). */
const SHOWS: Record<string, { camera: CameraMode; what: string; from?: number; to?: number }> = {
  pothole_lane: { camera: 'frontLeft', what: 'the front suspension take the potholes' },
  rock_garden: { camera: 'suspension', what: 'all four wheels climb over the rocks' },
  town_link: { camera: 'suspension', what: 'the suspension on the rollers and bumps ahead', from: 35, to: 235 },
  forest_trail: { camera: 'suspension', what: 'the suspension on the ruts and washboard' },
  town_north: { camera: 'frontLeft', what: 'the suspension over the speed bumps' },
  town_south: { camera: 'frontLeft', what: 'the suspension over the speed bumps' },
}
const TIP_SECONDS = 9

/**
 * A tip on a road where the suspension is busy, while the corner window is shut: one button opens it on the camera
 * that shows it best. Offered once per road a visit to the view.
 */
export function PipTip() {
  const road = useTestDrive((s) => s.readout?.road ?? null)
  const roadS = useTestDrive((s) => Math.round(s.readout?.roadS ?? 0))
  const pipOn = useTestDrive((s) => s.pip.on)
  const replay = useTestDrive((s) => !!s.replay)
  const [offered] = useState(() => new Set<string>())
  const [tip, setTip] = useState<string | null>(null)

  const show = road ? SHOWS[road] : undefined
  const here = !!show && roadS >= (show.from ?? -Infinity) && roadS <= (show.to ?? Infinity)
  useEffect(() => {
    if (!road || !here || pipOn || replay || offered.has(road)) return
    offered.add(road)
    setTip(road)
  }, [road, here, pipOn, replay, offered])
  useEffect(() => {
    if (!tip) return
    const t = window.setTimeout(() => setTip(null), TIP_SECONDS * 1000)
    return () => window.clearTimeout(t)
  }, [tip])
  useEffect(() => {
    if (pipOn) setTip(null)
  }, [pipOn])

  if (!tip) return null
  const s = SHOWS[tip]
  return (
    <div className="td-tip" role="status">
      <span>Watch {s.what}?</span>
      <button className="primary" onClick={() => {
        td().setPip(s.camera)
        useTouchPrefs.getState().setPipUsed()
        setTip(null)
      }}>⧉ Show in a corner</button>
      <button onClick={() => setTip(null)} aria-label="No thanks">✕</button>
    </div>
  )
}
