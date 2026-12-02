import { useEffect, useRef, type PointerEvent } from 'react'
import { useSteer, type SteerLook } from '../sim/steerStore.ts'
import { STEER_LOOKS } from '../sim/steerView.ts'

const RAD = Math.PI / 180

/** A steering wheel to drag round, plus a slider, buttons and the arrow keys. */
export default function SteerControls() {
  const wheel = useSteer((s) => s.readout.wheel)
  const max = useSteer((s) => s.readout.maxDegrees)
  const target = useSteer((s) => s.target)
  const setTarget = useSteer((s) => s.setTarget)
  const hold = useSteer((s) => s.hold)
  const look = useSteer((s) => s.look)
  const setLook = useSteer((s) => s.setLook)
  const xray = useSteer((s) => s.xray)
  const setXray = useSteer((s) => s.setXray)
  const drag = useRef<{ angle: number } | null>(null)
  const lock = max * RAD
  const clamp = (a: number) => Math.max(-lock, Math.min(lock, a))

  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        hold(e.key === 'ArrowLeft' ? 'left' : 'right', true)
      } else if (e.key === 'Home' || e.key.toLowerCase() === 'c') {
        setTarget(0)
      }
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') hold(e.key === 'ArrowLeft' ? 'left' : 'right', false)
    }
    const release = () => {
      hold('left', false)
      hold('right', false)
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', release)
      release()
    }
  }, [hold, setTarget])

  /** Screen angle of the pointer about the wheel's centre; anticlockwise on screen is a left turn. */
  const pointerAngle = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return -Math.atan2(e.clientY - (box.top + box.height / 2), e.clientX - (box.left + box.width / 2))
  }

  return (
    <div className="drive-controls">
      <div className="drive-side">
        <div className="looks" role="group" aria-label="Look at">
          {(Object.keys(STEER_LOOKS) as SteerLook[]).map((name) => (
            <button key={name} aria-pressed={look === name} onClick={() => setLook(name)}>
              {STEER_LOOKS[name].label}
            </button>
          ))}
        </div>
        <label>
          <input type="checkbox" checked={xray} onChange={(e) => setXray(e.target.checked)} /> See-through rack and column
        </label>
      </div>
      <div className="steer-panel">
        <svg
          className="steer-wheel"
          viewBox="-60 -60 120 120"
          role="slider"
          aria-label="Steering wheel"
          aria-valuemin={-Math.round(max)}
          aria-valuemax={Math.round(max)}
          aria-valuenow={Math.round(wheel)}
          aria-valuetext={`${Math.abs(Math.round(wheel))} degrees ${wheel > 0.5 ? 'left' : wheel < -0.5 ? 'right' : 'straight'}`}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { angle: pointerAngle(e) }
          }}
          onPointerMove={(e) => {
            if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
            const angle = pointerAngle(e)
            let step = angle - drag.current.angle
            if (step > Math.PI) step -= 2 * Math.PI // unwrap across the ±180° line
            if (step < -Math.PI) step += 2 * Math.PI
            drag.current.angle = angle
            setTarget(clamp(useSteer.getState().target + step))
          }}
          onPointerUp={() => (drag.current = null)}
        >
          <g style={{ transform: `rotate(${-wheel}deg)` }}>
            <circle r={50} className="rim" />
            <circle r={13} className="hub" />
            <path d="M -50 0 L -13 0 M 13 0 L 50 0 M 0 13 L 0 50" className="spoke" />
            <rect x={-3} y={-56} width={6} height={10} rx={2} className="mark" />
          </g>
        </svg>
        <input
          type="range"
          aria-label="Steering angle"
          min={-Math.round(max)}
          max={Math.round(max)}
          step={1}
          value={Math.round(-target / RAD)}
          onChange={(e) => setTarget(clamp(-Number(e.target.value) * RAD))}
        />
        <div className="steer-buttons">
          <button onClick={() => setTarget(lock)}>Full left</button>
          <button onClick={() => setTarget(0)}>Centre <kbd>C</kbd></button>
          <button onClick={() => setTarget(-lock)}>Full right</button>
        </div>
        <span className="muted small">
          Drag the wheel round, or hold <kbd>←</kbd> <kbd>→</kbd>
        </span>
      </div>
    </div>
  )
}
