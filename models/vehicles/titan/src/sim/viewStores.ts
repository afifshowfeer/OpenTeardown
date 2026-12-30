import { Assist } from './assists.ts'
import { benchView, type BenchOptions } from './benchStore.ts'

/**
 * The truck's working views' stores (TRUCK.md phase 11): how each starts its truck. *Provisional* choices: the Gearbox view
 * at Ultra Realistic (the lever, clutch, range and splitter yours, so a double clutch can be tried), rolling free on its road with the
 * spring brakes off; the Driveline view at Helped in neutral, front drive in; Air and brakes parked with the engine running;
 * the Engine view as the Driveline's; the Steering view standing with the engine idling; Suspension crawling over the twist ramp, front drive in.
 */

/** Each view's cameras (scene/benchRoles.ts frames them). */
export type EngineLook = 'all' | 'cylinders' | 'valves' | 'turbo' | 'clutch' | 'front' | 'back' | 'transfer' | 'axle' | 'hub'
export type SteeringLook = 'all' | 'wheel' | 'box' | 'pump' | 'axle1' | 'axle2'
export type GearboxLook = 'all' | 'main' | 'splitter' | 'range' | 'clutch'
export type DrivelineLook = 'all' | 'transfer' | 'front' | 'bogie'
export type AirLook = 'all' | 'tanks' | 'valve' | 'relays' | 'front' | 'rear' | 'brake' | 'cab'
export type LightsLook = 'all' | 'front' | 'side' | 'rear' | 'wall'
export type SuspensionLook = 'all' | 'front' | 'bogie' | 'under'

const base: BenchOptions = { assist: Assist.helped, course: 'flat', ballast: 0, startCold: false, crawl: false, torqueLight: true, night: false, guards: true }

/** The whole line from the pistons to the hubs, on rollers: at Helped, in neutral, front drive in. */
export const engineView = benchView<EngineLook>({
  look: 'all',
  options: base,
  setup: (o) => ({ assist: o.assist, gear: 0, parked: false, ballast: o.ballast, frontDrive: 1 }),
})

/** The steering: standing on a dry road, the engine idling, spring brakes on. */
export const steeringView = benchView<SteeringLook>({
  look: 'all',
  options: base,
  setup: (o) => ({ assist: Assist.helped, gear: 0, parked: true, ballast: o.ballast }),
})

export const gearboxView = benchView<GearboxLook>({
  look: 'all',
  options: { ...base, assist: Assist.ultra },
  setup: (o) => ({ assist: o.assist, gear: 0, parked: false, ballast: o.ballast }),
})

export const drivelineView = benchView<DrivelineLook>({
  look: 'all',
  options: base,
  setup: (o) => ({ assist: o.assist, gear: 0, parked: false, ballast: o.ballast, frontDrive: 1 }),
})

export const airView = benchView<AirLook>({
  look: 'all',
  options: base,
  setup: (o) => ({ assist: o.assist, gear: 0, parked: true, startCold: o.startCold, ballast: o.ballast }),
})

export const suspensionView = benchView<SuspensionLook>({
  look: 'all',
  options: { ...base, course: 'twist', crawl: true },
  setup: (o) => ({ assist: Assist.helped, gear: 0, parked: false, course: o.course, ballast: o.ballast, frontDrive: 1 }),
})

/** The lamps, in a dark yard: standing, the engine running, the headlamps at Auto. */
export const lightsView = benchView<LightsLook>({
  look: 'all',
  options: { ...base, night: true },
  setup: (o) => ({ assist: Assist.helped, gear: 0, parked: true, guards: o.guards, lampsOnly: true }),
})

// Where a script can reach them (docs/views/views.mjs takes the views' pictures and drives them).
if (typeof window !== 'undefined') {
  ;(globalThis as { __truckViews?: unknown }).__truckViews = { engine: engineView, steering: steeringView, gearbox: gearboxView, driveline: drivelineView, air: airView, suspension: suspensionView, lights: lightsView }
}
