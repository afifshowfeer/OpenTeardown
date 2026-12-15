import { useEffect } from 'react'
import { Dock, Looks, Pedal, Select, Stick, Toggle, useKeys, type Action } from '@openteardown/core/controls'
import { GEARS, type Gear } from '../sim/drivetrain.ts'
import { car, useDrive, type PedalName } from '../sim/driveStore.ts'
import { currentPedals, LOOKS } from '../sim/driveView.ts'
import Shifter from './Shifter.tsx'

const PEDALS: PedalName[] = ['clutch', 'brake', 'throttle']

function selectGear(gear: Gear) {
  car.selectGear(gear, currentPedals())
}

/** One place up or down the lever's order: R, N, 1 to 5. */
function shift(by: number) {
  const gear = GEARS[GEARS.indexOf(car.gear) + by]
  if (gear !== undefined) selectGear(gear)
}

function ignition() {
  car.ignition(currentPedals())
}

function releaseAll() {
  for (const pedal of PEDALS) {
    useDrive.getState().setPointer(pedal, 0)
    useDrive.getState().hold(pedal, false)
  }
}

const hold = (pedal: PedalName) => (down: boolean) => useDrive.getState().hold(pedal, down)

const ACTIONS: Action[] = [
  { id: 'throttle', label: 'Accelerate', keys: ['KeyW', 'ArrowUp'], hold: hold('throttle') },
  { id: 'brake', label: 'Brake', keys: ['KeyS', 'ArrowDown'], hold: hold('brake') },
  { id: 'clutch', label: 'Clutch', keys: ['ShiftLeft', 'ShiftRight', 'Space'], hold: hold('clutch') },
  { id: 'ignition', label: 'Start or stop the engine', keys: ['KeyI'], press: ignition },
  { id: 'up', label: 'Gear up', keys: ['KeyE'], press: () => shift(1) },
  { id: 'down', label: 'Gear down', keys: ['KeyQ'], press: () => shift(-1) },
  ...([1, 2, 3, 4, 5] as const).map((g) => ({ id: `gear${g}`, label: `Gear ${g}`, keys: [`Digit${g}`], press: () => selectGear(g) })),
  { id: 'reverse', label: 'Reverse', keys: ['KeyR'], press: () => selectGear('R') },
  { id: 'neutral', label: 'Neutral', keys: ['KeyN', 'Digit0'], press: () => selectGear('N') },
  { id: 'release', label: 'Let go of all pedals', keys: ['KeyX'], press: releaseAll },
]

/** The right mouse button, held anywhere on the dock, is the clutch: it leaves the left one for the stick or lever. */
function useRightButtonClutch() {
  useEffect(() => {
    let held = false
    let menu = false
    const inDock = (e: Event) => e.target instanceof Element && !!e.target.closest('.dock')
    const down = (e: MouseEvent) => {
      if (e.button !== 2 || !inDock(e)) return
      held = menu = true
      hold('clutch')(true)
    }
    const up = (e: MouseEvent) => {
      if (e.button !== 2 || !held) return
      held = false
      hold('clutch')(false)
    }
    const contextMenu = (e: Event) => {
      if (menu || inDock(e)) e.preventDefault()
      menu = false
    }
    window.addEventListener('mousedown', down)
    window.addEventListener('mouseup', up)
    window.addEventListener('contextmenu', contextMenu)
    return () => {
      window.removeEventListener('mousedown', down)
      window.removeEventListener('mouseup', up)
      window.removeEventListener('contextmenu', contextMenu)
    }
  }, [])
}

/** Clutch, a stick for accelerator and brake, the gear lever and the ignition. */
export default function DriveControls() {
  const setPointer = useDrive((s) => s.setPointer)
  const speed = useDrive((s) => Math.round(Math.abs(s.readout.speedKmh)))
  const rpm = useDrive((s) => Math.round(s.readout.rpm / 50) * 50)
  const message = useDrive((s) => s.readout.message)
  const pedals = useDrive((s) => s.readout.pedals)
  const clutchDown = useDrive((s) => s.held.clutch)
  const gear = useDrive((s) => s.readout.gear)
  const engine = useDrive((s) => s.readout.engine)
  const slowMotion = useDrive((s) => s.slowMotion)
  const setSlowMotion = useDrive((s) => s.setSlowMotion)
  const xray = useDrive((s) => s.xray)
  const setXray = useDrive((s) => s.setXray)
  const look = useDrive((s) => s.look)
  const setLook = useDrive((s) => s.setLook)
  const antiStall = useDrive((s) => s.antiStall)
  const setAntiStall = useDrive((s) => s.setAntiStall)
  const keys = useKeys('drive', ACTIONS)
  useRightButtonClutch()

  return (
    <Dock
      settings={
        <>
          <Looks looks={LOOKS} value={look} onChange={setLook} />
          <Select label="Motion" value={slowMotion} onChange={setSlowMotion}
            options={[[1, 'real speed'], [5, '5× slower'], [20, '20× slower'], [60, '60× slower']]} />
          <Toggle label="Clutch anti-stall" checked={antiStall} onChange={setAntiStall} />
          <Toggle label="See-through casings" checked={xray} onChange={setXray} />
        </>
      }
      keys={keys}
      note="The right mouse button, held on the controls, is also the clutch."
    >
      {/* The side panel is put away on a phone, so the figures needed to drive show here. */}
      <div className="hud">
        <span><strong>{speed}</strong> km/h</span>
        <span><strong>{rpm}</strong> rpm</span>
        <span>gear <strong>{gear}</strong></span>
        {message && <span className="warn" role="status">{message}</span>}
      </div>
      <button className={`ignition ${engine}`} onClick={ignition}>
        {engine === 'off' ? 'Start engine' : engine === 'cranking' ? 'Cranking…' : 'Stop engine'} <kbd>{keys.name('ignition')}</kbd>
      </button>
      <Pedal
        label="Clutch"
        hotkey={keys.name('clutch')}
        tone="clutch"
        value={pedals.clutch}
        set={(value) => setPointer('clutch', value)}
        onDown={() => {
          setPointer('clutch', 0)
          hold('clutch')(!clutchDown)
        }}
        onDoubleClick={() => {}}
      />
      <Stick value={pedals.throttle - pedals.brake} up="Accelerate" down="Brake"
        onChange={(value) => {
          setPointer('throttle', Math.max(0, value))
          setPointer('brake', Math.max(0, -value))
        }} />
      <Shifter gear={gear} onSelect={selectGear} hotkeys={[keys.name('down'), keys.name('up')]} />
    </Dock>
  )
}
