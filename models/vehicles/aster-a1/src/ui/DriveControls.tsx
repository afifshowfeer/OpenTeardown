import { useEffect, useRef, type PointerEvent } from 'react'
import type { Gear } from '../sim/drivetrain.ts'
import { car, useDrive, type Look, type PedalName } from '../sim/driveStore.ts'
import { currentPedals, LOOKS } from '../sim/driveView.ts'

const PEDALS: { pedal: PedalName; label: string; key: string }[] = [
  { pedal: 'clutch', label: 'Clutch', key: 'A' },
  { pedal: 'brake', label: 'Brake', key: 'S' },
  { pedal: 'throttle', label: 'Accelerator', key: 'D' },
]

/** The usual five-speed gate: 1-3-5 across the top, 2-4-R across the bottom, neutral between. */
const GATE: { gear: Gear; area: string }[] = [
  { gear: 1, area: 'g1' }, { gear: 3, area: 'g3' }, { gear: 5, area: 'g5' },
  { gear: 'N', area: 'gn' },
  { gear: 2, area: 'g2' }, { gear: 4, area: 'g4' }, { gear: 'R', area: 'gr' },
]

const KEYS: Record<string, PedalName> = {
  a: 'clutch', s: 'brake', d: 'throttle', arrowup: 'throttle', arrowdown: 'brake',
}

function selectGear(gear: Gear) {
  car.selectGear(gear, currentPedals())
}

function ignition() {
  car.ignition(currentPedals())
}

function Pedal({ pedal, label, hotkey }: { pedal: PedalName; label: string; hotkey: string }) {
  const value = useDrive((s) => s.readout.pedals[pedal])
  const setPointer = useDrive((s) => s.setPointer)
  const track = useRef<HTMLDivElement>(null)

  const fromPointer = (e: PointerEvent) => {
    const box = track.current!.getBoundingClientRect()
    setPointer(pedal, (e.clientY - box.top) / box.height)
  }

  return (
    <div className="pedal">
      <div
        ref={track}
        className={`pedal-track ${pedal}`}
        role="slider"
        aria-label={`${label} pedal`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(value * 100)}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          fromPointer(e)
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && fromPointer(e)}
        onDoubleClick={() => setPointer(pedal, 0)}
        onWheel={(e) => setPointer(pedal, useDrive.getState().pointer[pedal] + (e.deltaY > 0 ? 0.04 : -0.04))}
        onKeyDown={(e) => {
          const step = e.key === 'PageDown' ? 0.1 : e.key === 'PageUp' ? -0.1 : 0
          if (step) {
            e.preventDefault()
            setPointer(pedal, useDrive.getState().pointer[pedal] + step)
          }
        }}
      >
        <div className="pedal-fill" style={{ height: `${value * 100}%` }} />
        <div className="pedal-pad" style={{ top: `${value * 78}%`, rotate: `${value * 14}deg` }} />
      </div>
      <span className="pedal-label">
        {label} <kbd>{hotkey}</kbd>
      </span>
      <span className="pedal-value">{Math.round(value * 100)}%</span>
    </div>
  )
}

/** Pedals, gear lever and ignition for the drive view, with keyboard control. */
export default function DriveControls() {
  const hold = useDrive((s) => s.hold)
  const setPointer = useDrive((s) => s.setPointer)
  const gear = useDrive((s) => s.readout.gear)
  const engine = useDrive((s) => s.readout.engine)
  const slowMotion = useDrive((s) => s.slowMotion)
  const setSlowMotion = useDrive((s) => s.setSlowMotion)
  const xray = useDrive((s) => s.xray)
  const setXray = useDrive((s) => s.setXray)
  const look = useDrive((s) => s.look)
  const setLook = useDrive((s) => s.setLook)

  useEffect(() => {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
      const key = e.key.toLowerCase()
      if (KEYS[key]) {
        e.preventDefault()
        hold(KEYS[key], true)
      } else if (e.repeat) {
        return
      } else if ('12345'.includes(key)) {
        selectGear(Number(key) as Gear)
      } else if (key === 'r') {
        selectGear('R')
      } else if (key === 'n' || key === '0') {
        selectGear('N')
      } else if (key === 'i') {
        ignition()
      } else if (key === 'x') {
        for (const { pedal } of PEDALS) setPointer(pedal, 0)
      }
    }
    const up = (e: KeyboardEvent) => {
      const pedal = KEYS[e.key.toLowerCase()]
      if (pedal) hold(pedal, false)
    }
    const release = () => PEDALS.forEach(({ pedal }) => hold(pedal, false))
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
        <button className={`ignition ${engine}`} onClick={ignition}>
          {engine === 'off' ? 'Start engine' : engine === 'cranking' ? 'Cranking…' : 'Stop engine'} <kbd>I</kbd>
        </button>
        <div className="gate" role="radiogroup" aria-label="Gear lever">
          {GATE.map(({ gear: g, area }) => (
            <button
              key={String(g)}
              role="radio"
              aria-checked={gear === g}
              className={gear === g ? 'current' : ''}
              style={{ gridArea: area }}
              onClick={() => selectGear(g)}
            >
              {g}
            </button>
          ))}
        </div>
        <div className="looks" role="group" aria-label="Look at">
          {(Object.keys(LOOKS) as Look[]).map((name) => (
            <button key={name} aria-pressed={look === name} onClick={() => setLook(name)}>
              {LOOKS[name].label}
            </button>
          ))}
        </div>
        <label>
          Motion{' '}
          <select value={slowMotion} onChange={(e) => setSlowMotion(Number(e.target.value))}>
            <option value={1}>real speed</option>
            <option value={5}>5× slower</option>
            <option value={20}>20× slower</option>
            <option value={60}>60× slower</option>
          </select>
        </label>
        <label>
          <input type="checkbox" checked={xray} onChange={(e) => setXray(e.target.checked)} /> See-through casings
        </label>
      </div>
      <div className="pedals">
        {PEDALS.map(({ pedal, label, key }) => (
          <Pedal key={pedal} pedal={pedal} label={label} hotkey={key} />
        ))}
      </div>
    </div>
  )
}
