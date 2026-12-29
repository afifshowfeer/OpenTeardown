import { useEffect, useState } from 'react'
import { Assist, gearRatio } from '../sim/assists.ts'
import { gearName, slotName } from '../sim/driveHand.ts'
import { useDrive } from '../sim/driveStore.ts'
import { shiftHint, shiftVerdict, STOPPING } from '../sim/shiftHints.ts'
import { RPM } from '../sim/table.ts'
import { requestedGear, transmission, transText } from '../sim/transmission.ts'
import type { Truck } from '../sim/truck.ts'
import { useLive } from './useLive.ts'

/** A first hint must hold this long before it shows, ms, so a passing moment in a shift does not flash one up. */
const HINT_AFTER = 150

/** Realistic: what to do next, under the dashboard. */
export function ShiftHint() {
  const { hint } = useLive((t) => ({ hint: shiftHint(t) }), { hint: '' as string })
  const [shown, setShown] = useState('')
  useEffect(() => {
    if (!hint || hint === STOPPING) return setShown(hint)
    // One that follows another takes its place at once, so what was just done is not still asked for.
    const id = setTimeout(() => setShown(hint), shown ? 0 : HINT_AFTER)
    return () => clearTimeout(id)
  }, [hint])
  if (!shown) return null
  return <p className="tk-hint" role="status">{shown}</p>
}

const r0 = (v: number) => Math.round(v)

/** The input shaft's speed a gear needs at the truck's speed now, rpm. */
const needs = (t: Truck, gear: number) => r0(t.gearbox.output * gearRatio(gear) * RPM)

function read(t: Truck) {
  const box = t.gearbox, asked = requestedGear(t), last = t.shifts.lastGear, worst = box.mostWorn
  const near = (g: number) => (g >= 1 && g <= 18 && last > 0 ? `${gearName(g)} ${needs(t, g)}` : '–')
  return {
    ultra: t.drive.assist === Assist.ultra,
    state: transText(transmission(t)),
    asked: gearName(asked), engaged: gearName(box.gear),
    input: r0(box.input * RPM / 10) * 10, engine: r0(t.rpm / 10) * 10,
    needed: asked ? `${gearName(asked)} ${needs(t, asked)}` : `${near(last - 2)} · ${near(last + 2)}`,
    off: asked ? r0(box.input * RPM) - needs(t, asked) : 0,
    load: r0(box.torqueMain / 10) * 10,
    clutch: r0(t.clutchPedal * 100),
    wear: `${slotName(worst, 0)}: ${(100 * box.wear(worst)).toFixed(1)} %`, worn: box.wear(worst) > 0,
    last: shiftVerdict(t.shifts),
  }
}
const NONE: ReturnType<typeof read> = {
  ultra: false, state: '', asked: 'N', engaged: 'N', input: 0, engine: 0, needed: '', off: 0, load: 0, clutch: 0, wear: '', worn: false, last: '',
}

/**
 * Ultra Realistic's diagnostics, when asked for (Settings, or the key): the gear asked for and the gear in, the speed the input
 * shaft needs and the speed it has, what the teeth carry, and how the last shift was done. Figures, not advice.
 */
export default function ShiftDiagnostics({ keyName }: { keyName?: string }) {
  const on = useDrive((s) => s.diagnostics && s.assist === Assist.ultra)
  return on ? <Panel keyName={keyName} /> : null
}

function Panel({ keyName }: { keyName?: string }) {
  const r = useLive(read, NONE)
  if (!r.ultra) return null
  return (
    <section className="tk-diagnostics" aria-label="Shift diagnostics">
      <h4>Shift diagnostics {keyName && <kbd>{keyName}</kbd>}</h4>
      <dl>
        <dt>Transmission</dt><dd>{r.state}</dd>
        <dt>Asked for / in</dt><dd>{r.asked} / {r.engaged}</dd>
        <dt>Engine / input shaft</dt><dd>{r.engine} / {r.input} rpm</dd>
        <dt>Input shaft needed</dt><dd>{r.needed} rpm</dd>
        <dt>Out by</dt><dd className={Math.abs(r.off) < 40 ? 'good' : Math.abs(r.off) < 150 ? 'near' : 'far'}>{r.off > 0 ? '+' : ''}{r.off} rpm</dd>
        <dt>Torque on the teeth</dt><dd>{r.load} N·m</dd>
        <dt>Clutch pedal</dt><dd>{r.clutch} %</dd>
        {r.worn && <><dt>Most worn gear</dt><dd>{r.wear}</dd></>}
      </dl>
      {r.last && <p>{r.last}</p>}
    </section>
  )
}
