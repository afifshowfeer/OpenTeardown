import { useState } from 'react'
import { Row, Segmented, Switch } from './settingsParts.tsx'
import { askForTilt, centreTilt } from './tilt.ts'
import type { createTouchPrefs } from './touchPrefs.ts'

type UsePrefs = ReturnType<typeof createTouchPrefs>

/** Steering by tilt chosen: asks the phone first. Resolves false if it (or its owner) said no. */
export async function chooseTilt(usePrefs: UsePrefs) {
  const ok = await askForTilt()
  if (ok) usePrefs.getState().setSteer('tilt')
  return ok
}

/** The settings for steering on a touch screen: the on-screen wheel or tilting the phone, and the tilt's centre and direction. */
export function SteerRows({ usePrefs, hint }: { usePrefs: UsePrefs; hint: string }) {
  const steer = usePrefs((s) => s.steer)
  const reverse = usePrefs((s) => s.reverse)
  const [tiltRefused, setTiltRefused] = useState(false)
  return (
    <>
      <Row label="Steer with" hint={tiltRefused ? <span className="warn">This browser did not allow reading the tilt.</span> : hint}>
        <Segmented label="Steer with" value={steer} options={[['wheel', 'Wheel'], ['tilt', 'Tilt']]} onChange={async (v) => {
          if (v === 'wheel') return usePrefs.getState().setSteer('wheel')
          setTiltRefused(!(await chooseTilt(usePrefs)))
        }} />
      </Row>
      {steer === 'tilt' && (
        <>
          <Row label="Straight ahead" hint="Hold the phone as it is now, then tap"><button onClick={centreTilt}>Centre</button></Row>
          <Row label="Reverse tilt" hint="For phones that report it mirrored">
            <Switch label="Reverse tilt" checked={reverse} onChange={(v) => usePrefs.getState().setReverse(v)} />
          </Row>
        </>
      )}
    </>
  )
}

/** On the how-to-drive card: steer with the wheel, or by tilting the phone. */
export function SteerChoice({ usePrefs }: { usePrefs: UsePrefs }) {
  const tilt = usePrefs((s) => s.steer) === 'tilt'
  const [refused, setRefused] = useState(false)
  return (
    <>
      <div className="td-coach-choice choices" role="group" aria-label="Steer with">
        <span>Steer with</span>
        <button aria-pressed={!tilt} onClick={() => usePrefs.getState().setSteer('wheel')}>The wheel</button>
        <button aria-pressed={tilt} onClick={async () => setRefused(!(await chooseTilt(usePrefs)))}>Tilting the phone</button>
      </div>
      {refused && <p className="warn">This browser did not allow reading the tilt; the wheel it is.</p>}
    </>
  )
}

/** Where the tilt steers now (−1 right to 1 left), at the bottom of the screen. */
export function TiltBar({ steer }: { steer: number }) {
  return (
    <div className="td-tilt" aria-live="off">
      <div className="td-tilt-bar"><span style={{ left: `${50 - steer * 50}%` }} /></div>
      Tilt to steer
    </div>
  )
}

/** A phone held upright: turn it. */
export function TurnPhone() {
  return (
    <div className="td-portrait" role="alert">
      <div className="td-portrait-phone" aria-hidden />
      <p>Turn your phone sideways to drive.</p>
    </div>
  )
}
