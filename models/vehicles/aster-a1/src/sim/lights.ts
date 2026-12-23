import type { EngineState, Gear } from './drivetrain.ts'

/**
 * The car's lamps (docs/CAR_REVAMP.md section 8): which circuit is lit, how brightly and why. Plain code, no 3D. It takes
 * the driver's switches and *reads* a few figures from a simulation's frame; it never writes to the simulation, so the
 * car drives the same whatever its lamps do.
 *
 * Checked against UN Regulation 48, 06 series of amendments: indicators 90 ± 30 flashes a minute (6.5.9); an indicator
 * that shares its light with a daytime lamp puts that lamp out for the whole time it flashes (6.19.7.6); daytime lamps go
 * out with the engine off or the headlamps on, but not for a flash of main beam (6.19.7.3); reversing lamps need reverse and the key
 * (6.4.7); a rear fog lamp needs the headlamps, and stays off afterwards until switched on again (6.11.7); the emergency
 * stop signal comes above 50 km/h at 4 ± 1 Hz and gives way to the hazard lamps, which may follow it by themselves and be
 * switched off by hand (6.23, 6.6.7). How hard is "emergency" comes from Regulation 13-H: 6 m/s² to start, 2.5 to end.
 */

export type HeadSwitch = 'auto' | 'off' | 'side' | 'dipped'
export const HEAD_SWITCH: HeadSwitch[] = ['auto', 'off', 'side', 'dipped']
export const HEAD_LABELS: Record<HeadSwitch, string> = { auto: 'Auto', off: 'Off', side: 'Side', dipped: 'Dipped' }
export type Side = 'left' | 'right'

/** The circuits, by the name of their material in the model. */
export const CIRCUITS = [
  'LitBladeL', 'LitBladeR', 'LitTurnL', 'LitTurnR', 'LitDipped', 'LitMain', 'LitTail', 'LitBrake', 'LitBrakeHigh', 'LitReverse', 'LitFog', 'LitPlate',
  'LitCabin',
] as const
export type Circuit = (typeof CIRCUITS)[number]
/** Those with a lamp on the outside of the car (the cabin lamp comes with the interior). */
export const OUTSIDE = CIRCUITS.filter((c) => c !== 'LitCabin')

/** How bright each circuit is, 0 to 1, and whether each daytime blade is showing amber. */
export interface LampOutput extends Record<Circuit, number> {
  amberL: boolean
  amberR: boolean
}

/** What the lamps read: the simulated time, s, and the car. */
export interface LightInputs {
  time: number
  /** Brake pedal, 0 to 1. */
  brake: number
  gear: Gear
  engine: EngineState
  /** Steering wheel angle, rad, + to the left. */
  steeringWheel: number
  /** Speed, m/s. */
  speed: number
  /** Dark outside, for Auto. */
  night: boolean
}

export interface LightSwitches {
  head: HeadSwitch
  main: boolean
  /** Main beam while held. */
  flash: boolean
  indicator: Side | null
  hazards: boolean
  fog: boolean
  cabin: boolean
}

export const FLASH = { perMinute: 90, /** s after the last flash before a blade is white again */ settle: 0.5 }
export const BLADE_DIMMED = 0.15
/** What the headlamps fall to while the starter pulls the battery down. */
export const CRANK_SAG = 0.6
export const PEDAL_ON = 0.02
/**
 * With the tail lamps on, the two brake chambers glow this much as tail lamps too, then go to full on the brake (user,
 * 2026-12-22). Each is a lamp of two strengths, as many are: the glow is fed with the tail lamps (F06), full strength by the
 * pedal (F08). The high brake light has no glow, so braking always shows as a third lamp lighting.
 */
export const TAIL_GLOW = 0.3
/** Self-cancel: the wheel past `out`, then back within `back` of straight, rad. */
export const CANCEL = { out: Math.PI / 2, back: (20 * Math.PI) / 180 }
/** Emergency stop signal: speed above (m/s), braking harder than (m/s²), over when below, flashes a second. */
export const STOP_SIGNAL = { above: 50 / 3.6, start: 6, end: 2.5, hz: 4 }
export const CABIN_AFTER = 5
/** Braking is measured over this much simulated time, s, so neither the frame rate nor the ABS's pulses show in it. */
const WINDOW = 0.1
/** Standing still, and moved off again, m/s. */
const STOPPED = 0.4
const MOVED_OFF = 1.5

/** The lamps' fuses; the numbers carry on from those of the engine bay fuse box (data.json). */
export const FUSES = {
  F04: { label: 'Headlamps', amps: 20, circuits: ['LitDipped', 'LitMain'] },
  F06: { label: 'Side and daytime lamps', amps: 10, circuits: ['LitBladeL', 'LitBladeR', 'LitTail', 'LitPlate'] },
  F07: { label: 'Indicators', amps: 10, circuits: ['LitTurnL', 'LitTurnR'] },
  F08: { label: 'Brake lamps', amps: 10, circuits: ['LitBrake', 'LitBrakeHigh'] },
  F09: { label: 'Reversing lamps', amps: 5, circuits: ['LitReverse'] },
  F10: { label: 'Rear fog lamp', amps: 5, circuits: ['LitFog'] },
  F11: { label: 'Cabin lamp', amps: 5, circuits: ['LitCabin'] },
} as const satisfies Record<string, { label: string; amps: number; circuits: readonly Circuit[] }>
export type FuseId = keyof typeof FUSES
export const FUSE_IDS = Object.keys(FUSES) as FuseId[]

/**
 * The warning symbols in the instruments (8.1), by the end of their material's name in the model (`Telltale` and this). Each
 * shows what its circuit does, so a flashing arrow is the lamp flashing (twice as fast with a failed lamp, as the regulation
 * wants); the handbrake's needs the key.
 */
export const TELLTALES = ['TurnL', 'TurnR', 'Dipped', 'Main', 'Fog', 'Handbrake'] as const
export type Telltale = (typeof TELLTALES)[number]
export type TelltaleOutput = Record<Telltale, number>
export const newTelltales = (): TelltaleOutput => ({ TurnL: 0, TurnR: 0, Dipped: 0, Main: 0, Fog: 0, Handbrake: 0 })
/** The handbrake lever's travel, 0 to 1, past which its warning lights. */
export const HANDBRAKE_ON = 0.05

/** Which telltales are lit, 0 or 1, from the lamps and the handbrake lever's travel. */
export function telltales(out: LampOutput, handbrake: number, keyOn: boolean, into = newTelltales()): TelltaleOutput {
  into.TurnL = out.LitTurnL > 0 ? 1 : 0
  into.TurnR = out.LitTurnR > 0 ? 1 : 0
  into.Dipped = out.LitDipped > 0 ? 1 : 0
  into.Main = out.LitMain > 0 ? 1 : 0
  into.Fog = out.LitFog > 0 ? 1 : 0
  into.Handbrake = keyOn && handbrake > HANDBRAKE_ON ? 1 : 0
  return into
}

/** What moves and lights inside the car: the indicator stalk, the hazard button, the telltales. */
export interface CabinOutput {
  indicator: Side | null
  /** The hazard button pressed in (by hand: hazards that came on by themselves leave it out). */
  hazards: boolean
  telltales: TelltaleOutput
}

export const newSwitches = (): LightSwitches => ({ head: 'auto', main: false, flash: false, indicator: null, hazards: false, fog: false, cabin: false })
export const newOutput = (): LampOutput => ({
  LitBladeL: 0, LitBladeR: 0, LitTurnL: 0, LitTurnR: 0, LitDipped: 0, LitMain: 0, LitTail: 0, LitBrake: 0, LitBrakeHigh: 0, LitReverse: 0,
  LitFog: 0, LitPlate: 0, LitCabin: 0, amberL: false, amberR: false,
})

export class Lights {
  readonly switches = newSwitches()
  readonly out = newOutput()
  /** Fuses pulled, and a side with its rear indicator lamp failed (the Lights view's faults). */
  readonly pulled = new Set<FuseId>()
  failed: Side | null = null
  /** The hazards came on by themselves after an emergency stop. */
  autoHazards = false
  /** The emergency stop signal is flashing the brake lamps. */
  stopSignal = false

  private time = NaN
  private key = false
  private night = false
  private engine: EngineState = 'off'
  private engineOffAt = -Infinity
  /** What is flashing, and since when. */
  private flashing: Side | 'both' | null = null
  private flashStart = 0
  private lastLit = { left: -Infinity, right: -Infinity }
  private turned = false
  private stopStart = 0
  /** This press of the brake has set off the stop signal. */
  private stopping = false
  private measured = { time: NaN, speed: 0, decel: 0 }

  /** Everything off and the switches as the car is left: Auto. */
  reset() {
    Object.assign(this.switches, newSwitches())
    Object.assign(this.out, newOutput())
    this.pulled.clear()
    this.failed = null
    this.engineOffAt = -Infinity
    this.engine = 'off'
    this.key = false
    this.flashing = null
    this.lastLit.left = this.lastLit.right = -Infinity
    this.time = NaN
    this.moved()
  }

  /** The car was put somewhere else: the change of speed was not braking. */
  moved() {
    this.autoHazards = this.stopSignal = this.stopping = false
    this.measured.time = NaN
    this.measured.decel = 0
  }

  setHead(head: HeadSwitch) { this.switches.head = head }

  /** The stalk pushed for main beam, or back; false when it does nothing, the dipped beam being off. */
  setMain(on: boolean) {
    if (on && !this.dipped()) return false
    this.switches.main = on
    return true
  }

  /** The rear fog lamp's switch, which needs the dipped beam likewise. */
  setFog(on: boolean) {
    if (on && !this.dipped()) return false
    this.switches.fog = on
    return true
  }

  /** The stalk to one side, or back to the middle if it is there already. */
  indicate(side: Side) {
    this.switches.indicator = this.switches.indicator === side ? null : side
    this.turned = false
  }

  /** The hazard button, which also puts out hazards that came on by themselves. */
  toggleHazards() {
    this.switches.hazards = !this.hazards
    this.autoHazards = false
  }

  get hazards() { return this.switches.hazards || this.autoHazards }

  /** The key is on: the engine cranking or running. */
  get keyOn() { return this.key }

  /** The stalk, the hazard button and the telltales as they are now; `handbrake` is the lever's travel, 0 to 1. */
  cabin(handbrake: number, into: CabinOutput = { indicator: null, hazards: false, telltales: newTelltales() }): CabinOutput {
    into.indicator = this.switches.indicator
    into.hazards = this.switches.hazards
    telltales(this.out, handbrake, this.key, into.telltales)
    return into
  }

  /** Whether the switch, the key and the light outside ask for dipped beam. */
  private dipped() {
    const { head } = this.switches
    return this.key && (head === 'dipped' || (head === 'auto' && this.night))
  }

  /** Works out every lamp at `i.time`. Allocates nothing. */
  update(i: LightInputs): LampOutput {
    const { switches: s, out } = this
    const t = i.time
    // A new simulation, whose clock starts again.
    if (t < this.time) {
      this.flashStart = this.stopStart = t
      this.lastLit.left = this.lastLit.right = this.engineOffAt = -Infinity
      this.moved()
    }
    this.time = t
    if (this.engine === 'running' && i.engine === 'off') this.engineOffAt = t
    this.engine = i.engine
    this.key = i.engine !== 'off'
    this.night = i.night
    const cranking = i.engine === 'cranking'

    const dipped = this.dipped()
    if (!dipped) s.main = s.fog = false
    const side = dipped || s.head === 'side' || s.head === 'dipped'
    const sag = cranking ? CRANK_SAG : 1
    out.LitDipped = dipped ? sag : 0
    out.LitMain = this.key && (s.main || s.flash) ? sag : 0
    out.LitTail = out.LitPlate = side ? 1 : 0
    out.LitFog = s.fog ? 1 : 0
    out.LitReverse = i.gear === 'R' && this.key ? 1 : 0
    out.LitCabin = s.cabin || t - this.engineOffAt < CABIN_AFTER ? 1 : 0

    this.watchBraking(i)
    const braking = i.brake > PEDAL_ON
    out.LitBrake = out.LitBrakeHigh = braking && (!this.stopSignal || lit(t - this.stopStart, STOP_SIGNAL.hz)) ? 1 : 0

    this.watchSteering(i.steeringWheel)
    const flashing = this.hazards ? 'both' : this.key ? s.indicator : null
    if (flashing !== this.flashing) {
      this.flashing = flashing
      this.flashStart = t
    }
    const fast = this.failed !== null && (flashing === 'both' || flashing === this.failed)
    const on = flashing !== null && lit(t - this.flashStart, (FLASH.perMinute / 60) * (fast ? 2 : 1))
    const left = on && flashing !== 'right'
    const right = on && flashing !== 'left'
    out.LitTurnL = left ? 1 : 0
    out.LitTurnR = right ? 1 : 0
    if (left) this.lastLit.left = t
    if (right) this.lastLit.right = t
    const white = side ? BLADE_DIMMED : i.engine === 'running' ? 1 : 0
    out.amberL = left
    out.amberR = right
    out.LitBladeL = left ? 1 : flashing === 'left' || flashing === 'both' || t - this.lastLit.left < FLASH.settle ? 0 : white
    out.LitBladeR = right ? 1 : flashing === 'right' || flashing === 'both' || t - this.lastLit.right < FLASH.settle ? 0 : white

    for (const id of this.pulled) this.cut(id)
    // After the fuses, as the glow and the full light have one each.
    out.LitBrake = Math.max(out.LitBrake, out.LitTail * TAIL_GLOW)
    return out
  }

  /** A pulled fuse: its lamps are out. The blades hang on two: white from the side lamps', amber from the indicators'. */
  private cut(id: FuseId) {
    const { out } = this
    if (id === 'F06' || id === 'F07') {
      if (out.amberL === (id === 'F07')) out.LitBladeL = 0
      if (out.amberR === (id === 'F07')) out.LitBladeR = 0
    }
    for (const c of FUSES[id].circuits) if (c !== 'LitBladeL' && c !== 'LitBladeR') out[c] = 0
  }

  /** The emergency stop signal, and the hazards after it. */
  private watchBraking(i: LightInputs) {
    const speed = Math.abs(i.speed)
    const m = this.measured
    let fresh = false
    let from = m.speed
    if (!(i.time >= m.time)) {
      m.time = i.time
      m.speed = speed
    } else if (i.time - m.time >= WINDOW) {
      m.decel = (m.speed - speed) / (i.time - m.time)
      m.time = i.time
      from = m.speed
      m.speed = speed
      fresh = true
    }
    if (i.brake <= PEDAL_ON) this.stopSignal = this.stopping = false
    else if (fresh && !this.stopSignal && m.decel > STOP_SIGNAL.start && from > STOP_SIGNAL.above) {
      this.stopSignal = this.stopping = true
      this.stopStart = i.time
    } else if (fresh && m.decel < STOP_SIGNAL.end) this.stopSignal = false
    if (this.stopping && speed < STOPPED) {
      this.stopping = this.stopSignal = false
      this.autoHazards = true
    }
    if (speed > MOVED_OFF) this.autoHazards = false
    if (this.switches.hazards) this.stopSignal = false
  }

  /** The stalk springs back as the wheel comes back from a turn. */
  private watchSteering(wheel: number) {
    const s = this.switches
    if (!s.indicator) return
    const towards = s.indicator === 'left' ? wheel : -wheel
    if (towards > CANCEL.out) this.turned = true
    else if (this.turned && towards < CANCEL.back) {
      this.turned = false
      s.indicator = null
    }
  }
}

/** Half on and half off, starting lit: whether a flasher of `hz` flashes a second is lit `t` s after it began. */
const lit = (t: number, hz: number) => Math.floor(t * hz * 2 + 1e-9) % 2 === 0

// A replay keeps the lamps as one number, a bit for each thing that can be on. The brake chambers are full exactly when the high
// brake light is lit, and glow with the tail lamps otherwise, so they need no bit of their own.
const PLAIN: Circuit[] = ['LitTurnL', 'LitTurnR', 'LitTail', 'LitBrakeHigh', 'LitReverse', 'LitFog', 'LitPlate', 'LitCabin']
const BLADE_L = 1 << 8, BLADE_R = 1 << 9, AMBER_L = 1 << 10, AMBER_R = 1 << 11, DIM = 1 << 12, DIPPED = 1 << 13, MAIN = 1 << 14, SAG = 1 << 15

export function packLamps(o: LampOutput): number {
  let bits = 0
  for (let i = 0; i < PLAIN.length; i++) if (o[PLAIN[i]]) bits |= 1 << i
  if (o.LitBladeL) bits |= BLADE_L
  if (o.LitBladeR) bits |= BLADE_R
  if (o.amberL) bits |= AMBER_L
  if (o.amberR) bits |= AMBER_R
  if (o.LitBladeL === BLADE_DIMMED || o.LitBladeR === BLADE_DIMMED) bits |= DIM
  if (o.LitDipped) bits |= DIPPED
  if (o.LitMain) bits |= MAIN
  if (o.LitDipped === CRANK_SAG || o.LitMain === CRANK_SAG) bits |= SAG
  return bits
}

export function unpackLamps(bits: number, o: LampOutput): LampOutput {
  for (let i = 0; i < PLAIN.length; i++) o[PLAIN[i]] = bits & (1 << i) ? 1 : 0
  o.LitBrake = o.LitBrakeHigh || o.LitTail * TAIL_GLOW
  o.amberL = (bits & AMBER_L) !== 0
  o.amberR = (bits & AMBER_R) !== 0
  const white = bits & DIM ? BLADE_DIMMED : 1
  o.LitBladeL = bits & BLADE_L ? (o.amberL ? 1 : white) : 0
  o.LitBladeR = bits & BLADE_R ? (o.amberR ? 1 : white) : 0
  const head = bits & SAG ? CRANK_SAG : 1
  o.LitDipped = bits & DIPPED ? head : 0
  o.LitMain = bits & MAIN ? head : 0
  return o
}

/** The switches and lamps as a panel shows them: a new object only when something in it changed. */
export interface LightsView extends LightSwitches {
  /** Hazards on, by the button or by themselves. */
  hazards: boolean
  autoHazards: boolean
  stopSignal: boolean
  /** The lamps, as `packLamps` keeps them. */
  bits: number
}

export function viewLights(l: Lights, before: LightsView | null, bits = packLamps(l.out)): LightsView {
  const s = l.switches
  if (before && before.bits === bits && before.head === s.head && before.main === s.main && before.flash === s.flash &&
    before.indicator === s.indicator && before.hazards === l.hazards && before.fog === s.fog && before.cabin === s.cabin &&
    before.autoHazards === l.autoHazards && before.stopSignal === l.stopSignal) return before
  return { ...s, hazards: l.hazards, autoHazards: l.autoHazards, stopSignal: l.stopSignal, bits }
}
