/**
 * The Real driver's hands and left foot on the island (phase 12): the pilot (pilot.ts) steers, brakes and works the
 * accelerator; this works the clutch, the lever, the range switch and the splitter button with the gearbox bench's good
 * driver (drivers.ts): a pull-away with the clutch brake, a double clutch for every main box shift, a split by lifting off.
 * No assist: at Real the truck does only what the controls say, so a shift timed wrong grinds or is refused, and a stop in
 * gear stalls. Bench only; no 3D code.
 */

import { GearEvent } from '../../../src/sim/gearbox.ts'
import { rpmAt } from '../../../src/sim/assists.ts'
import { selection } from '../../../src/sim/shifter.ts'
import { G } from '../../../src/spec.ts'
import { RPM } from '../../../src/sim/table.ts'
import type { Truck } from '../../../src/sim/truck.ts'
import { Driver, type Move, type ShiftRig } from '../drivers.ts'
import type { Pilot } from './pilot.ts'

export class RealHand {
  readonly truck: Truck
  readonly pilot: Pilot
  readonly driver: Driver
  private move: Move | null = null
  /** The move is a pull-away (the foot comes off the brake as the clutch starts to bite). */
  private pulling = false
  /** The accelerator as the move left it (the pilot's foot is set aside while a shift runs). */
  private foot = 0
  private readonly topGear: number
  private readonly startGear: number
  /** Counts over the drive: shifts begun, knocks (grinds), refusals, stuck pulls. */
  shifts = 0
  knocks = 0
  refusals = 0
  stuck = 0

  constructor(truck: Truck, pilot: Pilot, o: { topGear?: number, startGear?: number } = {}) {
    this.truck = truck
    this.pilot = pilot
    this.topGear = o.topGear ?? 18
    this.startGear = o.startGear ?? 0
    const t = truck
    const rig: ShiftRig = {
      controls: t.controls,
      gearbox: t.gearbox,
      shifter: t.shifter,
      get time() { return t.time },
      get rpm() { return t.rpm },
      get inputRpm() { return t.gearbox.input * RPM },
      get mainRpm() { return t.gearbox.mainshaft * RPM },
      get outputRpm() { return t.gearbox.output * RPM },
      get speedKmh() { return t.speedKmh },
      step() { throw new Error('the island drive steps the truck') },
    } as unknown as ShiftRig
    this.driver = new Driver(rig, 0)
  }

  /** After the pilot, before the truck's step. */
  step() {
    const t = this.truck, c = t.controls, box = t.gearbox
    const ev = t.gearEvents
    if (ev & (1 << GearEvent.knock)) this.knocks++
    if (ev & (1 << GearEvent.refused)) this.refusals++
    if (ev & (1 << GearEvent.stuck)) this.stuck++
    if (this.move) {
      // The shift's feet: its accelerator, not the pilot's; no engine brake while the clutch works.
      c.throttle = this.foot
      c.engineBrake = 0
      // Pulling away: off the foot brake as the clutch reaches the bite (the pilot would hold it until it had bitten).
      if (this.pulling && c.clutch < 0.75 && t.gearbox.main.engaged) c.brake = 0
      const r = this.move.next()
      this.foot = c.throttle
      if (r.done) { this.move = null; this.pulling = false }
      return
    }
    const v = t.speed
    const g = box.gear
    const going = c.throttle > 0.02
    const inNeutral = (g === 0 || !box.main.engaged) && box.neutral
    // At rest in neutral and wanting to go: pull away (a Real driver starts no higher than 1 low, lo: gear 3).
    if (Math.abs(v) < 0.5 && inNeutral && going && !this.pilot.done) {
      // Downhill (falling more than 3 %): gear 7 (3 low, lo), held there on the engine brake.
      const start = this.startGear || (t.chassis.R[8] < -0.03 ? Math.min(7, this.topGear) : Math.min(3, t.assists.startGear(t, 1)))
      // The foot off the accelerator until the gear is in and the clutch nears the bite (pullAway puts it on there).
      c.throttle = 0
      this.pulling = true
      this.begin(this.driver.pullAway(start, 0.35))
      return
    }
    // Rolling in neutral (after braking) and wanting to go again: the gear for this speed, double clutched in.
    if (v > 1 && inNeutral && going && c.brake < 0.02) {
      let k = 1
      for (let n = 1; n <= this.topGear; n++) if (rpmAt(n, v) >= 1100) k = n
      this.begin(this.driver.doubleClutch(k, {}, c.throttle))
      return
    }
    if (g <= 0 || !box.main.engaged) return
    const rpm = t.rpm
    // Braking with the revs low, or the revs sagging towards a stall: clutch down, lever to neutral, clutch up (a driver
    // stopping does not change down through every gear).
    if ((c.brake > 0.05 && c.throttle < 0.02 && rpm < 900) || rpm < 480) {
      this.begin(this.neutralMove())
      return
    }
    // Not on a descent: in neutral the truck gains speed while the input shaft slows, so the speeds part faster than the
    // collar's knocks close them. Downhill a driver holds the gear on the engine brake (and pulls away in a higher one).
    if (Math.min(rpm, rpmAt(g, v)) > 1750 && g < this.topGear && c.throttle > 0.3 && t.chassis.R[8] > -0.03) {
      let next = g + 1
      for (let k = g + 2; k <= Math.min(this.topGear, g + 3); k++) if (rpmAt(k, v) > 1250 && c.throttle < 0.7) next = k
      // The speed lost while the drive is cut (a split 0.3 s, a double clutch about 1.3 s) on this slope: up only if the
      // new gear still pulls after it (a driver on a steep climb stays in gear on the governor rather than stop in neutral).
      const split = selection(next).main === selection(g).main && selection(next).range === selection(g).range
      const lost = G * (Math.max(0, t.chassis.R[8]) + 0.012) * (split ? 0.3 : 1.3)
      if (rpmAt(next, v - lost) > 1100) {
        this.begin(this.driver.shiftTo(next, c.throttle))
        return
      }
    }
    // Down when the engine labours: under 1,000 rpm with real speed on (not at walking pace just after pulling away: on a
    // climb the truck would stop in neutral), or under 800 pulling hard.
    if (g > 1 && c.brake < 0.05 && ((rpm < 1000 && v > 2.5) || (rpm < 800 && c.throttle > 0.6 && v > 1))) {
      let next = g - 1
      for (let k = g - 1; k >= 1; k--) { next = k; if (rpmAt(k, v) >= 1350) break }
      this.begin(this.driver.shiftTo(next, 0))
    }
  }

  private begin(m: Move) {
    this.shifts++
    this.foot = this.truck.controls.throttle
    this.move = m
    // Its first step now.
    this.step()
  }

  /** Clutch down, lever to neutral, clutch up again: rolling free, ready to stop or to pick a gear for the speed. */
  private *neutralMove(): Move {
    const t = this.truck, c = t.controls
    c.throttle = 0
    yield* this.driver.pedal('clutch', 0.9, 0.15)
    this.driver.hand(0)
    yield* this.driver.until(() => t.gearbox.neutral, 1)
    c.leverForce = 0
    yield* this.driver.pedal('clutch', 0, 0.2)
  }
}
