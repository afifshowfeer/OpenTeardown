import { useEffect, useRef } from 'react'
import { currentDriver, currentTruck, useDrive } from '../sim/driveStore.ts'
import { Assist } from '../sim/assists.ts'
import { gearName, slotName, type Driver } from '../sim/driveHand.ts'
import { gearNumber, MAIN_L, MAIN_R } from '../sim/gearbox.ts'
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

/** The gate's words: what it is, the gear that is in, and how it is worked. */
const gateWords = (auto: boolean, gear: string) =>
  auto ? `Selector, in ${gear}. Drag the knob to D, N, R or L` : `Gear lever, in ${gear}. Drag the knob into a slot`

/**
 * The gear lever's gate on the screen (TRUCK.md phase 9 step 2): six slots in an H, R and L on the left, 1 and 2 in the
 * middle, 3 and 4 on the right, which read 5 to 8 as soon as the range switch is up (TRUCK_REVAMP.md 4.3). The thumb (or the
 * mouse) drags the knob: the hand pulls the lever where it is put and shifter.ts moves it as far as the gate and the collars
 * let it, so the knob drawn is the lever itself; on it, the gear that is in. The range switch and splitter button are beside
 * the gate (`RangeSplit`). At Automatic the gate is the selector: D forward, R reverse, L low held, N the middle. A screen reader
 * gets its name with the gear in it, not a slider to set: + and − and the drive's keys change gear.
 */
export default function HGate({ size = 'normal', source }: { size?: 'normal' | 'large'; source?: LeverSource }) {
  const { assist, src } = useSource(source)
  const gate = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const auto = assist === Assist.automatic
  // A touch that starts on the range switch or the splitter button is a press of it unless it moves a few pixels, when it
  // becomes a drag of the lever (the thumb finds the knob and its switches in one place, as the hand does).

  // The knob follows the lever, and the numbers the range switch, every frame.
  useEffect(() => {
    let raf = 0, shown = ''
    const numbers = [...gate.current!.querySelectorAll<SVGTextElement>('[data-main]')]
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const t = src.current.truck()
      const k = knob.current
      if (!t || !k) return
      const x = auto ? t.controls.leverX : t.shifter.x
      const y = auto ? t.controls.leverY : t.shifter.y
      k.style.left = `${50 + x * 36}%`
      k.style.top = `${50 - y * 36}%`
      const box = t.gearbox
      const gear = gearName(gearNumber(box.main.engaged ? box.main.gear : 0, box.range.actual, box.split.actual))
      if (shown !== gear) {
        shown = gear
        k.textContent = gear
        gate.current!.setAttribute('aria-label', gateWords(auto, gear))
      }
      const range = src.current.driver()?.sw.range ?? 0
      for (const n of numbers) {
        const name = slotName(Number(n.dataset.main), range)
        if (n.textContent !== name) n.textContent = name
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

  // Each label, its place, and (for the numbers that follow the range switch) its main collar gear.
  const labels: [string, number, number, number?][] = auto
    ? [['R', -1, 1], ['L', -1, -1], ['D', 0, 1], ['N', 0, 0], ['D', 1, 1]]
    : [['R', -1, 1, MAIN_R], ['L', -1, -1, MAIN_L], ['1', 0, 1, 2], ['2', 0, -1, 3], ['3', 1, 1, 4], ['4', 1, -1, 5]]

  return (
    <div
      ref={gate}
      className={`tk-gate ${size}${auto ? ' auto' : ''}`}
      role="group"
      aria-label={gateWords(auto, 'N')}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const p = at(e)
        src.current.driver()?.drag(p.x, p.y, true)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const p = at(e)
        src.current.driver()?.drag(p.x, p.y, true)
      }}
      onPointerUp={(e) => {
        const p = at(e)
        // Let go in a slot: the detent holds it; at Automatic the selector stays where it was put.
        src.current.driver()?.drag(auto ? Math.round(p.x) : p.x, auto ? Math.round(p.y) : p.y, false)
      }}
      onPointerCancel={() => src.current.driver()?.drag(0, 0, false)}
    >
      <svg viewBox="0 0 100 100" aria-hidden>
        <path d="M 14 14 V 86 M 50 14 V 86 M 86 14 V 86 M 14 50 H 86" className="tk-gate-slots" />
        {labels.map(([l, x, y, main], i) => (
          <text key={i} x={50 + x * 35 + (x < 0 ? -9 : 10)} y={50 - y * 36 + (y > 0 ? 6 : y < 0 ? 4 : -5)} data-main={main}
            className="tk-gate-label" textAnchor="middle">{l}</text>
        ))}
      </svg>
      <div ref={knob} className="tk-knob">N</div>
    </div>
  )
}

/**
 * The lever's range switch and splitter button, big enough for a thumb, beside the gate (TRUCK_REVAMP.md 4.3): each lit on
 * the side it is set to, and pulsing while the gearbox has yet to follow (the range waits for neutral, the split for the
 * accelerator to ease or the clutch to dip). Not at Automatic, which works them itself.
 */
export function RangeSplit({ source, rangeKey, splitKey }: { source?: LeverSource; rangeKey?: string; splitKey?: string }) {
  const { assist, src } = useSource(source)
  const range = useRef<HTMLButtonElement>(null)
  const split = useRef<HTMLButtonElement>(null)
  const shown = assist !== Assist.automatic
  useEffect(() => {
    if (!shown) return
    let raf = 0
    const show = (b: HTMLButtonElement | null, want: number, box: { actual: number; shifting: boolean }) => {
      if (!b) return
      b.dataset.side = want ? 'high' : 'low'
      b.setAttribute('aria-pressed', String(want === 1))
      b.classList.toggle('waiting', want !== box.actual || box.shifting)
    }
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const t = src.current.truck(), d = src.current.driver()
      if (!t || !d) return
      show(range.current, d.sw.range, t.gearbox.range)
      show(split.current, d.sw.split, t.gearbox.split)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [shown, src])
  if (!shown) return null
  // Pressed as the thumb lands: a second finger on a phone gets no click. A key on the button still clicks (detail 0).
  const button = (ref: React.RefObject<HTMLButtonElement | null>, name: string, title: string, sides: [string, string], key: string | undefined, press: () => void) => (
    <button ref={ref} className="tk-rs" aria-label={title} title={key ? `${title} (${key})` : title}
      onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); press() } }}
      onClick={(e) => { if (e.detail === 0) press() }}>
      <span className="tk-rs-name">{name}{key && <kbd>{key}</kbd>}</span>
      <span className="tk-rs-sides"><i>{sides[0]}</i><i>{sides[1]}</i></span>
    </button>
  )
  return (
    <div className="tk-rangesplit" role="group" aria-label="Range and split">
      {button(range, 'Range', 'Range switch: LOW (L, 1 to 4) or HIGH (5 to 8); it goes over as the lever passes neutral', ['LOW', 'HIGH'], rangeKey, () => src.current.driver()?.toggleRange(src.current.truck()))}
      {button(split, 'Split', 'Splitter button: L or H, the low or high half of each gear; it goes over as the accelerator lifts', ['L', 'H'], splitKey, () => src.current.driver()?.toggleSplit())}
    </div>
  )
}

/** + and − beside the gate: at Helped the next of the 18 gears, at Realistic the lever's next slot (the clutch down), at Automatic one up or down. */
export function PlusMinus({ source }: { source?: LeverSource } = {}) {
  const { assist, src } = useSource(source)
  if (assist === Assist.ultra) return null
  const shift = (dir: 1 | -1) => {
    const t = src.current.truck()
    if (t) src.current.driver()?.shift(dir, t)
  }
  // Pressed as the thumb lands, as Range and Split; a key on the button clicks (detail 0).
  const button = (dir: 1 | -1, name: string, sign: string) => (
    <button aria-label={name} onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); shift(dir) } }} onClick={(e) => { if (e.detail === 0) shift(dir) }}>{sign}</button>
  )
  return <div className="tk-plusminus" role="group" aria-label="Gear up or down">{button(1, 'Gear up', '+')}{button(-1, 'Gear down', '−')}</div>
}
