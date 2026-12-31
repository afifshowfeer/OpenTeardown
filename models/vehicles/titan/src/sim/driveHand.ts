/**
 * The driver's hands and feet for the test drive (TRUCK.md phase 9): keys, a pad and touch only say what the driver does;
 * this turns them into the truck's `Controls` once a frame. The physics decides the rest (TRUCK.md 5.2).
 *
 * - **Pedals and steering:** keys are on/off, so they move the pedal or the wheel at a rate (a foot does not stamp); a pad's
 *   triggers and stick and a touch pedal give the value itself. The largest of keys, pad and touch counts.
 * - **The lever** (`Hand`): a slot key or the pad's stick sends the hand to a slot of the H (shifter.ts `slotTarget`) and holds
 *   it there, pushing, until that gear is in, as a driver's hand does; then lets go (the detent holds it). Neutral pulls it
 *   out. Dragging the knob on the screen moves the hand itself. At Helped, + / − picks the next gear of the 18 and sets the
 *   lever, switch and button for it (the assist works the clutch and revs); at Automatic the lever is the selector and + / −
 *   asks the gearbox for one up or down (assists.ts), + in neutral for D. At Realistic a gear is asked for with the clutch down: + / − takes the
 *   lever to the next slot of the pattern, across the range only once the driver has preselected it (5 from 4 needs HIGH), and a
 *   clutch key let go early waits for the gear to be in. At Ultra Realistic the lever, switch and button are all the driver's.
 * - **Switches:** the range switch, splitter button, engine brake stalk, spring brake valve, lock switch, front drive switch,
 *   hand throttle, key, horn and lamps are latched here and copied into the controls each frame.
 *
 * No 3D code, no React: the store (driveStore.ts) and the tests use it.
 */

import { BODY_STEP, type Controls } from './contracts.ts'
import { Assist, rpmAt } from './assists.ts'
import { gearNumber, MAIN_L, MAIN_R } from './gearbox.ts'
import { HEAD_BITS, HEAD_SWITCH, headAt, LAMP, withNeeds } from './lamps.ts'
import { selection, slotTarget } from './shifter.ts'
import type { Truck } from './truck.ts'
import { GEARBOX } from '../spec.ts'

/** Rates for keys, per second: the accelerator and brake go down and come up, the clutch, the steering wheel. *Provisional.* */
export const RATES = {
  throttleUp: 2.5, throttleDown: 5,
  brakeUp: 3, brakeDown: 6,
  /** The clutch goes down quickly and comes up slowly enough to let it in on a key (about 0.8 s). */
  clutchDown: 8, clutchUp: 1.25,
  /** The wheel turns towards full lock in about 1.2 s at a standstill, slower with speed; and comes back faster. */
  steer: 0.85, steerBack: 1.6,
}

/** The lamps' bits (sim/lamps.ts). */
export { LAMP }

/** Hand throttle: steps of this, rpm, from its lowest setting; off at 0. */
export const HAND_THROTTLE = { lowest: 800, step: 100, highest: 1600 }

/** How long a slot key keeps the hand pushing for a gear that will not go in, s (then it lets go). *Provisional.* */
export const HAND_PATIENCE = 4
/** The same at Realistic, where a gear goes in at once or not at all, s. *Provisional.* */
const REAL_PATIENCE = 1.8
/** At Realistic a gear is asked for with the clutch pedal at least this far down (past the bite). */
const REAL_CLUTCH = 0.5
/** At Realistic, + from neutral while rolling faster than this, m/s, picks the slot for the speed: the lowest gear of the range
 *  chosen under these revs; a gear asked for that would turn the engine slower than `lug` rpm is too high to pull. */
const REAL_ROLLING = { speed: 1.5, rpm: 1500, lug: 650 }

/** How long one press of the start button keeps the key at start, s (the engine fires after about a second). */
export const CRANK_PATIENCE = 6

/** Things held down: by keys (on/off) and the analogue values from the pad and touch, 0 to 1 (steer −1 right to 1 left). */
export interface Held {
  throttle: boolean
  brake: boolean
  clutch: boolean
  left: boolean
  right: boolean
  horn: boolean
}

export interface Analogue {
  throttle: number
  brake: number
  clutch: number
  /** null when this source is not steering. */
  steer: number | null
}

export const newHeld = (): Held => ({ throttle: false, brake: false, clutch: false, left: false, right: false, horn: false })
export const newAnalogue = (): Analogue => ({ throttle: 0, brake: 0, clutch: 0, steer: null })

/** The latched switches, as the driver left them. */
export interface Switches {
  range: number
  split: number
  engineBrake: number
  parkBrake: number
  locks: number
  frontDrive: number
  handThrottle: number
  key: number
  lamps: number
  autoHold: number
  antiStall: number
  assist: number
}

export const newSwitches = (assist: number = Assist.helped): Switches => ({
  range: 0, split: 0, engineBrake: 0, parkBrake: 1, locks: 0, frontDrive: 0, handThrottle: 0, key: 1, lamps: LAMP.auto, autoHold: 0,
  antiStall: 0, assist,
})

/** What a slot of the lever gives with the range switch low (0) or high (1): N, L, R, 1 to 4 or 5 to 8. */
export function slotName(main: number, range: number) {
  if (main === MAIN_L) return 'L'
  if (main === MAIN_R) return 'R'
  return main >= 2 && main <= 5 ? String(main - 1 + (range ? 4 : 0)) : 'N'
}

/**
 * A gear by its slot and the splitter's side, L (direct) or H (overdrive): LL, LH, 1L, 1H … 8L, 8H for 1 to 18; RL, RH for
 * reverse, and R2L, R2H for the two reverse gears of the high range; N for none.
 */
export function gearName(gear: number) {
  if (gear === 0) return 'N'
  const s = selection(gear)
  return `${slotName(s.main, s.range)}${gear < 0 && s.range ? '2' : ''}${s.split ? 'H' : 'L'}`
}
/** The same with its number among the 18, for the readouts. */
export const gearText = (gear: number) => (gear > 0 ? `${gearName(gear)} (${gear} of 18)` : gearName(gear))
/** The slots in the order a driver learns them (keys 1 to 4, then L and R). */
export const SLOTS = [2, 3, 4, 5, MAIN_L, MAIN_R] as const

/**
 * The driver: what is held, latched and in hand, made into the truck's controls each frame. One per drive.
 */
export class Driver {
  readonly keys = newHeld()
  readonly pad = newAnalogue()
  readonly touch = newAnalogue()
  readonly sw: Switches
  /** Feet and wheel as the keys left them, 0 to 1 (steer −1 to 1). */
  private kThrottle = 0
  private kBrake = 0
  private kClutch = 0
  private kSteer = 0
  /** The hand on the lever: where it pulls, how hard, and what for. */
  readonly hand = { x: 0, y: 0, force: 0, slot: -1, wish: 0, time: 0, dragging: false }
  /** Automatic's + / −, held for a moment so the assist (100 Hz) sees it. */
  private autoShift = 0
  private autoShiftTime = 0
  /** The key held at start by itself for this much longer, s (`startStop`). */
  private crank = 0
  /** A word for the driver from the last thing tried (a refused key), or ''. */
  note = ''

  constructor(assist: number = Assist.helped) {
    this.sw = newSwitches(assist)
  }

  /** Puts the hands and feet back (a reset, a new place): pedals up, the hand off the lever, the switches kept. */
  letGo() {
    this.kThrottle = this.kBrake = this.kClutch = this.kSteer = 0
    Object.assign(this.hand, { x: 0, y: 0, force: 0, slot: -1, wish: 0, time: 0, dragging: false })
    this.autoShift = 0
  }

  /** Copies a start's switches from the truck (after `Truck.reset`, which sets the range, split and park brake for its gear). */
  takeFrom(truck: Truck) {
    const c = truck.controls
    this.sw.range = c.range
    this.sw.split = c.split
    this.sw.parkBrake = c.parkBrake
    this.sw.frontDrive = c.frontDrive
    this.sw.locks = c.locks
    this.sw.key = c.key === 2 ? 1 : c.key
    this.hand.x = c.leverX
    this.hand.y = c.leverY
  }

  // ---- What the driver asks for ---------------------------------------------------------------------------------------

  /** Sends the hand to a slot (shifter.ts main gear: L, 2 to 5, R) or to neutral (0). At Automatic: the selector. */
  slot(main: number, truck: Truck) {
    this.note = ''
    const h = this.hand
    if (this.sw.assist === Assist.automatic) {
      // The selector: drive in any forward slot but R; L holds low range; R reverse; neutral.
      const p = main === MAIN_R ? { x: -1, y: 1 } : main === MAIN_L ? { x: -1, y: -1 } : main === 0 ? { x: 0, y: 0 } : { x: 0, y: 1 }
      Object.assign(h, { x: p.x, y: p.y, force: 1, slot: main, wish: 0, time: 0 })
      return
    }
    if (this.sw.assist === Assist.real && main !== 0 && !(this.clutchDown() && this.fitsSpeed(main, truck))) return
    const t = slotTarget(main)
    Object.assign(h, { x: t.x, y: t.y, force: 1, slot: main, wish: 0, time: 0 })
  }

  /** At Realistic: a slot whose gear would overspeed the engine is not gone for (it would be refused, and the truck left in neutral); one far too high is, with a word. */
  private fitsSpeed(main: number, truck: Truck) {
    if (main === MAIN_R || truck.speed < REAL_ROLLING.speed) return true
    const g = gearNumber(main, this.sw.range, this.sw.split), rpm = rpmAt(g, truck.speed)
    if (rpm > GEARBOX.synchro.maxInput) {
      this.note = `Too fast for ${gearName(g)}: slow down first, or pick a higher gear.`
      return false
    }
    if (rpm < REAL_ROLLING.lug) this.note = `${gearName(g)} is too high for this speed: the engine will labour. Pick a lower gear.`
    return true
  }

  /** At Realistic: the clutch is down (its key counts as soon as it is pressed), or a word that it must be. */
  private clutchDown() {
    if (this.keys.clutch || Math.max(this.kClutch, this.pad.clutch, this.touch.clutch) >= REAL_CLUTCH) return true
    this.note = 'Clutch down first (hold Shift, LB or the clutch strip), then the gear, then let the clutch up.'
    return false
  }

  /**
   * At Realistic, + / −: the lever to the next slot (L, 1 to 4; 5 to 8 in high range). The range switch and splitter button are
   * the driver's: from 4 up, HIGH must be preselected, from 5 down, LOW. From neutral 1 (5), or rolling the slot for the speed.
   */
  private realShift(dir: 1 | -1, truck: Truck) {
    if (!this.clutchDown()) return
    const box = truck.gearbox, h = this.hand, high = this.sw.range === 1
    // A slot the hand is already on its way to counts as in, so + twice is two gears.
    const going = h.force > 0 && h.slot > 0
    const main = going ? h.slot : box.main.engaged ? box.main.gear : 0
    if (main === MAIN_R || main === 0) {
      if (dir < 0) return
      let next = 2
      if (truck.speed > REAL_ROLLING.speed) {
        while (next < 5 && rpmAt(gearNumber(next, this.sw.range, this.sw.split), truck.speed) > REAL_ROLLING.rpm) next++
      }
      this.slot(next, truck)
      return
    }
    const inHigh = going ? high : box.range.actual === 1
    // The collar numbers run on: 1 L, 2 to 5 the slots 1/5 to 4/8.
    if (dir > 0 && main === 5) {
      if (inHigh) return
      if (!high) this.note = 'Select HIGH range first, then shift up: 5 is in the same slot as 1.'
      else this.slot(2, truck)
    } else if (dir < 0 && main === 2 && inHigh) {
      if (high) this.note = 'Select LOW range first, then shift down: 4 is in the same slot as 8.'
      else this.slot(5, truck)
    } else if (high !== inHigh) {
      this.note = high ? 'HIGH range is for shifting up from 4: put the range switch back to LOW first.'
        : 'LOW range is for shifting down from 5: put the range switch back to HIGH first.'
    } else if (main + dir >= MAIN_L) this.slot(main + dir, truck)
  }

  /** + / −: one gear up or down. At Helped the next of the 18 (lever, switch and button set for it); at Realistic the lever's next slot; at Automatic the box's, and from neutral D. */
  shift(dir: 1 | -1, truck: Truck) {
    this.note = ''
    if (this.sw.assist === Assist.automatic) {
      // From neutral, one up is D.
      if (dir > 0 && !this.hand.dragging && Math.abs(this.hand.y) < 0.5) this.slot(2, truck)
      this.autoShift = dir
      this.autoShiftTime = 0.06
      return
    }
    if (this.sw.assist === Assist.real) {
      this.realShift(dir, truck)
      return
    }
    if (this.sw.assist === Assist.ultra) {
      this.note = 'At Ultra Realistic the lever is yours: a slot key (1 to 5, R), the range switch and the splitter button.'
      return
    }
    const box = truck.gearbox
    const from = this.hand.wish || box.gear
    let next: number
    if (from === 0) {
      if (dir < 0) return
      next = truck.assists.startGear(truck, 1)
    } else if (from < 0) {
      // In reverse, + and − step through the four reverse gears (faster is −4).
      next = Math.max(-4, Math.min(-1, from - dir))
    } else next = Math.max(1, Math.min(18, from + dir))
    if (next === from) return
    this.toGear(next, truck)
  }

  /** At Helped and Realistic: sets the lever, range switch and splitter button for gear `g` (1 to 18, −1 to −4). */
  toGear(g: number, truck: Truck) {
    const sel = selection(g)
    this.sw.range = sel.range
    this.sw.split = sel.split
    const box = truck.gearbox
    const h = this.hand
    h.wish = g
    if (sel.main !== box.main.gear || !box.main.engaged || (this.sw.assist === Assist.real && sel.range !== box.range.actual)) {
      const t = slotTarget(sel.main)
      Object.assign(h, { x: t.x, y: t.y, force: 1, slot: sel.main, time: 0 })
    } else {
      h.slot = sel.main
      h.force = 0
    }
  }

  /** The knob dragged on the screen (or the mouse): the hand goes where it is put, pushing; let go, it lets go. */
  drag(x: number, y: number, holding: boolean) {
    const h = this.hand
    h.dragging = holding
    h.x = Math.max(-1, Math.min(1, x))
    h.y = Math.max(-1, Math.min(1, y))
    h.force = holding ? 1 : 0
    h.slot = -1
    h.wish = 0
    if (holding && this.sw.assist === Assist.automatic) h.slot = -2
  }

  /**
   * The range switch: a preselection, the box changes as the lever passes neutral. At Helped with the clutch down in 1 to 8,
   * the hand also takes the lever to neutral, ready for the next slot.
   */
  toggleRange(truck?: Truck | null) {
    this.sw.range = this.sw.range ? 0 : 1
    this.hand.wish = 0
    const main = truck?.gearbox.main
    const clutch = Math.max(this.kClutch, this.pad.clutch, this.touch.clutch)
    if (truck && main && this.sw.assist === Assist.helped && clutch > 0.5 && main.engaged && main.gear >= 2 && main.gear <= 5) this.slot(0, truck)
  }
  toggleSplit() { this.sw.split = this.sw.split ? 0 : 1; this.hand.wish = 0 }
  /** The stalk: 0 off, 1 exhaust brake (stage 0), 2 stage 1, 3 stage 2. */
  stalk(dir: 1 | -1) { this.sw.engineBrake = Math.max(0, Math.min(3, this.sw.engineBrake + dir)) }
  togglePark() { this.sw.parkBrake = this.sw.parkBrake ? 0 : 1 }
  locks(dir: 1 | -1) { this.sw.locks = Math.max(0, Math.min(3, this.sw.locks + dir)) }
  toggleFront() { this.sw.frontDrive = this.sw.frontDrive ? 0 : 1 }
  handThrottle(dir: 1 | -1) {
    const ht = HAND_THROTTLE, v = this.sw.handThrottle
    const next = v === 0 ? (dir > 0 ? ht.lowest : 0) : v + dir * ht.step
    this.sw.handThrottle = next < ht.lowest ? 0 : Math.min(ht.highest, next)
  }
  /** The headlamp switch: to a position (0 Auto, 1 Off, 2 Side, 3 Dipped), or on to the next. */
  setHead(at: number) { this.sw.lamps = (this.sw.lamps & ~HEAD_BITS) | HEAD_SWITCH[at].bits }
  cycleLamps() { this.setHead((headAt(this.sw.lamps) + 1) % HEAD_SWITCH.length) }
  /** Main beam while held. */
  flash(down: boolean) { this.sw.lamps = down ? this.sw.lamps | LAMP.flash : this.sw.lamps & ~LAMP.flash }
  toggleLamp(bit: number) {
    // The indicators cancel each other.
    if (bit === LAMP.left) this.sw.lamps &= ~LAMP.right
    if (bit === LAMP.right) this.sw.lamps &= ~LAMP.left
    this.sw.lamps ^= bit
    if (this.sw.lamps & bit) this.sw.lamps = withNeeds(this.sw.lamps, bit)
  }
  /** The stalk and the lock switch from one key or button: on a position, and from the last back to off. */
  cycleStalk() { this.sw.engineBrake = (this.sw.engineBrake + 1) % 4 }
  cycleLocks() { this.sw.locks = (this.sw.locks + 1) % 4 }
  /** The clutch pedal under a thumb let go: it comes up by itself at the foot's rate. */
  letGoClutch() {
    this.kClutch = Math.max(this.kClutch, this.touch.clutch)
    this.touch.clutch = 0
  }
  /** One press for the key: stops a running engine; else holds the key at start until the engine runs (or `CRANK_PATIENCE` s). */
  startStop(running: boolean) {
    const cranking = this.crank > 0
    this.crank = 0
    if (running) this.sw.key = 0
    else if (cranking) this.sw.key = 1
    else {
      this.sw.key = 2
      this.crank = CRANK_PATIENCE
    }
  }
  /** The key: held at start (2) while asked, back to on (1) when let go; a tap with the engine running stops it (0). */
  ignition(down: boolean, running: boolean) {
    this.crank = 0
    if (down) this.sw.key = running ? 0 : 2
    else if (this.sw.key === 2) this.sw.key = 1
  }
  toggleHold() { this.sw.autoHold = this.sw.autoHold ? 0 : 1 }
  setAssist(level: number) {
    this.sw.assist = level
    this.hand.wish = 0
    this.hand.force = 0
  }

  // ---- Each frame ---------------------------------------------------------------------------------------------------

  /** Moves the keys' pedals and wheel by `dt` (s of simulated time) and writes the truck's controls. */
  write(dt: number, truck: Truck, out: Controls) {
    const k = this.keys, p = this.pad, t = this.touch
    const move = (v: number, on: boolean, up: number, down: number) => (on ? Math.min(1, v + up * dt) : Math.max(0, v - down * dt))
    this.kThrottle = move(this.kThrottle, k.throttle, RATES.throttleUp, RATES.throttleDown)
    this.kBrake = move(this.kBrake, k.brake, RATES.brakeUp, RATES.brakeDown)
    // At Realistic a foot waits for the hand: the clutch, let go too soon, comes up once the gear is in (or given up).
    const changing = this.sw.assist === Assist.real && this.hand.slot > 0 && this.hand.force > 0 && !this.hand.dragging
    if (k.clutch || !changing) this.kClutch = move(this.kClutch, k.clutch, RATES.clutchDown, RATES.clutchUp)
    // The wheel: towards the held side at a rate that falls with speed, back to the middle faster when let go.
    const v = Math.abs(truck.speed)
    const rate = RATES.steer / (1 + v / 12)
    const want = (k.left ? 1 : 0) - (k.right ? 1 : 0)
    if (want !== 0) this.kSteer = Math.max(-1, Math.min(1, this.kSteer + want * rate * dt * (Math.sign(want) !== Math.sign(this.kSteer) && this.kSteer !== 0 ? 2 : 1)))
    else this.kSteer = Math.abs(this.kSteer) < RATES.steerBack * dt ? 0 : this.kSteer - Math.sign(this.kSteer) * RATES.steerBack * dt
    out.throttle = Math.max(this.kThrottle, p.throttle, t.throttle)
    out.brake = Math.max(this.kBrake, p.brake, t.brake)
    out.clutch = Math.max(this.kClutch, p.clutch, t.clutch)
    out.steer = t.steer ?? p.steer ?? this.kSteer
    if (t.steer !== null || p.steer !== null) this.kSteer = out.steer
    // The hand.
    this.handStep(dt, truck)
    const h = this.hand
    out.leverX = h.x
    out.leverY = h.y
    out.leverForce = h.force
    // Automatic's + / −, held for a moment.
    if (this.autoShiftTime > 0) {
      this.autoShiftTime -= dt
      if (this.autoShiftTime <= 0) this.autoShift = 0
    }
    if (this.crank > 0) {
      this.crank -= dt
      if (truck.engine.running || this.crank <= 0) {
        this.crank = 0
        this.sw.key = 1
      }
    }
    const s = this.sw
    out.autoShift = this.autoShift
    out.range = s.range
    out.split = s.split
    out.engineBrake = s.engineBrake
    out.parkBrake = s.parkBrake
    out.locks = s.locks
    out.frontDrive = s.frontDrive
    out.handThrottle = s.handThrottle
    out.key = s.key
    out.horn = k.horn ? 1 : 0
    out.lamps = s.lamps
    out.assist = s.assist
    out.autoHold = s.autoHold
    out.antiStall = s.antiStall
  }

  /** The hand lets go once its gear is in (or neutral reached), or after `HAND_PATIENCE` s of being refused. */
  private handStep(dt: number, truck: Truck) {
    const h = this.hand
    if (h.dragging || h.force === 0) return
    h.time += dt
    const box = truck.gearbox
    if (this.sw.assist === Assist.automatic) {
      // The selector stays where it was put; nothing to push against.
      if (h.time > 0.1) h.force = 0
      return
    }
    const real = this.sw.assist === Assist.real
    if (real && h.slot > 0) {
      // The range goes over in neutral: the hand waits on the rail for it, then goes on into the slot.
      const t = slotTarget(h.slot)
      const waits = box.range.actual !== this.sw.range || box.range.shifting
      h.x = waits && box.main.engaged ? Math.round(truck.shifter.x) : t.x
      h.y = waits ? 0 : t.y
    }
    if (h.slot === 0) {
      if (box.neutral && Math.abs(truck.shifter.y) < 0.05) h.force = 0
    } else if (h.slot > 0) {
      const inGear = box.main.engaged && box.main.gear === h.slot
      if (real) {
        if (inGear && h.y !== 0) h.force = h.wish = 0
      } else if (inGear && (h.wish === 0 || box.gear === h.wish || box.gear === 0)) {
        h.force = 0
        if (box.gear === h.wish) h.wish = 0
      }
    }
    if (h.force > 0 && h.time > (real ? REAL_PATIENCE : HAND_PATIENCE) && truck.assists.phase === 0) {
      h.force = 0
      h.wish = 0
    }
  }
}

/** Steps in `seconds` of simulated time, for a frame (whole body steps; the rest carried). */
export function stepsFor(seconds: number, carry: { t: number }) {
  carry.t += seconds
  const n = Math.floor(carry.t / BODY_STEP + 1e-9)
  carry.t -= n * BODY_STEP
  return n
}
