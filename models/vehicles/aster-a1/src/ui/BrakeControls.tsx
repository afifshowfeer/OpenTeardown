import { useEffect, useRef, type PointerEvent } from 'react'
import { useBrake, type BrakeLook } from '../sim/brakeStore.ts'
import { BRAKE_LOOKS } from '../sim/brakeView.ts'

const KEYS = new Set(['s', 'b', 'arrowdown'])

/** Pedal positions to try: a light touch, a normal stop, and an emergency stop. */
const PRESETS = [
  { label: 'Light', value: 0.4 },
  { label: 'Firm', value: 0.65 },
  { label: 'Emergency', value: 1 },
]

function BrakePedal() {
  const value = useBrake((s) => s.readout.pedal)
  const setPointer = useBrake((s) => s.setPointer)
  const track = useRef<HTMLDivElement>(null)
  const fromPointer = (e: PointerEvent) => {
    const box = track.current!.getBoundingClientRect()
    setPointer((e.clientY - box.top) / box.height)
  }
  return (
    <div className="pedal">
      <div
        ref={track}
        className="pedal-track brake"
        role="slider"
        aria-label="Brake pedal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          fromPointer(e)
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && fromPointer(e)}
        onDoubleClick={() => setPointer(0)}
        onWheel={(e) => setPointer(useBrake.getState().pointer + (e.deltaY > 0 ? 0.04 : -0.04))}
        onKeyDown={(e) => {
          const step = e.key === 'PageDown' ? 0.1 : e.key === 'PageUp' ? -0.1 : 0
          if (step) {
            e.preventDefault()
            setPointer(useBrake.getState().pointer + step)
          }
        }}
      >
        <div className="pedal-fill" style={{ height: `${value * 100}%` }} />
        <div className="pedal-pad" style={{ top: `${value * 78}%`, rotate: `${value * 14}deg` }} />
      </div>
      <span className="pedal-label">
        Brake <kbd>S</kbd>
      </span>
      <span className="pedal-value">{Math.round(value * 100)}%</span>
    </div>
  )
}

/** Brake pedal, speed, ABS switch and camera choices for the brake view. */
export default function BrakeControls() {
  const hold = useBrake((s) => s.hold)
  const setPointer = useBrake((s) => s.setPointer)
  const pointer = useBrake((s) => s.pointer)
  const look = useBrake((s) => s.look)
  const setLook = useBrake((s) => s.setLook)
  const xray = useBrake((s) => s.xray)
  const setXray = useBrake((s) => s.setXray)
  const abs = useBrake((s) => s.abs)
  const setAbs = useBrake((s) => s.setAbs)
  const cruise = useBrake((s) => s.cruise)
  const setCruise = useBrake((s) => s.setCruise)
  const slowMotion = useBrake((s) => s.slowMotion)
  const setSlowMotion = useBrake((s) => s.setSlowMotion)

  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (KEYS.has(key)) {
        e.preventDefault()
        hold(true)
      } else if (key === 'x' && !e.repeat) {
        setPointer(0)
      }
    }
    const up = (e: KeyboardEvent) => KEYS.has(e.key.toLowerCase()) && hold(false)
    const release = () => hold(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', release)
      release()
    }
  }, [hold, setPointer])

  return (
    <div className="drive-controls">
      <div className="drive-side">
        <div className="looks" role="group" aria-label="Look at">
          {(Object.keys(BRAKE_LOOKS) as BrakeLook[]).map((name) => (
            <button key={name} aria-pressed={look === name} onClick={() => setLook(name)}>
              {BRAKE_LOOKS[name].label}
            </button>
          ))}
        </div>
        <label className="stack">
          <span>
            Speed off the brake <strong>{cruise} km/h</strong>
          </span>
          <input type="range" min={0} max={120} step={5} value={cruise} onChange={(e) => setCruise(Number(e.target.value))} />
        </label>
        <label>
          Motion{' '}
          <select value={slowMotion} onChange={(e) => setSlowMotion(Number(e.target.value))}>
            <option value={1}>real speed</option>
            <option value={4}>4× slower</option>
            <option value={10}>10× slower</option>
            <option value={30}>30× slower</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={abs} onChange={(e) => setAbs(e.target.checked)} /> ABS
        </label>
        <label>
          <input type="checkbox" checked={xray} onChange={(e) => setXray(e.target.checked)} /> See-through casings
        </label>
      </div>
      <div className="pedals brake-pedals">
        <div className="presets" role="group" aria-label="Pedal positions">
          {PRESETS.map(({ label, value }) => (
            <button key={label} aria-pressed={Math.abs(pointer - value) < 0.01} onClick={() => setPointer(value)}>
              {label}
            </button>
          ))}
          <button onClick={() => setPointer(0)}>
            Let go <kbd>X</kbd>
          </button>
        </div>
        <BrakePedal />
      </div>
    </div>
  )
}
