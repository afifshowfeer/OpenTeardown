/**
 * Phase 2's bench scenarios: one shift of each kind recorded closely (the shafts' speeds), the clumsy driver's grind, and
 * the good driver's run through all 18 gears and back.
 */

import { MASS } from '../../src/spec.ts'
import { Driver, type Move, type ShiftLog } from './drivers.ts'
import { Geartrain } from './lib/geartrain.ts'
import { Recorder } from './lib/record.ts'

export interface ShiftRun {
  rec: Recorder
  log: ShiftLog
}

/** Runs `lead` (to set up), then `shift`, recording every 2 ms; returns the recording cut to the shift with a margin. */
function record(gear: number, kmh: number, lead: (d: Driver) => Move, shift: (d: Driver) => Move, margin = 0.4): ShiftRun {
  const rig = new Geartrain({ mass: MASS.total })
  rig.start(gear, kmh)
  const d = new Driver(rig, 0.002)
  d.run(lead(d), 60)
  const from = d.log.length
  d.run(shift(d), 20)
  const log = d.log[from]
  d.run(d.wait(margin), 2)
  const t0 = log.start - margin
  const cut = new Recorder([...d.rec.columns])
  const t = d.rec.column('t')
  for (let r = 0; r < t.length; r++) {
    if (t[r] < t0) continue
    cut.push(...d.rec.data.map((c, i) => (i === 0 ? c[r] - log.start : c[r])))
  }
  return { rec: cut, log }
}

export const shifts = {
  /** 8 → 9 (3 low hi → 4 low lo) at 1,600 rpm, double clutched. */
  upshift: () => record(8, 14, (d) => d.accelerate(1, 1600, 20), (d) => d.doubleClutch(9)),
  /** 9 → 8 at 1,050 rpm, double clutched with a blip. */
  downshift: () => record(9, 22, (d) => d.slow(6000, 1050, 20), (d) => d.doubleClutch(8, {}, 0)),
  /** 12 → 13 (1 high hi → 2 high lo), float: no clutch. */
  float: () => record(12, 28, (d) => d.accelerate(1, 1600, 20), (d) => d.float(13)),
  /** 10 → 11 (4 low hi → 1 high lo): the range changes as the lever crosses neutral. */
  range: () => record(10, 22, (d) => d.accelerate(1, 1600, 20), (d) => d.doubleClutch(11)),
  /** 13 → 14, a split: button, lift, back on. */
  split: () => record(13, 35, (d) => d.accelerate(1, 1600, 20), (d) => d.split(14)),
  /** The clumsy driver: 15 → 14 with the clutch held down and no blip: it grinds until the knocks match the speeds. */
  grind: () => record(15, 52, (d) => d.slow(6000, 1100, 20), (d) => d.doubleClutch(14, { noBlip: true }, 0)),
}

/** The good driver from a standstill through 1 to 18 and back to 1. */
export function allGears() {
  const rig = new Geartrain({ mass: MASS.total })
  rig.start(0)
  const d = new Driver(rig, 0.02)
  d.run(d.allGears(), 400)
  return d
}
