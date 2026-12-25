/**
 * Where the engine's torque goes, part by part (task 13 phase 5): the Engine and Driveline views light these parts of the model.
 * Each part has a share, −1 to 1: how much of the engine's full torque passes it, positive from the engine to the wheels, negative
 * when the wheels turn the engine (off the accelerator, or on the engine brake). A part that turns but carries nothing has 0. The
 * wheels' ends are shared out by what the solver puts into each one. No 3D code; nothing allocated in a step.
 */

import { DRIVELINE, ENGINE, GEARBOX } from '../spec.ts'
import { WHEELS } from './contracts.ts'
import { MAIN_GEARS } from './gearbox.ts'
import type { Truck } from './truck.ts'

const FULL = Math.max(...ENGINE.torqueCurve.nm)
const wheels = Array.from({ length: WHEELS }, (_, i) => `${(i >> 1) + 1}${i & 1 ? 'R' : 'L'}`)
const mains = MAIN_GEARS.slice(1).map(String)

/** The model's parts by the stretch of the path they are on. */
const STRETCHES: Record<string, string[]> = {
  engine: ['Crankshaft', 'Flywheel', 'FlywheelDisc'],
  clutch: ['ClutchPlates', 'Clutch', 'InputShaft'],
  counter: ['Countershaft', 'Countershaft_R'],
  ...Object.fromEntries(mains.map((g) => [`main${g}`, g === 'R' ? ['MainGear_R', 'ReverseIdler', 'ReverseIdler_R'] : [`MainGear_${g}`]])),
  collar34: ['CollarMain_34'], collar12: ['CollarMain_12'], collarLR: ['CollarMain_LR'],
  mainshaft: ['Mainshaft', 'CollarSplit'],
  drive: ['DriveGear'], splitter: ['SplitterGear'], aux: ['AuxCounter', 'AuxCounter_R'], reduction: ['ReductionGear'],
  output: ['CollarRange', 'OutputShaft', 'OutputFlange', 'Prop_1_Front', 'Prop_1_Rear', 'TransferInStub', 'DropGears', 'DropIdler', 'CentreDiff', 'CentreDiffCarrier',
    ...[1, 2, 3, 4, 5].map((k) => `CentrePlanet_${k}`)],
  rear: ['CentreRing', 'TransferRearStub', 'Prop_4_Front', 'Prop_4_Rear', 'InterAxle_3', 'InterAxleCase_3'],
  front: ['CentreSun', 'CollarFrontDrive', 'AcrossGear', 'AcrossIdler', 'FrontOutput', 'TransferFrontStub', 'Prop_2_Front', 'Prop_2_Rear', 'InterAxle_2', 'InterAxleCase_2'],
  axle1: ['ThroughShaft_2', 'Prop_3_Front', 'Prop_3_Rear', 'PinionGear_1', 'DiffCarrier_1', 'CrownWheel_1', 'Spider_11', 'Spider_12'],
  axle2: ['PinionGear_2', 'DiffCarrier_2', 'CrownWheel_2', 'Spider_21', 'Spider_22'],
  axle3: ['PinionGear_3', 'DiffCarrier_3', 'CrownWheel_3', 'Spider_31', 'Spider_32'],
  axle4: ['ThroughShaft_3', 'Prop_5_Front', 'Prop_5_Rear', 'PinionGear_4', 'DiffCarrier_4', 'CrownWheel_4', 'Spider_41', 'Spider_42'],
  ...Object.fromEntries(wheels.map((w) => [`wheel${w}`, [`HalfShaft_${w}`, ...(w < '3' ? [`JointFork_${w}`, `StubShaft_${w}`] : []), `HubCarrier_${w}`, `HubCarrierPlate_${w}`]])),
}
const NAMES = Object.keys(STRETCHES)

/** Every part that may be lit, with its stretch's place in `TorquePath.share`. */
export const PATH_PARTS: readonly { name: string; stretch: number }[] = NAMES.flatMap((s, k) => STRETCHES[s].map((name) => ({ name, stretch: k })))

const at = (s: string) => {
  const i = NAMES.indexOf(s)
  if (i < 0) throw new Error(s)
  return i
}
const I = {
  engine: at('engine'), clutch: at('clutch'), counter: at('counter'), main: mains.map((g) => at(`main${g}`)),
  collar: mains.map((g) => at(`collar${/[34]/.test(g) ? '34' : /[12]/.test(g) ? '12' : 'LR'}`)),
  mainshaft: at('mainshaft'), drive: at('drive'), splitter: at('splitter'), aux: at('aux'), reduction: at('reduction'), output: at('output'),
  rear: at('rear'), front: at('front'), axle: [1, 2, 3, 4].map((a) => at(`axle${a}`)), wheel: wheels.map((w) => at(`wheel${w}`)),
}

export class TorquePath {
  /** Each stretch's share, −1 to 1. */
  readonly share = new Float64Array(NAMES.length)

  of(stretch: string) { return this.share[at(stretch)] }

  update(t: Truck) {
    const s = this.share, box = t.gearbox, line = t.driveline
    s.fill(0)
    const clip = (v: number) => Math.max(-1, Math.min(1, v))
    s[I.engine] = s[I.clutch] = clip(t.clutch.torque / FULL)
    if (box.main.engaged) {
      const p = clip(box.torqueMain / FULL), g = box.main.gear - 1
      s[I.counter] = s[I.main[g]] = s[I.collar[g]] = s[I.mainshaft] = p
      // The back box: high range in low split goes straight through the drive gear; every other way round the countershafts.
      const hi = box.split.actual === 1, high = box.range.actual === 1
      if (!box.split.shifting && !box.range.shifting) {
        s[hi ? I.splitter : I.drive] = p
        if (high) s[I.drive] = p
        else s[I.reduction] = p
        if (hi || !high) s[I.aux] = p
      }
    }
    // Behind the box, as a share of what full torque would be in this gear (the lowest gear's in neutral).
    const ratio = Math.abs(box.ratio) || GEARBOX.main.L * GEARBOX.range.low
    const each = (FULL * ratio * DRIVELINE.transferRatio * DRIVELINE.crownTeeth[0] * DRIVELINE.hubReduction) / DRIVELINE.crownTeeth[1]
    let front = 0, rear = 0
    for (let i = 0; i < WHEELS; i++) {
      const w = line.wheelTorque(i) / each
      if (i < 4) front += w
      else rear += w
      // A wheel's eighth is lit as brightly as the whole at the engine, one with twice that no brighter.
      s[I.wheel[i]] = clip(w * 6)
    }
    s[I.output] = clip(line.propTorque(0) / (FULL * ratio))
    s[I.front] = clip(front * 2)
    s[I.rear] = clip(rear * 2)
    for (let a = 0; a < 4; a++) s[I.axle[a]] = clip((line.wheelTorque(2 * a) + line.wheelTorque(2 * a + 1)) * 4 / each)
  }
}
