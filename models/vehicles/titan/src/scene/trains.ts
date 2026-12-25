import { DRIVELINE, DRIVE_TEETH, GEAR_TEETH } from '../spec.ts'
import { AXLES, WHEELS } from '../sim/contracts.ts'
import type { Truck } from '../sim/truck.ts'

/**
 * The angle of every shaft in the drive, for drawing (task 13 phases 3 and 4). Each turning part of the model names the shafts it
 * follows and how many turns it makes for one of theirs (glTF extras `by` and `turns`, from the tooth counts in spec.ts), so two
 * gears that mesh in the model mesh at every angle: their shafts' angles are never wrapped or eased, only added up.
 *
 * - **Behind the gearbox everything comes from the wheels' own angles** (`chassis.spin`), back through the hub reductions, axle
 *   differentials, crown wheels and inter-axle differentials: exact, with nothing to drift.
 * - **The gearbox** runs from the clutch disc by tooth counts while a gear is in, and from its output flange in neutral. Its teeth
 *   give ratios up to 1.5 % off the simulation's (whole teeth: tests/insides.test.ts), which shows nowhere: the output shaft turns
 *   that much faster or slower than its flange outside.
 * - **The transfer case's front side** turns with the front output in 8x8, with the carrier in 8x4, between the two while its
 *   collar moves.
 *
 * Angles are positive driving forward, rad. No 3D code; nothing allocated in a step.
 */

const crownRatio = DRIVELINE.crownTeeth[0] / DRIVELINE.crownTeeth[1]
const front = DRIVELINE.centreFront
/** The gears of shifter.ts's order as GEAR_TEETH names them: neutral first. */
const GEARS = ['N', 'L', '1', '2', '3', '4', 'R'] as const

/** Turns of the mainshaft for one of the input shaft by tooth counts, in the main box's gear `g` (1 L to 6 R; reverse below 0). */
export function mainTurns(g: number) {
  const [main, counter] = GEAR_TEETH.main[GEARS[g] as keyof typeof GEAR_TEETH.main]
  return ((g === 6 ? -1 : 1) * GEAR_TEETH.input[0] * counter) / (GEAR_TEETH.input[1] * main)
}
/** Turns of the back box's countershafts for one of the mainshaft, by the splitter: lo through the drive gear, hi the splitter's. */
export const auxTurns = (split: number) => (split ? GEAR_TEETH.splitter[0] / GEAR_TEETH.splitter[1] : GEAR_TEETH.drive[0] / GEAR_TEETH.drive[1])
/** Turns of the output shaft for one of the back box's countershafts, by the range: high the drive gear, low the reduction gear. */
export const outTurns = (range: number) => (range ? GEAR_TEETH.drive[1] / GEAR_TEETH.drive[0] : GEAR_TEETH.reduction[1] / GEAR_TEETH.reduction[0])

/** Every shaft a part of the model may follow. */
export const SHAFTS = [
  'crank', 'turbo', 'fan', 'wheel', 'input', 'main', 'aux', 'out', 'prop1', 'transfer', 'front', 'rear', 'frontOut',
  'inter2', 'through2', 'inter3', 'through3',
  ...Array.from({ length: AXLES }, (_, a) => [`pinion${a + 1}`, `crown${a + 1}`]).flat(),
  ...Array.from({ length: WHEELS }, (_, i) => [`half${wheelTag(i)}`, `wheel${wheelTag(i)}`]).flat(),
] as const satisfies readonly string[]

export function wheelTag(i: number) {
  return `${(i >> 1) + 1}${i & 1 ? 'R' : 'L'}`
}

const at = (name: string) => SHAFTS.indexOf(name)
const S = {
  crank: at('crank'), turbo: at('turbo'), fan: at('fan'), wheel: at('wheel'), input: at('input'), main: at('main'), aux: at('aux'),
  out: at('out'), prop1: at('prop1'), transfer: at('transfer'), front: at('front'), rear: at('rear'), frontOut: at('frontOut'),
  inter2: at('inter2'), through2: at('through2'), inter3: at('inter3'), through3: at('through3'),
  pinion1: at('pinion1'), crown1: at('crown1'), half1L: at('half1L'), wheel1L: at('wheel1L'),
}

/** Which shaft each of the five propshafts (Prop_1 to Prop_5) turns with. */
export const PROP_SHAFT = ['prop1', 'inter2', 'through2', 'inter3', 'through3'].map(at)

export class Trains {
  /** Each shaft's angle, rad, by its place in SHAFTS. */
  readonly angle = new Float64Array(SHAFTS.length)
  private fresh = true

  shaft(name: string) {
    const i = at(name)
    if (i < 0) throw new Error(`no shaft "${name}"`)
    return i
  }

  /** Brings every shaft to the truck's state now, `dt` s of its time after the last call (0 while paused). */
  update(t: Truck, dt: number) {
    const a = this.angle, spin = t.chassis.spin
    const prop0 = a[S.prop1], rear0 = a[S.rear], frontOut0 = a[S.frontOut]
    for (let i = 0; i < WHEELS; i++) {
      a[S.wheel1L + 2 * i] = spin[i]
      a[S.half1L + 2 * i] = DRIVELINE.hubReduction * spin[i]
    }
    for (let x = 0; x < AXLES; x++) {
      a[S.crown1 + 2 * x] = (a[S.half1L + 4 * x] + a[S.half1L + 4 * x + 2]) / 2
      a[S.pinion1 + 2 * x] = crownRatio * a[S.crown1 + 2 * x]
    }
    // Each through-drive: the carrier at the mean of its own axle's pinion and the shaft on to the next axle.
    a[S.through2] = a[S.pinion1]
    a[S.inter2] = (a[S.pinion1 + 2] + a[S.through2]) / 2
    a[S.through3] = a[S.pinion1 + 6]
    a[S.inter3] = (a[S.pinion1 + 4] + a[S.through3]) / 2
    a[S.rear] = a[S.inter3]
    a[S.frontOut] = a[S.inter2]
    const line = t.driveline
    if (this.fresh) a[S.front] = a[S.frontOut]
    else {
      const w = line.sys.omega
      if (line.frontIn) a[S.front] += a[S.frontOut] - frontOut0
      else if (line.frontOut) a[S.front] += a[S.rear] - rear0 // locked to the carrier, so the three turn as one
      else a[S.front] += w[line.body.transferFront] * dt
    }
    a[S.transfer] = front * a[S.front] + (1 - front) * a[S.rear]
    a[S.prop1] = DRIVELINE.transferRatio * a[S.transfer]

    const box = t.gearbox
    const split = box.split.actual, range = box.range.actual
    a[S.input] += box.input * dt
    if (box.main.engaged) {
      const main = box.input * dt * mainTurns(box.main.gear)
      a[S.main] += main
      a[S.aux] += main * auxTurns(split)
      a[S.out] += main * auxTurns(split) * outTurns(range)
    } else {
      const out = this.fresh ? 0 : a[S.prop1] - prop0
      a[S.out] += out
      a[S.aux] += out / outTurns(range)
      a[S.main] += out / (outTurns(range) * auxTurns(split))
    }

    a[S.crank] = t.engine.crank
    a[S.fan] += t.engine.omega * 1.25 * dt
    a[S.turbo] += (400 + t.engine.turbo.boost * 2500) * dt
    a[S.wheel] = t.chassis.handwheel * 2 * Math.PI
    this.fresh = false
  }
}

/** The transfer case's planetary by its teeth: the share of the carrier's speed the front's sun gives (spec centreFront). */
export const centreShare = () => DRIVE_TEETH.centre.sun / (DRIVE_TEETH.centre.sun + DRIVE_TEETH.centre.ring)
