/**
 * What goes through the machines from end to end, for the lists in the views' panels: torque from the engine to the wheels
 * (ui/DriveReadouts.tsx), force from the foot to the road (ui/BrakeReadouts.tsx) and heat from the engine to the air
 * (ui/CoolReadouts.tsx). All of it is worked out from what the readouts already hold, so a list says nothing that the simulation
 * does not. A bar's length is the share of the most its figure can be.
 */
import { BAR, BRAKE_SPEC, frontBrake, pedalForces, rearPressure } from './braking.ts'
import type { BrakeReadout } from './brakeStore.ts'
import { pressureColour } from './brakeView.ts'
import type { CoolReadout } from './coolStore.ts'
import { DEFAULT_SPEC, fullLoadTorque, LIMIT_RPM, type Gear } from './drivetrain.ts'
import type { Readout } from './driveStore.ts'

/** One thing measured on the way: its value, that value in words, and its bar's length, 0 to 1 (none: words only). */
export interface Figure {
  kind: 'speed' | 'torque' | 'force' | 'pressure' | 'distance'
  value: number
  text: string
  share?: number
  /** The bar's own colour, where a value has one (a pressure, as in the pipes). */
  colour?: string
}

/** A place on the way: what it is, how it stands there now, what is measured, and whether anything gets on from it to the next. */
export interface Station {
  name: string
  how: string
  figures: Figure[]
  passes: boolean
}

export interface Path {
  stations: Station[]
  /** What the figures come to, in a sentence. */
  note: string
}

const G = 9.81
const RPM = 60 / (2 * Math.PI)
const share = (value: number, most: number) => Math.min(1, Math.max(0, Math.abs(value) / most))
/** A number as it is read, with a real minus sign and never "-0". */
const figure = (value: number, digits = 0) => (Math.abs(value) < 0.5 / 10 ** digits ? 0 : value).toFixed(digits).replace('-', '−')
const kw = (watts: number) => `${figure(Math.abs(watts) / 1000, 1)} kW`

/** Torque path. */

const MOST_TORQUE = fullLoadTorque(4400) * DEFAULT_SPEC.gearRatios[0] * DEFAULT_SPEC.finalDrive

/** The gearbox's ratio in a gear, null in neutral. */
export const ratioIn = (gear: Gear) =>
  gear === 'N' ? null : gear === 'R' ? DEFAULT_SPEC.reverseRatio : DEFAULT_SPEC.gearRatios[gear - 1]

const ENGINE = { off: 'stopped', cranking: 'turned by the starter', running: 'running' }

/**
 * Speed and torque at the crankshaft, behind the clutch, behind the gearbox and at the wheels. The engine's torque is what is left
 * of the burning after its own friction; what the clutch passes on is multiplied by each pair of gears as they slow the turning
 * down. The little that the gears' own friction takes is left out.
 */
export function torquePath(
  r: Pick<Readout, 'rpm' | 'inputRpm' | 'outputRpm' | 'wheelRpm' | 'gear' | 'engine' | 'clutch' | 'clutchTorque' | 'engineTorque'>,
): Path {
  const ratio = ratioIn(r.gear)
  const speed = (rpm: number): Figure =>
    ({ kind: 'speed', value: Math.abs(rpm), text: `${figure(Math.abs(rpm))} rpm`, share: share(rpm, LIMIT_RPM) })
  const torque = (value: number): Figure =>
    ({ kind: 'torque', value, text: `${figure(value)} N·m`, share: share(value, MOST_TORQUE) })

  const behind = ratio === null ? 0 : r.clutchTorque * ratio
  const joined = r.clutch !== 'disengaged' && (Math.abs(r.rpm) > 1 || Math.abs(r.inputRpm) > 1)
  const stations: Station[] = [
    { name: 'Engine', how: ENGINE[r.engine], figures: [speed(r.rpm), torque(r.engineTorque)], passes: joined },
    { name: 'Clutch', how: r.clutch === 'disengaged' ? 'let go' : r.clutch, figures: [speed(r.inputRpm), torque(r.clutchTorque)], passes: joined },
    {
      name: 'Gearbox', how: ratio === null ? 'neutral' : `${r.gear === 'R' ? 'reverse' : `gear ${r.gear}`}, ${ratio.toFixed(2)} : 1`,
      figures: [speed(r.outputRpm), torque(behind)], passes: joined && ratio !== null,
    },
    {
      name: 'Front wheels', how: `final drive, ${DEFAULT_SPEC.finalDrive.toFixed(2)} : 1`,
      figures: [speed(r.wheelRpm), torque(behind * DEFAULT_SPEC.finalDrive)], passes: false,
    },
  ]
  return { stations, note: torqueNote(r, joined) }
}

function torqueNote(r: Pick<Readout, 'rpm' | 'inputRpm' | 'gear' | 'clutch' | 'clutchTorque'>, joined: boolean) {
  if (r.clutch === 'disengaged') return 'The way ends at the clutch: nothing gets on to the gearbox.'
  if (!joined) return 'Nothing turns, so nothing is passed on.'
  if (r.gear === 'N') return 'The way ends in the gearbox: in neutral nothing gets on to the wheels.'
  // Power, W: what the engine puts into the clutch, and what comes out behind it.
  const given = (r.clutchTorque * r.rpm) / RPM
  const through = (r.clutchTorque * r.inputRpm) / RPM
  if (r.clutch === 'slipping' && given > 0) {
    return through >= 0
      ? `Of the ${kw(given)} the engine gives, ${kw(through)} get through. The slipping clutch turns the other ${kw(given - through)} into heat.`
      : `The slipping clutch turns all that engine and wheels give it, ${kw(given - through)}, into heat.`
  }
  if (r.clutchTorque < 0) return `The wheels turn the engine now, with ${kw(through)}: that holds the car back.`
  return `What turns slower turns harder: torque times speed is the power, and that is ${kw(through)} from the clutch to the wheels.`
}

/** Brake chain. */

const MOST = { ...pedalForces(1), pressure: BRAKE_SPEC.maxPressure / BAR, torque: frontBrake(BRAKE_SPEC.maxPressure).torque }

/** How far the car goes before it stands if it goes on slowing as it does now, m (from where the brakes began); null while it is not slowing. */
export function stoppingDistance(r: Pick<BrakeReadout, 'speedKmh' | 'decelG' | 'stop'>) {
  if (!r.stop) return null
  if (r.stop.done) return r.stop.distance
  return r.decelG < 0.05 ? null : r.stop.distance + (r.speedKmh / 3.6) ** 2 / (2 * r.decelG * G)
}

/** From the foot through servo and master cylinder to the brakes, with the pressures, the torque on each wheel and how the car slows. */
export function brakePath(
  r: Pick<BrakeReadout, 'pedal' | 'foot' | 'servo' | 'master' | 'pressure' | 'torque' | 'contact' | 'slip' | 'speedKmh' | 'decelG' | 'stop' | 'absActive'>,
): Path {
  const pressure = (bar: number, where = ''): Figure =>
    ({ kind: 'pressure', value: bar, text: `${where}${figure(bar)} bar`, share: share(bar, MOST.pressure), colour: pressureColour(bar).getStyle() })
  const torque = (value: number): Figure =>
    ({ kind: 'torque', value, text: `${figure(value)} N·m`, share: share(value, MOST.torque) })
  const distance = stoppingDistance(r)
  const pressed = r.master > 0.2
  const slowing = Math.max(0, r.decelG)
  const moving = r.speedKmh > 0.5
  const stations: Station[] = [
    {
      name: 'Foot', how: r.pedal > 0 ? `pedal ${figure(r.pedal * 100)} % down` : 'off the pedal',
      figures: [{ kind: 'force', value: r.foot, text: `${figure(r.foot)} N`, share: share(r.foot, MOST.foot) }], passes: pressed,
    },
    {
      name: 'Servo', how: "helps with the engine's vacuum",
      figures: [{ kind: 'force', value: r.servo, text: `+${figure(r.servo)} N`, share: share(r.servo, MOST.servo) }], passes: pressed,
    },
    { name: 'Master cylinder', how: 'turns force into pressure', figures: [pressure(r.master)], passes: pressed },
    {
      name: 'Brakes', how: 'at each wheel', figures: [pressure(r.pressure.front, 'front '), pressure(r.pressure.rear, 'rear '), torque(r.torque.front), torque(r.torque.rear)],
      passes: r.torque.front > 0,
    },
    {
      name: 'Car', how: moving ? `at ${figure(r.speedKmh)} km/h` : r.stop?.done ? `stopped from ${figure(r.stop.fromKmh)} km/h` : 'standing',
      figures: [
        { kind: 'force', value: slowing, text: `slows with ${figure(slowing, 2)} g`, share: share(slowing, 1) },
        {
          kind: 'distance', value: distance ?? 0,
          text: distance === null ? 'not stopping' : !r.stop!.done ? `stops in ${figure(distance)} m`
            : moving ? `last stop ${figure(distance, 1)} m` : `in ${figure(distance, 1)} m`,
        },
      ],
      passes: false,
    },
  ]
  return { stations, note: brakeNote(r, pressed) }
}

function brakeNote(r: Parameters<typeof brakePath>[0], pressed: boolean) {
  if (!pressed) return 'Nothing is passed on until the pedal is past its first travel.'
  if (r.speedKmh <= 0.5) return 'The car stands, and the pressure holds it there.'
  if (r.absActive) return 'The tyres hold no more than this: ABS lets out the pressure that they cannot use.'
  if (r.slip.front > 0.6) return 'The front wheels have locked, so their tyres hold less than they could.'
  if (r.torque.front <= 0) return 'The pads and shoes are still on their way to the discs and drums.'
  const road = Math.max(0, r.decelG) * G * BRAKE_SPEC.mass
  return `The foot's ${figure(r.foot)} N have become about ${figure(road / 1000, 1)} kN at the road, ${figure(road / r.foot)} times as much.`
}

/** Heat path. */

export interface HeatPart {
  id: 'radiator' | 'heater' | 'metal' | 'outside'
  name: string
  /** W: how much goes this way (or comes from it, for metal that cools), and its share of all that goes out. */
  watts: number
  share: number
}

/**
 * Where the heat goes that the engine gives the coolant. While it warms up most of it stays in the metal and the water; when it
 * cools, they give it back, and that is counted with the engine's.
 */
export function heatPath(r: Pick<CoolReadout, 'heatIn' | 'heatRadiator' | 'heatHeater' | 'heatLost' | 'heatStored'>) {
  const flows: [HeatPart['id'], string, number][] = [
    ['radiator', 'Radiator, to the air', r.heatRadiator],
    ['heater', 'Heater, to the cabin', r.heatHeater],
    ['metal', r.heatStored < 0 ? 'Given back as it cools' : 'Warming the engine up', r.heatStored],
    ['outside', "Off the engine's outside", r.heatLost],
  ]
  const total = flows.reduce((sum, [, , watts]) => sum + Math.max(0, watts), 0)
  const parts: HeatPart[] = flows.map(([id, name, watts]) => ({ id, name, watts: Math.abs(watts), share: total > 0 ? Math.max(0, watts) / total : 0 }))
  const note = r.heatIn < 50
    ? 'The engine is off and burns nothing. What it still holds goes out slowly.'
    : `The engine gives the coolant ${kw(r.heatIn)}. It goes:`
  return { parts, total, note }
}

/** How warm the air is before the car, behind the air conditioning's condenser (while that runs) and behind the radiator, °C. */
export function airPath(r: Pick<CoolReadout, 'ac' | 'outside' | 'airIn' | 'airOut'>) {
  return [
    { name: 'Outside', celsius: r.outside },
    ...(r.ac ? [{ name: "Behind the A/C's condenser", celsius: r.airIn }] : []),
    { name: 'Behind the radiator', celsius: r.airOut },
  ]
}
