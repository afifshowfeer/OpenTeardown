import { useEffect, useState } from 'react'
import { tap, useAway, useEscape } from '@openteardown/core/controls'
import { Assist } from '../sim/assists.ts'
import { currentDriver, useDrive } from '../sim/driveStore.ts'
import type { Switches as SwitchState } from '../sim/driveHand.ts'
import { LAMP } from '../sim/lamps.ts'

/**
 * The truck's switches behind one button (TRUCK_REVAMP.md 4.7): the lock switch, the front drive, the hand throttle, the beacons
 * and the horn; with a mouse also the spring brake valve and the engine brake's stalk, which have their own buttons on a touch
 * screen. The other lamps and the key are in the top bar. Each shows where it is now, and works from any finger.
 */
export default function Switches({ touch, onClose }: { touch?: boolean; onClose: () => void }) {
  const automatic = useDrive((s) => s.assist) === Assist.automatic
  const [sw, setSw] = useState<SwitchState>(() => ({ ...currentDriver().sw }))
  // Kept up to date (the keys and the pad move them too).
  useEffect(() => {
    const id = setInterval(() => setSw({ ...currentDriver().sw }), 150)
    return () => clearInterval(id)
  }, [])
  useEscape(true, onClose)
  useAway(true, '.tk-switches, [data-opens="switches"]', onClose)
  const d = currentDriver()
  const act = (fn: () => void) => () => {
    fn()
    setSw({ ...currentDriver().sw })
  }
  return (
    <div className="tk-switches" role="dialog" aria-label="Switches">
      {!touch && (
        <>
          <div className="tk-sw-row">
            <span>Spring brakes</span>
            <button className={sw.parkBrake ? 'on red' : ''} aria-pressed={sw.parkBrake === 1} {...tap(act(() => d.togglePark()))}>
              {sw.parkBrake ? 'Parked' : 'Released'}
            </button>
          </div>
          <div className="tk-sw-row">
            <span>Engine brake</span>
            <div className="tk-seg" role="radiogroup" aria-label="Engine brake stalk">
              {['Off', '0', '1', '2'].map((l, i) => (
                <button key={l} role="radio" aria-checked={sw.engineBrake === i} className={sw.engineBrake === i ? 'on' : ''}
                  {...tap(act(() => (d.sw.engineBrake = i)))}>{l}</button>
              ))}
            </div>
          </div>
        </>
      )}
      <div className="tk-sw-row">
        <span>Locks</span>
        <div className="tk-seg" role="radiogroup" aria-label="Lock switch">
          {['Off', 'Lengthways', '+ rear axles', '+ front axles'].map((l, i) => (
            <button key={l} role="radio" aria-checked={sw.locks === i} className={sw.locks === i ? 'on amber' : ''}
              {...tap(act(() => (d.sw.locks = i)))}>{l}</button>
          ))}
        </div>
      </div>
      <div className="tk-sw-row">
        <span>Front drive</span>
        <button className={sw.frontDrive ? 'on green' : ''} aria-pressed={sw.frontDrive === 1} {...tap(act(() => d.toggleFront()))}>
          {sw.frontDrive ? '8x8' : '8x4'}
        </button>
      </div>
      <div className="tk-sw-row">
        <span>Hand throttle</span>
        <div className="tk-seg">
          <button aria-label="Hand throttle down" {...tap(act(() => d.handThrottle(-1)))}>−</button>
          <b>{sw.handThrottle ? `${sw.handThrottle} rpm` : 'off'}</b>
          <button aria-label="Hand throttle up" {...tap(act(() => d.handThrottle(1)))}>+</button>
        </div>
      </div>
      <div className="tk-sw-row">
        <span>Beacons and horn</span>
        <div className="tk-seg">
          <button aria-pressed={!!(sw.lamps & LAMP.beacon)} className={sw.lamps & LAMP.beacon ? 'on amber' : ''} {...tap(act(() => d.toggleLamp(LAMP.beacon)))}>Beacons</button>
          <button onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); d.keys.horn = true }} onLostPointerCapture={() => (d.keys.horn = false)}>Horn (hold)</button>
        </div>
      </div>
      {automatic && (
        <div className="tk-sw-row">
          <span>Automatic</span>
          <button aria-pressed={sw.autoHold === 1} className={sw.autoHold ? 'on green' : ''} {...tap(act(() => d.toggleHold()))}>{sw.autoHold ? 'Gear held' : 'Hold the gear'}</button>
        </div>
      )}
      <button className="tk-sw-close" {...tap(onClose)}>Done</button>
    </div>
  )
}
