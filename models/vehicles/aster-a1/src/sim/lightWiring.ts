import type { EngineState } from './drivetrain.ts'
import { FLASH, FUSES, PEDAL_ON, TAIL_GLOW, type Circuit, type FuseId, type LampOutput, type LightsView, type Side } from './lights.ts'

/**
 * The lamps' wiring as the lights view's panel draws it: battery, fuse, key, switch or relay, lamps. The car has no wiring
 * loom in the model, so this is the diagram alone. All figures are illustrative.
 */

/** What the lamps of each circuit take when fully lit, W (all of the circuit's lamps together). */
export const WATTS: Record<Circuit, number> = {
  LitBladeL: 9, LitBladeR: 9, LitTurnL: 7, LitTurnR: 7, LitDipped: 50, LitMain: 60, LitTail: 8, LitBrake: 10, LitBrakeHigh: 4, LitReverse: 12, LitFog: 5, LitPlate: 2, LitCabin: 5,
}
export const VOLTS = 12

export interface Bench {
  lights: LightsView
  engine: EngineState
  brake: number
  reverse: boolean
  night: boolean
  pulled: readonly FuseId[]
  failed: Side | null
}

export interface WireRow {
  id: string
  lamps: string
  fuse: FuseId
  /** Whether the key is in this path, and turned. */
  key: boolean | null
  /** The switch or relay, and whether it is closed now. */
  control: string
  closed: boolean
  /** The lamps are asked for, whether or not a flasher has them lit this moment. */
  wanted: boolean
  /** Lit now, and the current flowing. */
  lit: boolean
  amps: number
  colour: 'white' | 'amber' | 'red' | 'warm'
  why: string
}

const HEADS = { auto: 'Auto', off: 'Off', side: 'Side', dipped: 'Dipped' }

export function wiring(b: Bench, o: LampOutput): WireRow[] {
  const { lights: s } = b
  const key = b.engine !== 'off'
  const running = b.engine === 'running'
  const asksDipped = s.head === 'dipped' || (s.head === 'auto' && b.night)
  const dipped = key && asksDipped
  const side = dipped || s.head === 'side' || s.head === 'dipped'
  const left = s.hazards || (key && s.indicator === 'left')
  const right = s.hazards || (key && s.indicator === 'right')
  const both = left && right
  const steadyL = !o.amberL && o.LitBladeL > 0
  const steadyR = !o.amberR && o.LitBladeR > 0
  const keyOff = 'the key is off'
  const by = s.head === 'auto' ? 'the switch is on Auto and it is dark' : `the switch is on ${HEADS[s.head]}`

  const row = (id: string, lamps: string, fuse: FuseId, colour: WireRow['colour'], keyed: boolean, control: string, closed: boolean, wanted: boolean,
    watts: number, reason: string): WireRow => {
    const blown = b.pulled.includes(fuse)
    const on = watts > 0 && !blown
    const what = lamps.split(',')[0]
    return {
      id, lamps, fuse, colour, control, closed, key: keyed ? key : null, wanted, lit: on, amps: on ? watts / VOLTS : 0,
      why: blown && wanted ? `${what}: switched on, but fuse ${fuse} is out, so no current reaches them.` : `${what}: ${reason}.`,
    }
  }
  const turn = (id: 'left' | 'right', on: boolean, lit: number, blade: boolean) => {
    const fast = on && b.failed !== null && (both || b.failed === id)
    return row(id, `${id === 'left' ? 'Left' : 'Right'} indicators, with the ${id} front blade`, 'F07', 'amber', !s.hazards, 'Flasher relay', lit > 0, on,
      lit ? WATTS.LitTurnL + (blade ? WATTS.LitBladeL : 0) - (b.failed === id ? 5 : 0) : 0,
      !on ? (!key && s.indicator === id ? `the stalk is set, but ${keyOff}` : 'the stalk is in the middle and the hazards are off')
        : fast ? `a rear lamp has failed, so the relay flashes at twice its rate, ${FLASH.perMinute * 2} a minute, to tell the driver`
          : s.autoHazards ? 'the hazards came on by themselves after an emergency stop'
            : s.hazards ? 'the hazard switch is on. It has its own feed, so it works with the key off'
              : `the stalk is to the ${id}. The relay opens and closes ${FLASH.perMinute} times a minute`)
  }
  return [
    row('blades', 'Daytime blades', 'F06', 'white', !side, side ? 'Side lamps: dimmed' : 'Engine running', running || side, running || side,
      (steadyL ? o.LitBladeL : 0) * WATTS.LitBladeL + (steadyR ? o.LitBladeR : 0) * WATTS.LitBladeR,
      !side && !running ? (b.engine === 'cranking' ? 'out while the starter needs the battery' : keyOff)
        : left || right ? `${both ? 'both are' : `the ${left ? 'left' : 'right'} one is`} an indicator for now, so ${both ? 'their' : 'its'} white light is off until the flashing ends`
          : side ? 'the side lamps are on, so the blades drop to 15% and serve as side lamps' : 'the engine is running, so they come on by themselves at full strength'),
    row('side', 'Side lamps, number plate, brake lamps glowing', 'F06', 'red', false, `Lamp switch: ${HEADS[s.head]}`, side, side,
      o.LitTail * (WATTS.LitTail + TAIL_GLOW * WATTS.LitBrake) + o.LitPlate * WATTS.LitPlate,
      side ? `${by}. The two brake lamps glow at ${TAIL_GLOW * 100}% with them, so the tail reads wide at night. They work with the key off` : s.head === 'auto' ? (key ? 'the switch is on Auto and it is light' : keyOff) : 'the switch is on Off'),
    row('dipped', 'Dipped headlamps', 'F04', 'white', true, 'Dipped relay', dipped, dipped, o.LitDipped * WATTS.LitDipped,
      !asksDipped ? (s.head === 'auto' ? 'the switch is on Auto and it is light' : `the switch is on ${HEADS[s.head]}`) : !key ? keyOff
        : b.engine === 'cranking' ? 'on, but at 60% while the starter drags the battery down' : by),
    row('main', 'Main beam', 'F04', 'white', true, s.flash ? 'Flash, held' : 'Main relay', key && (s.main || s.flash), key && (s.main || s.flash), o.LitMain * WATTS.LitMain,
      s.flash && key ? 'the stalk is pulled to flash, which needs no other lamp on' : s.main ? 'the stalk is pushed for main beam, with the dipped beam on'
        : dipped ? 'the stalk is in its normal place' : 'it needs the dipped beam first'),
    turn('left', left, o.LitTurnL, o.amberL),
    turn('right', right, o.LitTurnR, o.amberR),
    row('brake', 'Brake lamps, high brake light', 'F08', 'red', false, 'Pedal switch', b.brake > PEDAL_ON, b.brake > PEDAL_ON,
      o.LitBrakeHigh * (WATTS.LitBrake + WATTS.LitBrakeHigh),
      b.brake > PEDAL_ON ? `the brake pedal is down, so they go to full and the high one lights too. They need no key${key ? '' : ', so they work now too'}`
        : side ? `the brake pedal is up. They glow at ${TAIL_GLOW * 100}% from the side lamps' feed, and the high one is dark` : 'the brake pedal is up. The handbrake does not light them'),
    row('reverse', 'Reversing lamps', 'F09', 'white', true, 'Gearbox switch', b.reverse, key && b.reverse, o.LitReverse * WATTS.LitReverse,
      !b.reverse ? 'the gearbox is not in reverse' : key ? 'the gearbox is in R and the key is on' : `the gearbox is in R, but ${keyOff}`),
    row('fog', 'Rear fog lamp', 'F10', 'red', true, 'Fog switch', s.fog, s.fog, o.LitFog * WATTS.LitFog,
      s.fog ? 'its switch is on and so is the dipped beam. One lamp, on the driver\'s side' : dipped ? 'its switch is off' : 'it needs the dipped beam first'),
    row('cabin', 'Cabin lamp', 'F11', 'warm', false, s.cabin ? 'Cabin switch' : 'Timer', o.LitCabin > 0, o.LitCabin > 0 || s.cabin, o.LitCabin * WATTS.LitCabin,
      s.cabin ? 'its switch is on' : o.LitCabin ? 'it stays on for 5 seconds after the engine stops' : 'its switch is off'),
  ]
}

/** The sum, for the battery. */
export const totalAmps = (rows: WireRow[]) => rows.reduce((n, r) => n + r.amps, 0)
export const fuseLabel = (id: FuseId) => `${id} ${FUSES[id].label}, ${FUSES[id].amps} A`
