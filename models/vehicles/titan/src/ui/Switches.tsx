import { useEffect, useState } from 'react'
import { currentDriver, currentTruck } from '../sim/driveStore.ts'
import type { Switches as SwitchState } from '../sim/driveHand.ts'
import { HEAD_SWITCH, headAt, LAMP } from '../sim/lamps.ts'

/**
 * The truck's switches behind one button (TRUCK.md phase 9 step 2, touch): the spring brake valve, the engine brake stalk,
 * the lock switch, the front drive switch, the hand throttle, the lamps, the horn and the key. The same panel opens from
 * the mouse's bar. Each shows where it is now.
 */
export default function Switches({ onClose }: { onClose: () => void }) {
  const [sw, setSw] = useState<SwitchState>(() => ({ ...currentDriver().sw }))
  // Kept up to date (the keys and the pad move them too).
  useEffect(() => {
    const id = setInterval(() => setSw({ ...currentDriver().sw }), 150)
    return () => clearInterval(id)
  }, [])
  const d = currentDriver()
  const act = (fn: () => void) => () => {
    fn()
    setSw({ ...currentDriver().sw })
  }
  const running = () => !!currentTruck()?.engine.running
  return (
    <div className="tk-switches" role="dialog" aria-label="Switches">
      <div className="tk-sw-row">
        <span>Spring brakes</span>
        <button className={sw.parkBrake ? 'on red' : ''} aria-pressed={sw.parkBrake === 1} onClick={act(() => d.togglePark())}>
          {sw.parkBrake ? 'Parked' : 'Released'}
        </button>
      </div>
      <div className="tk-sw-row">
        <span>Engine brake</span>
        <div className="tk-seg" role="radiogroup" aria-label="Engine brake stalk">
          {['Off', '0', '1', '2'].map((l, i) => (
            <button key={l} role="radio" aria-checked={sw.engineBrake === i} className={sw.engineBrake === i ? 'on' : ''}
              onClick={act(() => (d.sw.engineBrake = i))}>{l}</button>
          ))}
        </div>
      </div>
      <div className="tk-sw-row">
        <span>Locks</span>
        <div className="tk-seg" role="radiogroup" aria-label="Lock switch">
          {['Off', 'Lengthways', '+ rear axles', '+ front axles'].map((l, i) => (
            <button key={l} role="radio" aria-checked={sw.locks === i} className={sw.locks === i ? 'on amber' : ''}
              onClick={act(() => (d.sw.locks = i))}>{l}</button>
          ))}
        </div>
      </div>
      <div className="tk-sw-row">
        <span>Front drive</span>
        <button className={sw.frontDrive ? 'on green' : ''} aria-pressed={sw.frontDrive === 1} onClick={act(() => d.toggleFront())}>
          {sw.frontDrive ? '8x8' : '8x4'}
        </button>
      </div>
      <div className="tk-sw-row">
        <span>Hand throttle</span>
        <div className="tk-seg">
          <button aria-label="Hand throttle down" onClick={act(() => d.handThrottle(-1))}>−</button>
          <b>{sw.handThrottle ? `${sw.handThrottle} rpm` : 'off'}</b>
          <button aria-label="Hand throttle up" onClick={act(() => d.handThrottle(1))}>+</button>
        </div>
      </div>
      <div className="tk-sw-row">
        <span>Lamps</span>
        <div className="tk-seg">
          <button onClick={act(() => d.cycleLamps())} className={sw.lamps & (LAMP.side | LAMP.dipped | LAMP.auto) ? 'on' : ''}
            aria-label={`Headlamp switch: ${HEAD_SWITCH[headAt(sw.lamps)].label}`}>{HEAD_SWITCH[headAt(sw.lamps)].label}</button>
          <button aria-pressed={!!(sw.lamps & LAMP.main)} className={sw.lamps & LAMP.main ? 'on' : ''} onClick={act(() => d.toggleLamp(LAMP.main))}>Main</button>
          <button aria-pressed={!!(sw.lamps & LAMP.left)} className={sw.lamps & LAMP.left ? 'on amber' : ''} onClick={act(() => d.toggleLamp(LAMP.left))}>◀</button>
          <button aria-pressed={!!(sw.lamps & LAMP.right)} className={sw.lamps & LAMP.right ? 'on amber' : ''} onClick={act(() => d.toggleLamp(LAMP.right))}>▶</button>
          <button aria-pressed={!!(sw.lamps & LAMP.hazards)} className={sw.lamps & LAMP.hazards ? 'on amber' : ''} onClick={act(() => d.toggleLamp(LAMP.hazards))}>Hazards</button>
          <button aria-pressed={!!(sw.lamps & LAMP.beacon)} className={sw.lamps & LAMP.beacon ? 'on amber' : ''} onClick={act(() => d.toggleLamp(LAMP.beacon))}>Beacons</button>
        </div>
      </div>
      <div className="tk-sw-row">
        <span>More lamps</span>
        <div className="tk-seg">
          {([['Driving', LAMP.driving], ['Roof', LAMP.roof], ['Fog', LAMP.fog], ['Rear fog', LAMP.rearFog], ['Work', LAMP.work], ['Cab', LAMP.cab]] as const).map(([label, bit]) => (
            <button key={label} aria-pressed={!!(sw.lamps & bit)} className={sw.lamps & bit ? 'on' : ''} onClick={act(() => d.toggleLamp(bit))}>{label}</button>
          ))}
        </div>
      </div>
      <div className="tk-sw-row">
        <span>Horn and key</span>
        <div className="tk-seg">
          <button onPointerDown={() => (d.keys.horn = true)} onPointerUp={() => (d.keys.horn = false)} onPointerLeave={() => (d.keys.horn = false)}>Horn</button>
          <button onPointerDown={() => d.ignition(true, running())} onPointerUp={() => d.ignition(false, running())}
            onPointerLeave={() => d.ignition(false, running())}>{sw.key === 0 ? 'Start (hold)' : sw.key === 2 ? 'Starting…' : 'Engine off'}</button>
        </div>
      </div>
      <button className="tk-sw-close" onClick={onClose}>Done</button>
    </div>
  )
}
