import { useEffect } from 'react'
import { Pedal, Pill, Select, Stick, Toggle, useKeys, ViewBar, ViewButton, type Action } from '@openteardown/core/controls'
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

/** The right mouse button, held on the controls, is the clutch: it leaves the left one for the stick or lever. */
function useRightButtonClutch() {
  useEffect(() => {
    let held = false
    let menu = false
    const inDock = (e: Event) => e.target instanceof Element && !!e.target.closest('.vb-dock')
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

/**
 * The engine as the test drive has it (2026-12-23): a slim bar with the key and the figures that matter (speed, rpm,
 * gear), and the hands' controls at the sides, faint until used: clutch and gear lever on the left (one hand works
 * them together; the left thumb on a phone), the accelerator and brake stick on the right (the right thumb).
 */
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

  const left = (
    <div className="drive-left">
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
      <Shifter gear={gear} onSelect={selectGear} hotkeys={[keys.name('down'), keys.name('up')]} />
    </div>
  )
  const right = (
    <Stick value={pedals.throttle - pedals.brake} up="Accelerate" down="Brake"
      onChange={(value) => {
        setPointer('throttle', Math.max(0, value))
        setPointer('brake', Math.max(0, -value))
      }} />
  )

  return (
    <ViewBar
      looks={{ looks: LOOKS, value: look, onChange: setLook }}
      settings={
        <>
          <Select label="Slow motion" value={slowMotion} onChange={setSlowMotion}
            options={[[1, 'off'], [5, '5× slower'], [20, '20× slower'], [60, '60× slower']]} />
          <Toggle label="Clutch anti-stall" checked={antiStall} onChange={setAntiStall} />
          <Toggle label="See-through casings" checked={xray} onChange={setXray} />
        </>
      }
      keys={keys}
      note="The right mouse button, held on the controls, is also the clutch."
      aside={[left, right]}
      status={message || undefined}
    >
      <Pill label="Engine">
        <ViewButton icon="power" tone="green" pressed={engine !== 'off'} hotkey={keys.name('ignition')} onClick={ignition}
          label={engine === 'off' ? 'Start the engine' : engine === 'cranking' ? 'Cranking…' : 'Stop the engine'} />
      </Pill>
      <Pill label="Gauges" className="vb-gauges">
        <span><strong>{speed}</strong> km/h</span>
        <span><strong>{rpm}</strong> rpm</span>
        <span className="vb-gear" title="Gear">{gear}</span>
      </Pill>
    </ViewBar>
  )
}
