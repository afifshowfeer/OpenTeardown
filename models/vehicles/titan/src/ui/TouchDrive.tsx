import { useRef, useState } from 'react'
import { currentDriver, useDrive } from '../sim/driveStore.ts'
import { Assist } from '../sim/assists.ts'
import HGate, { PlusMinus, RangeSplit } from './HGate.tsx'
import Switches from './Switches.tsx'

/**
 * The truck on a touch screen (TRUCK.md phase 9 step 2): two thumbs, as the car's touch layout. The left thumb steers
 * (slide along the bar; let go and the wheel comes back), with the clutch above it at Real (slide it down to press). The
 * right thumb has the accelerator and the brake (higher on the pedal is harder) and the H gate, with the Range and Split
 * buttons beside it; + and − too at Helped and Automatic. The locks and switches are behind one button.
 */
export default function TouchDrive() {
  const assist = useDrive((s) => s.assist)
  const [switches, setSwitches] = useState(false)
  return (
    <div className="tk-touch">
      <div className="tk-left">
        {assist === Assist.real && <TouchClutch />}
        <div className="tk-steerbox">
          <button className="tk-switch-button" aria-expanded={switches} onClick={() => setSwitches((s) => !s)}>Switches</button>
          <SteerBar />
        </div>
      </div>
      <div className="tk-right">
        <div className="tk-gatebox">
          <PlusMinus />
          <RangeSplit />
          <HGate size="large" />
        </div>
        <div className="tk-feet">
          <TouchPedal which="brake" label="Brake" />
          <TouchPedal which="throttle" label="Accelerator" />
        </div>
      </div>
      {switches && <Switches onClose={() => setSwitches(false)} />}
    </div>
  )
}

/** Steering, clutch and pedals alone (the mouse's dock). */
export function TouchParts() {
  return (
    <>
      <TouchClutch />
      <SteerBar />
      <TouchPedal which="brake" label="Brake" />
      <TouchPedal which="throttle" label="Accelerator" />
    </>
  )
}

/** The steering: the thumb's place along the bar is the wheel's (the middle straight); let go, it comes back. */
function SteerBar() {
  const bar = useRef<HTMLDivElement>(null)
  const dot = useRef<HTMLSpanElement>(null)
  const set = (e: React.PointerEvent) => {
    const box = bar.current!.getBoundingClientRect()
    const x = Math.max(-1, Math.min(1, ((e.clientX - box.left) / box.width - 0.5) * 2.2))
    currentDriver().touch.steer = -x
    if (dot.current) dot.current.style.left = `${50 + x * 45}%`
  }
  const end = () => {
    currentDriver().touch.steer = null
    if (dot.current) dot.current.style.left = '50%'
  }
  return (
    <div ref={bar} className="tk-steer" role="slider" aria-label="Steering: slide left or right" aria-valuemin={-1} aria-valuemax={1} aria-valuenow={0}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e) }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e)}
      onPointerUp={end} onPointerCancel={end}>
      <span className="tk-steer-left">◀</span><span ref={dot} className="tk-steer-dot" /><span className="tk-steer-right">▶</span>
    </div>
  )
}

/** A pedal under a thumb: pressed while touched, harder towards its top. */
function TouchPedal({ which, label }: { which: 'throttle' | 'brake'; label: string }) {
  const pad = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLSpanElement>(null)
  const set = (e: React.PointerEvent) => {
    const box = pad.current!.getBoundingClientRect()
    const v = Math.max(0.15, Math.min(1, 1.1 - (e.clientY - box.top) / box.height))
    currentDriver().touch[which] = v
    if (fill.current) fill.current.style.height = `${v * 100}%`
  }
  const end = () => {
    currentDriver().touch[which] = 0
    if (fill.current) fill.current.style.height = '0%'
  }
  return (
    <div ref={pad} className={`tk-pedal ${which}`} role="slider" aria-label={`${label}: touch, higher is harder`}
      aria-valuemin={0} aria-valuemax={1} aria-valuenow={0}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e) }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e)}
      onPointerUp={end} onPointerCancel={end}>
      <span ref={fill} className="tk-pedal-fill" /><b>{label}</b>
    </div>
  )
}

/** The clutch at Real: slide down to press it; it stays where it is left, and comes up as the thumb slides back. */
function TouchClutch() {
  const track = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLSpanElement>(null)
  const set = (e: React.PointerEvent) => {
    const box = track.current!.getBoundingClientRect()
    // The top and bottom tenth are fully up and fully down, so a thumb near an end is at it.
    const v = Math.max(0, Math.min(1, ((e.clientY - box.top) / box.height - 0.1) / 0.8))
    currentDriver().touch.clutch = v
    if (fill.current) fill.current.style.height = `${v * 100}%`
  }
  return (
    <div ref={track} className="tk-clutch" role="slider" aria-label="Clutch: slide down to press" aria-valuemin={0} aria-valuemax={1} aria-valuenow={0}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); set(e) }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && set(e)}
      onDoubleClick={() => { currentDriver().touch.clutch = 0; if (fill.current) fill.current.style.height = '0%' }}>
      <span ref={fill} className="tk-clutch-fill" /><b>Clutch</b>
    </div>
  )
}
