/**
 * What to do next with the gearbox, in a few words, at Realistic (Ultra Realistic gives none: ui/ShiftDiagnostics.tsx shows figures
 * when asked). Worked out afresh from the truck each time, about ten times a second; it changes nothing.
 */

import { AXLE_RATIO, DRIVELINE, GEARBOX, TYRE } from '../spec.ts'
import { Assist, rpmAt, splitTooFast } from './assists.ts'
import { gearName } from './driveHand.ts'
import { gearNumber, SPLIT_RATIO } from './gearbox.ts'
import { selection } from './shifter.ts'
import { Technique, TECHNIQUE_NAMES, type ShiftJudge } from './transmission.ts'
import { RPM } from './table.ts'
import type { Truck } from './truck.ts'

/** Shift up over `up` rpm (early, as the revs climb fast in the low gears) if the next whole gear lands at `land` or more (else a split); down under `down` pulling, or `low`. *Provisional.* */
export const HINT_RPM = { up: 1550, land: 1050, down: 1000, low: 800, most: 1900, stop: 950 }

/** Said at once: there is no time to lose before a stall. */
export const STOPPING = 'Clutch down before you stop'

/** The last shift in a line, for the diagnostics: from and to, how, how well, how long. '' before the first. */
export function shiftVerdict(j: ShiftJudge): string {
  if (j.count === 0) return ''
  const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)
  const parts = [`${gearName(j.from)} → ${gearName(j.to)}`, TECHNIQUE_NAMES[j.technique] + (j.blipped && j.technique !== Technique.standstill ? ' with a blip' : '')]
  if (j.refusals) parts.push(`missed ${times(j.refusals)}`)
  if (j.knocks) parts.push(`ground ${times(j.knocks)}`)
  if (j.technique === Technique.split) parts.push(j.early ? 'accelerator back too early' : 'clean')
  else if (!j.refusals && !j.knocks) parts.push(`clean, ${Math.round(j.error)} rpm apart`)
  parts.push(`${j.time.toFixed(1)} s`)
  return parts.join(' · ')
}

/** The fastest LOW range goes in at with the splitter so, km/h (spec GEARBOX.rangeLowMax). */
export function lowRangeKmh(split: number) {
  const output = GEARBOX.rangeLowMax / RPM / GEARBOX.range.low / SPLIT_RATIO[split]
  return (output / AXLE_RATIO / DRIVELINE.transferRatio) * TYRE.rollingRadius * 3.6
}

/** The hint now, or '' for none. `split`: the splitter button as the driver has it (the assist may hold it back). */
export function shiftHint(t: Truck, split: number = t.controls.split): string {
  const box = t.gearbox, c = t.drive, H = HINT_RPM
  if (c.assist !== Assist.real || !t.engine.running || c.parkBrake > 0) return ''
  const v = t.speed, rpm = t.rpm
  if (box.neutral) {
    if (c.range === 0 && box.rangeTooFast) return `Too fast for LOW range: select HIGH range, or slow to ${Math.floor(lowRangeKmh(box.split.actual))} km/h`
    if (t.shifter.heading !== 0 || v < -0.5) return ''
    if (v < 0.5) return c.range ? 'Select LOW range to pull away' : 'Clutch down, lever to L or 1, clutch up'
    // The lowest whole gear that does not race the engine at this speed.
    let g = 1
    while (g < 17 && rpmAt(g + c.split, v) > 1500) g += 2
    const s = selection(g)
    if (g > 2 && s.range !== c.range) return `Select ${s.range ? 'HIGH' : 'LOW'} range, then ${gearName(g + c.split)}`
    return `Clutch down, then ${gearName(g + c.split)}`
  }
  if (!box.main.engaged || box.split.shifting) return ''
  if (split === 0 && splitTooFast(t)) return 'Too fast to split down: slow down, or put the splitter back to H'
  if (split !== box.split.actual) return c.throttle > 0.02 ? 'Release throttle to split gear' : 'Touch the accelerator and release it to split gear'
  const g = box.gear
  if (g <= 0 || c.clutch > 0.5) return ''
  if (c.brake > 0.05 && v < 4 && rpm < H.stop) return STOPPING
  const s = selection(g)
  // By the road speed as well: a slipping clutch lets the engine race.
  if (Math.min(rpm, rpmAt(g, v)) > H.up && c.brake < 0.05 && g < 18) {
    if (s.main === 5 && s.range === 0) {
      const to = gearName(gearNumber(2, 1, c.split))
      return c.range ? `Shift up to ${to}` : `Select HIGH range${c.split ? ' and splitter L' : ''}, then shift up to 5L`
    }
    if (c.range !== s.range) return 'Put the range switch back to LOW'
    if (g + 2 <= 18 && rpmAt(g + 2, v) >= H.land) return `Shift up to ${gearName(g + 2)}`
    return s.split ? `Set the splitter to L, then shift up to ${gearName(g + 1)}` : 'Set the splitter to H and release throttle to split up'
  }
  if (v > 1 && g > 1 && (rpm < H.low || (rpm < H.down && c.throttle > 0.2))) {
    if (s.main === 2 && s.range === 1) {
      return c.range ? 'Select LOW range, then shift down to 4' : `Shift down to ${gearName(gearNumber(5, 0, c.split))}`
    }
    if (c.range !== s.range) return 'Put the range switch back to HIGH'
    if (g > 2 && rpmAt(g - 2, v) <= H.most) return `Shift down to ${gearName(g - 2)}`
    return s.split ? 'Set the splitter to L and release throttle to split down' : `Set the splitter to H, then shift down to ${gearName(g - 1)}`
  }
  return ''
}
