import { useEffect, useRef } from 'react'
import { currentDriver, currentTruck, useDrive } from '../sim/driveStore.ts'
import { Assist } from '../sim/assists.ts'
import type { Driver } from '../sim/driveHand.ts'
import type { Truck } from '../sim/truck.ts'

/** Whose lever the gate works: the test drive's by default; a working view's bench (TRUCK.md phase 11) when given. */
export interface LeverSource {
  truck: () => Truck | null
  driver: () => Driver | null
  assist: number
}

const DRIVE_SOURCE = { truck: currentTruck, driver: currentDriver }

/** The source's truck and driver, read fresh each time (the bench's are made when its view opens). */
function useSource(source?: LeverSource) {
  const driveAssist = useDrive((s) => s.assist)
  const ref = useRef<{ truck: () => Truck | null; driver: () => Driver | null }>(DRIVE_SOURCE)
  ref.current = source ?? DRIVE_SOURCE
  return { assist: source ? source.assist : driveAssist, src: ref }
}

/**
 * The gear lever's gate on the screen (TRUCK.md phase 9 step 2): six slots in an H, R and L on the left, 1/5 and 2/6 in
 * the middle, 3/7 and 4/8 on the right. The thumb (or the mouse) drags the knob: the hand pulls the lever where it is put
 * and shifter.ts moves it as far as the gate and the collars let it, so the knob drawn is the lever itself. On the knob,
 * the range switch (a slide, low and high) and the splitter button (lo and hi), as on the real lever. At Automatic the
 * gate is the selector: D forward, R reverse, L low held, N the middle.
 */
export default function HGate({ size = 'normal', source }: { size?: 'normal' | 'large'; source?: LeverSource }) {
  const { assist, src } = useSource(source)
  const gate = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const rangeBtn = useRef<HTMLButtonElement>(null)
  const splitBtn = useRef<HTMLButtonElement>(null)
  const auto = assist === Assist.automatic
  // A touch that starts on the range switch or the splitter button is a press of it unless it moves a few pixels, when it
  // becomes a drag of the lever (the thumb finds the knob and its switches in one place, as the hand does).
  const press = useRef({ onButton: false, x: 0, y: 0, dragging: false })

  // The knob follows the lever (and the switch and button their positions) every frame.
  useEffect(() => {
    let raf = 0
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const t = src.current.truck()
      const k = knob.current
      if (!t || !k) return
      const x = auto ? t.controls.leverX : t.shifter.x
      const y = auto ? t.controls.leverY : t.shifter.y
      k.style.left = `${50 + x * 36}%`
      k.style.top = `${50 - y * 36}%`
      const d = src.current.driver()?.sw
      if (!d) return
      if (rangeBtn.current) {
        rangeBtn.current.textContent = d.range ? 'HI' : 'LO'
        rangeBtn.current.setAttribute('aria-pressed', String(d.range === 1))
      }
      if (splitBtn.current) {
        splitBtn.current.textContent = d.split ? 'hi' : 'lo'
        splitBtn.current.setAttribute('aria-pressed', String(d.split === 1))
      }
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [auto])

  const at = (e: React.PointerEvent) => {
    const box = gate.current!.getBoundingClientRect()
    const x = ((e.clientX - box.left) / box.width - 0.5) / 0.36
    const y = -((e.clientY - box.top) / box.height - 0.5) / 0.36
    return { x, y }
  }

  const labels = auto
    ? [['R', -1, 1], ['L', -1, -1], ['D', 0, 1], ['N', 0, 0], ['D', 1, 1]]
    : [['R', -1, 1], ['L', -1, -1], ['1/5', 0, 1], ['2/6', 0, -1], ['3/7', 1, 1], ['4/8', 1, -1]]

  return (
    <div
      ref={gate}
      className={`tk-gate ${size}${auto ? ' auto' : ''}`}
      role="slider"
      aria-label={auto ? 'Selector: drag the knob to D, N, R or L' : 'Gear lever: drag the knob into a slot'}
      aria-valuetext="lever"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        const onButton = !!(e.target as HTMLElement).closest('button')
        press.current = { onButton, x: e.clientX, y: e.clientY, dragging: !onButton }
        if (onButton) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const p = at(e)
        src.current.driver()?.drag(p.x, p.y, true)
      }}
      onPointerMove={(e) => {
        const pr = press.current
        if (pr.onButton && !pr.dragging && (e.buttons & 1) && Math.hypot(e.clientX - pr.x, e.clientY - pr.y) > 8) {
          pr.dragging = true
          e.currentTarget.setPointerCapture(e.pointerId)
        }
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const p = at(e)
        src.current.driver()?.drag(p.x, p.y, true)
      }}
      onPointerUp={(e) => {
        const pr = press.current
        setTimeout(() => { press.current = { onButton: false, x: 0, y: 0, dragging: false } }, 0)
        if (!pr.dragging) return
        const p = at(e)
        // Let go in a slot: the detent holds it; at Automatic the selector stays where it was put.
        src.current.driver()?.drag(auto ? Math.round(p.x) : p.x, auto ? Math.round(p.y) : p.y, false)
      }}
      onPointerCancel={() => src.current.driver()?.drag(0, 0, false)}
    >
      <svg viewBox="0 0 100 100" aria-hidden>
        <path d="M 14 14 V 86 M 50 14 V 86 M 86 14 V 86 M 14 50 H 86" className="tk-gate-slots" />
        {labels.map(([l, x, y], i) => (
          <text key={i} x={50 + (x as number) * 36 + ((x as number) < 0 ? -9 : 9)} y={50 - (y as number) * 36 + ((y as number) > 0 ? -2 : (y as number) < 0 ? 9 : 4)}
            className="tk-gate-label" textAnchor="middle">{l}</text>
        ))}
      </svg>
      <div ref={knob} className="tk-knob">
        {!auto && (
          <>
            <button ref={rangeBtn} className="tk-knob-range" aria-label="Range switch (low, high)" title="Range switch"
              onClick={() => { if (!press.current.dragging || !press.current.onButton) src.current.driver()?.toggleRange() }}>LO</button>
            <button ref={splitBtn} className="tk-knob-split" aria-label="Splitter button (lo, hi)" title="Splitter button"
              onClick={() => { if (!press.current.dragging || !press.current.onButton) src.current.driver()?.toggleSplit() }}>lo</button>
          </>
        )}
      </div>
    </div>
  )
}

/** + and − beside the gate: at Helped the next of the 18 gears, at Automatic one up or down. */
export function PlusMinus({ source }: { source?: LeverSource } = {}) {
  const { assist, src } = useSource(source)
  if (assist === Assist.real) return null
  const shift = (dir: 1 | -1) => {
    const t = src.current.truck()
    if (t) src.current.driver()?.shift(dir, t)
  }
  return (
    <div className="tk-plusminus" role="group" aria-label="Gear up or down">
      <button aria-label="Gear up" onPointerDown={(e) => { e.preventDefault(); shift(1) }}>+</button>
      <button aria-label="Gear down" onPointerDown={(e) => { e.preventDefault(); shift(-1) }}>−</button>
    </div>
  )
}
