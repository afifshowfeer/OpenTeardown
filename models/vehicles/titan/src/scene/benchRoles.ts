import type { Object3D } from 'three'
import type { Look, Role } from '@openteardown/core/views'
import type { AirLook, DrivelineLook, GearboxLook, SuspensionLook } from '../sim/viewStores.ts'

/**
 * What each of the truck's working views shows (TRUCK.md phase 11) and where its cameras look from. A mesh is shown when it
 * or one of its parents matches the view's parts, drawn see-through when one of them is a casing, hidden otherwise. Names are
 * the model's (phase 8; TRUCK.md "Phase 8 notes"). Model axes: X left, Y up, Z forward.
 */

function roleBy(parts: RegExp, casings: RegExp, hidden?: RegExp) {
  return (object: Object3D | null): Role => {
    let role: Role = null
    for (let node = object; node; node = node.parent) {
      if (hidden?.test(node.name)) return null
      if (casings.test(node.name)) return 'casing'
      if (!role && parts.test(node.name)) role = 'part'
    }
    return role
  }
}

/** The gearbox on its stand: the box with its clutch and flywheel, the case see-through. */
export const gearboxRole = roleBy(/^(Gearbox|Clutch|ClutchBrake|Flywheel)$/, /^GearboxCase$/)

export const GEARBOX_LOOKS: Record<GearboxLook, Look> = {
  all: { label: 'The whole box', frame: ['Gearbox', 'Clutch', 'Flywheel'], from: [1, 0.55, 0.35] },
  // From above, so the main collar's travel between the gears shows.
  main: { label: 'Main box collar', frame: ['CollarMain', 'MainGear_1', 'MainGear_4'], from: [0.35, 1, 0.15] },
  splitter: { label: 'Splitter', frame: ['CollarSplit', 'SplitGearLo', 'SplitGearHi'], from: [0.8, 0.8, 0.6] },
  range: { label: 'Range planetary', frame: ['RangePlanetary', 'CollarRange'], from: [0.9, 0.5, -0.7] },
  clutch: { label: 'Clutch and brake', frame: ['Clutch', 'Flywheel', 'ClutchBrake'], from: [1, 0.45, 0.9] },
}

/** The driveline on rollers: shafts, transfer case, axles' centres and the wheels; the cases see-through. */
export const drivelineRole = roleBy(
  /^(Gearbox|Prop_\d|TransferCase|Pinion_\d|ThroughOut_\d|AxleHousing_\d|Wheel_\d[LR])$/,
  /^(GearboxCase|TransferCaseShell|CentreDiffCase|AxleHousing_\d)$/,
)

export const DRIVELINE_LOOKS: Record<DrivelineLook, Look> = {
  all: { label: 'Everything', frame: ['Wheel_1L', 'Wheel_1R', 'Wheel_4L', 'Wheel_4R'], from: [0.75, 0.9, 0.35] },
  transfer: { label: 'Transfer case', frame: ['TransferCase'], from: [0.9, 0.5, 0.5] },
  front: { label: 'Front axles', frame: ['Wheel_1L', 'Wheel_2R'], from: [0.8, 0.7, 0.9] },
  bogie: { label: 'Rear bogie', frame: ['Wheel_3L', 'Wheel_4R'], from: [0.8, 0.7, -0.9] },
}

/** Air and brakes: the compressor, tanks, wheels' drums (the tyres see-through), the pedal, valve and gauges. */
export const airRole = roleBy(
  /^(AirCompressor|AirTanks|Wheel_\d[LR]|AxleHousing_\d|HandValve|Pedal_Brake|Gauge_Air(Front|Rear))$/,
  /^(Tyre_\d[LR]|Rim_\d[LR]|AxleHousing_\d)$/,
)

export const AIR_LOOKS: Record<AirLook, Look> = {
  all: { label: 'Everything', frame: ['Wheel_1L', 'Wheel_1R', 'Wheel_4L', 'Wheel_4R', 'AirTanks'], from: [0.8, 1, 0.2] },
  tanks: { label: 'Compressor and tanks', frame: ['AirTanks', 'AirCompressor'], from: [1, 0.6, 0.4] },
  front: { label: 'Front brakes', frame: ['Wheel_1L', 'Wheel_2L'], from: [1, 0.35, 0.6] },
  rear: { label: 'Rear brakes', frame: ['Wheel_3L', 'Wheel_4L'], from: [1, 0.35, -0.6] },
  cab: { label: 'Pedal, valve and gauges', frame: ['Pedal_Brake', 'HandValve', 'Gauge_AirFront', 'Gauge_AirRear'], from: [0.3, 0.6, -1] },
}

/** Suspension: the axles, springs, beams, rods and dampers; the frame see-through. */
export const suspensionRole = roleBy(
  /^(Axle_\d|Beam_[LR]|Trunnion|Spring_\d[LR]|SpringHangers_\d[LR]|Rocker(_|Bracket_|Plates_|Shackle_\d)[LR]|Damper(Body|Top)_\d[LR]|ReactionRod_\d[LR]|RodFrame_\d[LR]|RollLinkTop_\d[LR]|DragLink_\d|BumpStops|Rail_[LR]|Crossmembers|Ballast)$/,
  /^(Rail_[LR]|Crossmembers|Ballast)$/,
  // The bogie's mudguards hang from its axles; they would hide the beams.
  /^Mudguard_\d[LR]$/,
)

export const SUSPENSION_LOOKS: Record<SuspensionLook, Look> = {
  all: { label: 'Everything', frame: ['Wheel_1L', 'Wheel_1R', 'Wheel_4L', 'Wheel_4R'], from: [1, 0.45, 0.45] },
  front: { label: 'Front axles', frame: ['Axle_1', 'Axle_2'], from: [0.9, 0.4, 1] },
  bogie: { label: 'Bogie', frame: ['Axle_3', 'Axle_4', 'Trunnion'], from: [1, 0.35, -0.9] },
  under: { label: 'From behind', frame: ['Axle_3', 'Axle_4'], from: [0.15, 0.25, -1] },
}
