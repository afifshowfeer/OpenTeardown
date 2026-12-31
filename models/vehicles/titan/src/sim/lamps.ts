import type { Truck } from './truck.ts'

/**
 * The truck's lamps (TRUCK_REVAMP.md 4.6): which are lit, and how brightly, from the driver's switches and the truck. Plain
 * code, no 3D; it reads the truck and never writes to it.
 *
 * Checked against UN Regulation 48 for a heavy off-road truck (N3G): dipped beams no higher than 1.5 m; indicators and side
 * lamps 90 ± 30 flashes a minute, all in step (6.5.9, 6.18.7); hazards and position lamps without the key (6.6.7, 5.11); no more
 * than two pairs of main beams lit at once (6.1.9), so the roof's pair takes over from the bull bar's; a rear fog lamp only
 * with the dipped beam or the front fog lamps (6.11.7); reversing lamps in reverse with the key on (6.4.7); daytime lamps out
 * with the headlamps on (6.19.7).
 */

/** The switches, a bit each (contracts.ts `Controls.lamps`). `auto`: the headlamp switch at Auto; with none of auto, side and
 *  dipped it is Off. */
export const LAMP = {
  dipped: 1, main: 2, left: 4, right: 8, hazards: 16, beacon: 32, side: 64, driving: 128, fog: 256, rearFog: 512, work: 1024,
  roof: 2048, cab: 4096, auto: 8192, flash: 16384,
} as const
export const HEAD_BITS = LAMP.auto | LAMP.side | LAMP.dipped

/** The headlamp switch's positions, as the car's. */
export const HEAD_SWITCH = [
  { id: 'auto', label: 'Auto', bits: LAMP.auto }, { id: 'off', label: 'Off', bits: 0 },
  { id: 'side', label: 'Side', bits: LAMP.side }, { id: 'dipped', label: 'Dipped', bits: LAMP.dipped },
] as const
export const headAt = (lamps: number) => Math.max(0, HEAD_SWITCH.findIndex((h) => h.bits === (lamps & HEAD_BITS)))

/**
 * The switches with what the lamp just switched on needs to light, so that no switch does nothing: the main beam for the driving and
 * roof lamps (one pair of them at a time), the dipped beam for the main beam and the rear fog lamps, the side lamps for the front fog
 * lamps. Auto is left alone: it lights the headlamps itself when it is dark.
 */
export function withNeeds(lamps: number, bit: number) {
  if (bit === LAMP.driving) lamps &= ~LAMP.roof
  if (bit === LAMP.roof) lamps &= ~LAMP.driving
  if (bit === LAMP.driving || bit === LAMP.roof) lamps |= LAMP.main
  const dipped = bit === LAMP.main || bit === LAMP.driving || bit === LAMP.roof || (bit === LAMP.rearFog && !(lamps & LAMP.fog))
  const head = HEAD_SWITCH[headAt(lamps)].id
  if (dipped && (head === 'off' || head === 'side')) return (lamps & ~HEAD_BITS) | LAMP.dipped
  if ((bit === LAMP.fog || bit === LAMP.rearFog) && head === 'off') return lamps | LAMP.side
  return lamps
}

/** The kinds of lamp, by the `lamp` extra of their node in the model (blender/bodyparts.py `lamp_parts`). */
export const LAMP_KINDS = [
  'position', 'dipped', 'main', 'driving', 'roof', 'fog', 'turnL', 'turnR', 'sideL', 'sideR', 'marker', 'tail', 'brake', 'rearFog',
  'reverse', 'plate', 'work', 'beacon', 'cab',
] as const
export type LampKind = (typeof LAMP_KINDS)[number]
export type LampLevels = Record<LampKind, number>
export const newLevels = () => Object.fromEntries(LAMP_KINDS.map((k) => [k, 0])) as LampLevels

/** Flashes a minute (as the car's), the share of each lit; the beacons' double flash, times a minute. */
export const FLASH = { perMinute: 90, lit: 0.5, beacon: 75 }
/** The side strips as position lamps, against their daytime level. */
const POSITION = 0.45
const PEDAL_ON = 0.02

export interface LampInputs {
  /** The switches' bits. */
  lamps: number
  /** Simulated time, s: every flashing lamp and arrow keeps to this one clock, so they are in step. */
  time: number
  /** The key at on, and the engine running. */
  key: boolean
  running: boolean
  brake: boolean
  reverse: boolean
  /** Dark outside, for Auto. */
  dark: boolean
  /** The guards (and the bull bar's lamps) fitted. */
  guards: boolean
}

/** Every lamp's level, 0 to 1, into `out`. */
export function lampLevels(i: LampInputs, out: LampLevels): LampLevels {
  const l = i.lamps
  const auto = (l & LAMP.auto) !== 0 && i.dark && i.key
  const dipped = i.key && ((l & LAMP.dipped) !== 0 || auto)
  const side = dipped || (l & (LAMP.side | LAMP.dipped)) !== 0
  const main = (dipped && (l & LAMP.main) !== 0) || (i.key && (l & LAMP.flash) !== 0)
  const beat = (i.time * FLASH.perMinute / 60) % 1 < FLASH.lit
  const left = beat && ((l & LAMP.hazards) !== 0 || (i.key && (l & LAMP.left) !== 0))
  const right = beat && ((l & LAMP.hazards) !== 0 || (i.key && (l & LAMP.right) !== 0))
  const indicating = (l & (LAMP.hazards | LAMP.left | LAMP.right)) !== 0
  const turn = (b: number) => (b & (LAMP.hazards | (i.key ? l & (LAMP.left | LAMP.right) : 0))) !== 0
  out.dipped = dipped ? 1 : 0
  out.main = main ? 1 : 0
  out.position = side ? POSITION : i.running && !main ? 1 : 0
  const roof = main && (l & LAMP.roof) !== 0
  out.roof = roof ? 1 : 0
  out.driving = main && !roof && i.guards && (l & LAMP.driving) !== 0 ? 1 : 0
  out.fog = i.key && side && (l & LAMP.fog) !== 0 ? 1 : 0
  out.turnL = left ? 1 : 0
  out.turnR = right ? 1 : 0
  // The side lamps burn with the position lamps, and blink on a side that is indicating.
  out.sideL = indicating && turn(l & (LAMP.left | LAMP.hazards)) ? out.turnL : side ? 0.5 : 0
  out.sideR = indicating && turn(l & (LAMP.right | LAMP.hazards)) ? out.turnR : side ? 0.5 : 0
  out.marker = out.plate = side ? 1 : 0
  out.tail = side ? 1 : 0
  out.brake = i.brake ? 1 : 0
  out.rearFog = i.key && (l & LAMP.rearFog) !== 0 && (dipped || out.fog > 0) ? 1 : 0
  out.reverse = i.key && i.reverse ? 1 : 0
  out.work = l & LAMP.work ? 1 : 0
  // Two short flashes, then dark.
  const spin = (i.time * FLASH.beacon / 60) % 1
  out.beacon = l & LAMP.beacon ? (spin < 0.12 || (spin > 0.24 && spin < 0.36) ? 1 : 0.06) : 0
  out.cab = l & LAMP.cab ? 1 : 0
  return out
}

const inputs: LampInputs = { lamps: 0, time: 0, key: false, running: false, brake: false, reverse: false, dark: false, guards: true }

/** How long each truck has stood with only its lamps running, s (bench.ts): their clock goes on without the truck's. */
const stood = new WeakMap<Truck, number>()
/** Runs only a standing truck's lamps for `seconds`: the switches as the driver has them, and the flashers' clock. */
export function runLamps(t: Truck, seconds: number) {
  t.drive.lamps = t.controls.lamps
  stood.set(t, (stood.get(t) ?? 0) + seconds)
}

/** The truck's lamps as it stands. */
export function truckLevels(t: Truck, dark: boolean, out: LampLevels): LampLevels {
  const d = t.drive
  inputs.lamps = d.lamps
  inputs.time = t.time + (stood.get(t) ?? 0)
  inputs.key = d.key > 0
  inputs.running = t.engine.running
  inputs.brake = d.brake > PEDAL_ON || t.brakes.service > 0.3
  inputs.reverse = t.gearbox.gear < 0
  inputs.dark = dark
  inputs.guards = t.chassis.guards
  return lampLevels(inputs, out)
}
